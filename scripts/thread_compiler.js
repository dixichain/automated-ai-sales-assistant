try {
  const MAX_MESSAGES = 12;
  const MAX_CHARS_PER_MESSAGE = 2000;
  const NOISE_PATTERNS = [
    /i['’`]?ll save this draft/i,
    /automated message/i,
  ];

  // ---------- Helpers ----------
  const escapeHtml = (t) => String(t ?? '')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');

  const looksLikeHtml = (s) =>
    /<\/?(p|div|span|br|ul|ol|li|a|b|i|strong|em|u|hr|h[1-6]|table|tr|td)[\s>]/i.test(String(s||''));

  // Outlook reply splitter markers (HTML)
  const RE_HTML_SPLIT = new RegExp(
    [
      '<div[^>]+id=["\']divRplyFwdMsg["\'][^>]*>',     // Outlook desktop/web
      '<div[^>]+id=["\']appendonsend["\'][^>]*>',      // “append on send”
      '<blockquote[\\s>]',                              // quoted blocks
      '<font[^>]*><b>From:</b>',                        // inline header
      '<p><strong>From:</strong>'                       // inline header
    ].join('|'),
    'i'
  );

  // Plain-text reply splitter markers (lines of dashes/underscores or classic headers)
  const RE_PLAIN_SPLIT = /^(?:[-_]{6,}|from:\s.*\n(?:sent|date):)/im;

  // Strip quoted history from HTML body
  function stripQuotedHtml(html) {
    if (!html) return '';
    let s = String(html);

    // Cut at the first visible Outlook separator: often an <hr> immediately before headers
    const hrIdx = s.search(/<hr[^>]*>/i);
    if (hrIdx >= 0) {
      const after = s.slice(hrIdx);
      if (RE_HTML_SPLIT.test(after)) s = s.slice(0, hrIdx);
    }

    // Also cut at explicit markers if present without <hr>
    const m = s.match(RE_HTML_SPLIT);
    if (m && m.index > 0) s = s.slice(0, m.index);

    return s;
  }

  // Strip quoted history from plain text
  function stripQuotedPlain(text) {
    if (!text) return '';
    const s = String(text);
    const m = s.match(RE_PLAIN_SPLIT);
    if (m && m.index > 0) return s.slice(0, m.index).trimEnd();
    return s;
  }

  // Minimal sanitizer (keep safe tags only; you already hard-sanitize in the email body step)
  function sanitizeIncomingHtml(html) {
    if (!html) return '';
    let s = String(html)
      .replace(/<!DOCTYPE[\s\S]*?>/gi,'')
      .replace(/<!--[\s\S]*?-->/g,'')
      .replace(/<\/?(html|head|body)[^>]*>/gi,'')
      .replace(/<style[\s\S]*?<\/style>/gi,'');

    // remove dangerous elements / handlers quickly
    s = s.replace(/<\s*(script|iframe|object|embed|form|input|button|select|textarea|link|meta|svg|math)[\s\S]*?<\/\s*\1\s*>/gi,'');
    s = s.replace(/<\s*(script|iframe|object|embed|form|link|meta|svg|math)[^>]*>/gi,'');
    s = s.replace(/\son[a-z]+\s*=\s*(['"]).*?\1/gi, '');

    // allow-list of simple tags for thread rendering
    const allowed = /^(p|div|span|br|ul|ol|li|a|b|i|strong|em|u|hr|h[1-6])$/i;
    s = s.replace(/<\s*\/?\s*([a-z0-9:-]+)([^>]*?)>/gi, (m, tag) => {
      const t = tag.toLowerCase();
      if (!allowed.test(t)) return '';
      const isClose = /^<\s*\//.test(m); const self = /\/\s*>$/.test(m) || t==='br'||t==='hr';
      if (t==='a'){ if (isClose) return '</a>'; return '<a>'; }
      if (isClose) return `</${t}>`;
      return `<${t}>`;
    });

    // collapse multiple <hr>
    return s.replace(/(?:\s*<hr\s*\/?>\s*){2,}/gi,'<hr>').trim();
  }

  // Convert plain text → HTML (incl. dashed “rules” to <hr>)
  function plainToHtml(text) {
    if (!text) return '';
    const s = String(text).replace(/\r\n/g,'\n').replace(/\r/g,'\n').trim();
    const lines = s.split('\n');
    const out = [];
    let buff = [];

    const flushP = () => {
      if (!buff.length) return;
      const para = escapeHtml(buff.join('\n')).replace(/\n/g,'<br>');
      out.push(`<p>${para}</p>`);
      buff = [];
    };

    for (const raw of lines) {
      const line = raw.trimEnd();
      if (/^[-_]{6,}$/.test(line)) { // turn long dashes/underscores into <hr>
        flushP(); out.push('<hr>'); continue;
      }
      buff.push(line);
    }
    flushP();
    return out.join('\n');
  }

  // Truncate by text length without breaking tags: wrap a cut as plain <p>…</p>
  function truncateHtmlSafe(html, limit) {
    if (!html || limit <= 0) return '';
    const textOnly = String(html).replace(/<[^>]+>/g, '');
    if (textOnly.length <= limit) return html;
    return `<p>${escapeHtml(textOnly.slice(0, limit))}…</p>`;
  }

  function recipientToText(rec) {
    if (!rec) return null;
    if (rec.emailAddress && (rec.emailAddress.address || rec.emailAddress.name)) {
      return rec.emailAddress.name ? `${rec.emailAddress.name} <${rec.emailAddress.address}>` : rec.emailAddress.address;
    }
    if (rec.address || rec.name) return rec.name ? `${rec.name} <${rec.address}>` : rec.address;
    if (typeof rec === 'string') return rec;
    return null;
  }

  // ---------- Input & normalization ----------
  const allItems = $input.all().map(i => i.json);
  const triggerLike = allItems.find(j =>
    j?.conversationId && j?.from?.emailAddress?.address && j?.receivedDateTime
  ) || allItems[0];

  // remember the trigger key so we never drop it
  function makeKey(m){
    return (m.id || m.internetMessageId || m.messageId || '').toString();
  }
  const triggerKey = makeKey(triggerLike || {});

  function normalizeOne(m) {
    // 1) pick body
    let raw = m.body?.content ?? m.bodyContent ?? m.bodyPreview ?? m.content ?? '';

    // 2) strip quoted history
    if (looksLikeHtml(raw)) raw = stripQuotedHtml(raw); else raw = stripQuotedPlain(raw);

    // 3) convert/sanitize
    let body = looksLikeHtml(raw) ? sanitizeIncomingHtml(raw) : plainToHtml(raw);

    // 4) truncate safely
    if (body) body = truncateHtmlSafe(body, MAX_CHARS_PER_MESSAGE);

    // 5) headers
    const fromText =
      m.from?.email || m.from?.address || m.from?.emailAddress?.address ||
      m.sender?.email || m.sender?.address || m.sender?.emailAddress?.address ||
      m.from || 'Unknown';

    let toList = [];
    if (Array.isArray(m.toRecipients)) toList = m.toRecipients.map(recipientToText).filter(Boolean);
    else if (Array.isArray(m.to)) toList = m.to.map(recipientToText).filter(Boolean);
    else if (Array.isArray(m.recipients)) toList = m.recipients.map(recipientToText).filter(Boolean);

    return {
      id: m.id || m.messageId || m.internetMessageId || null,
      key: makeKey(m),
      from: fromText,
      date: m.receivedDateTime || m.sentDateTime || m.createdDateTime || null,
      subject: m.subject || '',
      body,
      toRecipients: toList,
      conversationIndex: m.conversationIndex || null,
    };
  }

  const normalized = allItems.map(normalizeOne);
  normalized.push(normalizeOne(triggerLike));

  // ---------- de-dup ----------
  const mapByKey = new Map();
  for (const m of normalized) {
    const k = m.key || `${m.from}|${m.date}|${m.subject}`;
    mapByKey.set(k, m);
  }
  let cleaned = Array.from(mapByKey.values());

  // ---------- filter noise (but never drop the trigger) ----------
  cleaned = cleaned.filter(m => (m.key === triggerKey) || !NOISE_PATTERNS.some(rx => rx.test(m.body)));

  // ---------- sort (date first; convIndex only as tiebreaker) ----------
  cleaned.sort((a, b) => {
    const ad = a.date ? Date.parse(a.date) : 0;
    const bd = b.date ? Date.parse(b.date) : 0;
    if (ad !== bd) return ad - bd;
    const ai = a.conversationIndex || '';
    const bi = b.conversationIndex || '';
    return ai.localeCompare(bi);
  });

  // ---------- take tail & render ----------
  const tail = cleaned.slice(Math.max(0, cleaned.length - MAX_MESSAGES));

  const renderMessageHtml = (m) => {
    const toText = (m.toRecipients && m.toRecipients.length) ? m.toRecipients.join(', ') : '[no recipients]';
    const meta = `<p><strong>From:</strong> ${escapeHtml(m.from)}<br/>
<strong>To:</strong> ${escapeHtml(toText)}<br/>
<strong>Date:</strong> ${escapeHtml(m.date || 'unknown')}<br/>
<strong>Subject:</strong> ${escapeHtml(m.subject || '[no subject]')}</p>`;
    return `${meta}\n${m.body || '<p>[empty]</p>'}`;
  };
  const renderQuotedMessageHtml = (m) =>
    `<blockquote style="margin:0 0 0 8px; padding-left:8px; border-left:2px solid #ddd;">${renderMessageHtml(m)}</blockquote>`;

  const htmlParts = [];
  if (tail.length === 0) {
    htmlParts.push('<p>[no messages]</p>');
  } else {
    const newest = tail[tail.length - 1];
    const prior = tail.slice(0, -1).reverse();
    htmlParts.push(renderMessageHtml(newest));
    if (prior.length) {
      htmlParts.push('<hr>');
      prior.forEach((m, i) => {
        htmlParts.push(renderQuotedMessageHtml(m));
        if (i < prior.length - 1) htmlParts.push('<hr>');
      });
    }
  }

  return [{ json: { threadHtml: htmlParts.join('\n') } }];
} catch (err) {
  return [{ json: { threadHtml: `<p>Error: ${String(err && err.message || err)}</p>` } }];
}

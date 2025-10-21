// extract_emails – robust for Outlook/Graph payloads, list or single

function decodeEntities(s) {
  return String(s || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'");
}

// Conservative HTML → text (preserve structure; no hard collapsing)
function htmlToText(html) {
  if (!html) return '';
  let s = String(html);

  // strip dangerous/non-content blocks
  s = s
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<\/?(head|meta|link)[^>]*>/gi, '');

  // structural newlines
  s = s
    .replace(/<hr[^>]*>/gi, '\n----------------------------------------\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|header|footer|h[1-6]|li|tr)>/gi, '\n');

  // list bullets
  s = s
    .replace(/<li[^>]*>\s*/gi, '- ')
    .replace(/<\/li>/gi, '\n');

  // table cell spacing
  s = s
    .replace(/<\/t[hd]>/gi, '\t')
    .replace(/<\/tr>/gi, '\n');

  // strip remaining tags
  s = s.replace(/<[^>]+>/g, '');

  // decode entities and normalize newlines gently
  s = decodeEntities(s)
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n') // keep blank lines but avoid huge gaps
    .trim();

  return s;
}

function normalizeSpaces(s) {
  return String(s || '')
    .replace(/[–—]/g, '-')
    .replace(/\r/g, '')
    .replace(/\t/g, ' ')
    .replace(/[ \u00A0]{2,}/g, ' ')
    .replace(/\n{4,}/g, '\n\n')
    .trim();
}

function lowerClean(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

const outs = [];

for (const item of $input.all()) {
  const j = item.json || {};

  // Graph may return arrays under body.value or value
  const list = Array.isArray(j?.body?.value) ? j.body.value
             : Array.isArray(j?.value)       ? j.value
             : null;

  const msgs = list && list.length ? list : [j];

  for (const m of msgs) {
    const subject = m.subject || '';

    // Prefer full bodies, never bodyPreview (it is truncated)
    const contentType = (m.uniqueBody?.contentType || m.body?.contentType || '').toLowerCase();
    const rawBody = m.uniqueBody?.content ?? m.body?.content ?? '';

    let html = '';
    let text = '';

    if (contentType === 'html') {
      html = rawBody || '';
      text = htmlToText(html);
    } else {
      // contentType "text" or unknown → treat as plain text
      text = decodeEntities(rawBody || '');
      // if you want a minimal HTML fallback, wrap paragraphs:
      // html = '<p>' + text.replace(/\n{2,}/g, '</p><p>').replace(/\n/g, '<br>') + '</p>';
      html = rawBody && contentType ? '' : (rawBody ? '' : '');
    }

    // If we still have no text but we do have some html (edge cases), convert now
    if (!text && html) text = htmlToText(html);

    // Gentle normalization for the "text" field; keep structure
    const textNormalized = normalizeSpaces(text);

    const from =
      m.from?.emailAddress?.address ||
      m.sender?.emailAddress?.address ||
      '';

    const messageId = m.internetMessageId || m.id || null;

    // carry caseId if upstream added it at either container level
    const caseId = j.caseId ?? m.caseId ?? (j.case && j.case.caseId) ?? null;

    outs.push({
      json: {
        email: {
          html: html || '',              // full HTML when available
          text: textNormalized,          // full text, lightly normalized
          text_clean: lowerClean(text),  // ultra-compact, lowercase normalized
        },
        subject,
        from,
        messageId,
        caseId
      }
    });
  }
}

return outs;

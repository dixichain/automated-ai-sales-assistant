// RFC4122 v4 UUID generator
function uuidv4() {
  const rnds = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  rnds[6] = (rnds[6] & 0x0f) | 0x40; // version 4
  rnds[8] = (rnds[8] & 0x3f) | 0x80; // variant
  const hex = rnds.map(b => b.toString(16).padStart(2, '0'));
  return [
    hex.slice(0, 4).join(''),
    hex.slice(4, 6).join(''),
    hex.slice(6, 8).join(''),
    hex.slice(8, 10).join(''),
    hex.slice(10, 16).join('')
  ].join('-');
}

// For each item, add caseId and caseUuid
return items.map(item => {
  const ts = new Date();
  const stamp = ts.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14); // YYYYMMDDHHMMSS
  const short = Math.floor(Math.random() * 1000).toString().padStart(3, '0');

  item.json.caseId = `CASE-${stamp}-${short}`; // human-facing ID
  item.json.caseUuid = uuidv4();               // internal UUID

  return item;
});

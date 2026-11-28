// Splitting narration into sentences, with the character range of each, so spoken timing can be mapped back onto the text.
export function splitSentences(text, max = 230) {
  const out = [];
  const re = /[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g;
  let m;
  while ((m = re.exec(text))) {
    const raw = m[0], start = m.index, trimmed = raw.trim();
    if (!trimmed) continue;
    // a very long sentence is cut at a comma so the voice never has to speak more than it can hold in one go
    if (trimmed.length > max) {
      let pos = 0;
      const parts = trimmed.split(/(?<=,)\s+/);
      let cur = '', curStart = 0;
      for (const p of parts) {
        if (cur && (cur + ' ' + p).length > max) { out.push({ text: cur, start: start + curStart, end: start + curStart + cur.length }); curStart = trimmed.indexOf(p, pos); cur = p; }
        else { if (!cur) curStart = trimmed.indexOf(p, pos); cur = cur ? cur + ' ' + p : p; }
        pos = trimmed.indexOf(p, pos) + p.length;
      }
      if (cur) out.push({ text: cur, start: start + curStart, end: start + curStart + cur.length });
    } else out.push({ text: trimmed, start: start + raw.indexOf(trimmed), end: start + raw.indexOf(trimmed) + trimmed.length });
  }
  return out;
}

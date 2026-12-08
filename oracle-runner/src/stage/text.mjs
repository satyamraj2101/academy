import { endsSentence } from './pronounce.mjs';
// Splitting narration into sentences, with the character range of each, so spoken timing can be mapped back onto the text.
export function splitSentences(text, max = 230) {
  const out = [];
  const re = /[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g;
  // a full stop after "Ltd.", "Mr.", "e.g." does not end a sentence: the pieces are joined again, so the voice does not stop in the middle of one
  const pieces = [];
  let m;
  while ((m = re.exec(text))) pieces.push({ raw: m[0], start: m.index });
  const merged = [];
  for (let i = 0; i < pieces.length; i++) {
    let cur = pieces[i];
    while (i + 1 < pieces.length && !endsSentence(cur.raw, pieces[i + 1].raw)) { cur = { raw: cur.raw + pieces[i + 1].raw, start: cur.start }; i++; }
    merged.push(cur);
  }
  for (const { raw, start } of merged) {
    const trimmed = raw.trim();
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

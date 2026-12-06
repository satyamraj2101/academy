// Cutting long documents into pieces the AI can read one at a time, and finding the pieces that matter for one lesson. No AI here.

const STOP = new Set('the and for are but not you your with from that this these those have has had was were will would can could should into onto over under than then them they their there here what when where which who whom how why also any all each other more most such some only own same too very just about after before between during through above below out off again further once both few its our ours his her him she hers been being does did doing a an as at be by do he i if in is it me my no of on or so to up us we'.split(' '));

export const words = (s) => (String(s).toLowerCase().match(/[a-z0-9][a-z0-9'-]{2,}/g) || []).filter(w => !STOP.has(w));

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;

/**
 * Splits text into chunks of about `size` characters at paragraph borders, never in the middle of a sentence when it can be helped.
 * Each chunk remembers the last heading above it, so a lesson can be matched to "the section called ...".
 */
export function chunkText(text, size = 12000) {
  const paras = String(text || '').replace(/\r\n?/g, '\n').split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
  const chunks = [];
  let cur = [], len = 0, heading = '', chunkHeading = '';
  const flush = () => { if (cur.length) { chunks.push({ i: chunks.length, heading: chunkHeading || heading, text: cur.join('\n\n') }); cur = []; len = 0; chunkHeading = ''; } };
  for (const p of paras) {
    const h = HEADING.exec(p.split('\n')[0]);
    if (h) { if (len > size * 0.5) flush(); heading = h[2]; if (!cur.length) chunkHeading = heading; }
    // a single paragraph longer than a chunk is cut at sentence ends
    const pieces = p.length > size ? p.match(/[^.!?\n]+[.!?]*\s*/g) || [p] : [p];
    for (const piece of pieces) {
      if (len + piece.length > size && cur.length) flush();
      if (!cur.length) chunkHeading = heading;
      cur.push(piece.trim()); len += piece.length;
    }
  }
  flush();
  return chunks;
}

/** The headings of a document, in order, with the chunk each one starts in. */
export function outlineOf(chunks) {
  const seen = new Set(), out = [];
  for (const c of chunks) if (c.heading && !seen.has(c.heading)) { seen.add(c.heading); out.push({ title: c.heading, chunk: c.i }); }
  return out;
}

/**
 * The chunks of a set of documents that best match a query, best first, as one excerpt that fits `maxChars`.
 * `docs` is [{ id, name, chunks }]. A word that appears in few chunks counts for more than one that appears in many.
 */
export function retrieve(docs, query, { k = 6, maxChars = 12000 } = {}) {
  const q = [...new Set(words(query))];
  if (!q.length) return { text: '', used: [] };
  const all = docs.flatMap(d => d.chunks.map(c => ({ d, c, tf: new Map() })));
  const df = new Map();
  for (const x of all) {
    for (const w of words(`${x.c.heading} ${x.c.text}`)) x.tf.set(w, (x.tf.get(w) || 0) + 1);
    for (const w of x.tf.keys()) df.set(w, (df.get(w) || 0) + 1);
  }
  const N = Math.max(1, all.length);
  const scored = all.map(x => {
    let s = 0;
    for (const w of q) {
      const tf = x.tf.get(w); if (!tf) continue;
      s += Math.log(1 + tf) * Math.log(1 + N / (df.get(w) || 1));
      if (x.c.heading && words(x.c.heading).includes(w)) s += 1.5;      // a word in the section title is a strong sign
    }
    return { ...x, s };
  }).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, k);
  const used = [], parts = [];
  let left = maxChars;
  for (const x of scored.sort((a, b) => a.d.id.localeCompare(b.d.id) || a.c.i - b.c.i)) {
    if (left < 400) break;
    const t = x.c.text.length > left ? `${x.c.text.slice(0, left)}…` : x.c.text;
    parts.push(`[${x.d.name}${x.c.heading ? `, ${x.c.heading}` : ''}]\n${t}`); left -= t.length + 40; used.push({ resourceId: x.d.id, chunk: x.c.i });
  }
  return { text: parts.join('\n\n'), used };
}

/** How many of the words of `phrase` appear in `haystack`: 0 to 1. Used to see whether a "must cover" item shows up in the outline. */
export function overlap(phrase, haystack) {
  const p = [...new Set(words(phrase))];
  if (!p.length) return 1;
  const h = new Set(words(haystack));
  // prefix match, so "negotiate" and "negotiating" count as the same word
  const hit = p.filter(w => h.has(w) || [...h].some(x => x.length > 4 && w.length > 4 && (x.startsWith(w.slice(0, 5)) && w.startsWith(x.slice(0, 5)))));
  return hit.length / p.length;
}

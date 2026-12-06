// Reading one attached document in full and writing down what it contains: its sections, topics, terms, procedures, facts, examples and
// warnings. The outline is designed from these notes (and from the exact passages they came from), so nothing depends on a model
// skimming the first page. `ask(task, prompt, opts)` returns a parsed JSON object; it is passed in so the logic can be tested without a model.
import { chunkText, outlineOf } from './chunk.mjs';

export const CHUNK_CHARS = 14000;
export const MAX_CHUNKS = 40;                // 40 x 14,000 = 560,000 characters, a little under the total a discovery may hold

export const fnv = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return `${s.length.toString(36)}-${h.toString(36)}`; };

const line = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const arr = (v, n, f) => (Array.isArray(v) ? v.map(f).filter(Boolean).slice(0, n) : []);
const dedupe = (items, key) => { const seen = new Set(), out = []; for (const x of items) { const k = key(x).toLowerCase().replace(/\W+/g, ' ').trim(); if (k && !seen.has(k)) { seen.add(k); out.push(x); } } return out; };

/** What one piece of a document held, from the model's answer: every list capped, every text trimmed. */
export function cleanPiece(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    section: line(r.section, 120), summary: line(r.summary, 400),
    topics: arr(r.topics, 8, t => (line(t?.name, 120) ? { name: line(t.name, 120), summary: line(t.summary, 300), level: ['basic', 'intermediate', 'advanced'].includes(t?.level) ? t.level : 'basic' } : null)),
    terms: arr(r.terms, 10, t => (line(t?.term, 80) && line(t?.definition, 400) ? { term: line(t.term, 80), definition: line(t.definition, 400) } : null)),
    procedures: arr(r.procedures, 4, p => (line(p?.name, 120) && Array.isArray(p?.steps) ? { name: line(p.name, 120), steps: arr(p.steps, 8, s => line(s, 240)) } : null)).filter(p => p.steps.length),
    facts: arr(r.facts, 10, f => line(f, 300)), examples: arr(r.examples, 4, e => line(e, 500)), warnings: arr(r.warnings, 5, w => line(w, 300)),
  };
}

export const piecePrompt = (name, i, n, text) => `You are reading part ${i + 1} of ${n} of the document "${name}" for a course creator who will turn it into a video course.
Write down only what this text says. Do not add anything from your own knowledge, and do not guess. If the text is mostly code or a table, describe what it shows.
Reply with ONLY JSON:
{"section":"the best title for this part","summary":"two sentences on what this part teaches","topics":[{"name":"","summary":"one sentence","level":"basic|intermediate|advanced"}],"terms":[{"term":"","definition":"as the text defines or uses it"}],"procedures":[{"name":"a task the reader can do","steps":["step"]}],"facts":["a specific fact, number, limit, name or rule stated here"],"examples":["a real example, scenario or sample the text gives"],"warnings":["a mistake, pitfall or limit the text warns about"]}
Keep to the limits: 8 topics, 10 terms, 4 procedures of at most 8 steps, 10 facts, 4 examples, 5 warnings. Leave a list empty when the text has nothing for it.

TEXT:
${text}`;

/** Joins the pieces of one document: duplicates removed, order kept, lists capped. */
export function mergePieces(pieces) {
  return {
    sections: pieces.map((p, i) => ({ chunk: i, title: p.section || `Part ${i + 1}`, summary: p.summary })).filter(s => s.title),
    topics: dedupe(pieces.flatMap(p => p.topics), t => t.name).slice(0, 60),
    terms: dedupe(pieces.flatMap(p => p.terms), t => t.term).slice(0, 60),
    procedures: dedupe(pieces.flatMap(p => p.procedures), p => p.name).slice(0, 20),
    facts: dedupe(pieces.flatMap(p => p.facts), f => f).slice(0, 60),
    examples: dedupe(pieces.flatMap(p => p.examples), e => e).slice(0, 30),
    warnings: dedupe(pieces.flatMap(p => p.warnings), w => w).slice(0, 30),
  };
}

/**
 * Reads a whole document. Returns the notes plus the chunks (kept in memory for finding passages later).
 * `onPart(done, total)` reports progress. A part the model could not read is skipped and counted, not fatal.
 */
export async function analyzeResource(ask, resource, { onPart } = {}) {
  const text = String(resource.text || '');
  let chunks = chunkText(text, CHUNK_CHARS);
  const truncated = chunks.length > MAX_CHUNKS;
  if (truncated) chunks = chunks.slice(0, MAX_CHUNKS);
  const pieces = []; let failed = 0;
  for (let i = 0; i < chunks.length; i++) {
    try { pieces.push(cleanPiece(await ask('analyze', piecePrompt(resource.name, i, chunks.length, chunks[i].text), { maxOut: 2400 }))); }
    catch (e) { if (e?.code === 'AI_EXHAUSTED') throw e; failed++; pieces.push(cleanPiece({})); }
    onPart?.(i + 1, chunks.length);
  }
  const m = mergePieces(pieces);
  // headings the document itself has are more trustworthy than the model's titles
  const own = outlineOf(chunks);
  if (own.length) m.sections = m.sections.map((s, i) => ({ ...s, title: chunks[i]?.heading || s.title }));
  let overview = { title: resource.name, summary: '', level: 'basic' };
  if (m.sections.length) {
    try {
      const r = await ask('analyze', `Document "${resource.name}". Its parts, in order:\n${m.sections.map(s => `- ${s.title}: ${s.summary}`).join('\n').slice(0, 9000)}\n\nReply with ONLY JSON: {"title":"what this document is, in under 10 words","summary":"three sentences: what it covers, who it is written for, what a reader can do after it","level":"basic|intermediate|advanced"}`, { maxOut: 500 });
      overview = { title: line(r?.title, 120) || resource.name, summary: line(r?.summary, 700), level: ['basic', 'intermediate', 'advanced'].includes(r?.level) ? r.level : 'basic' };
    } catch (e) { if (e?.code === 'AI_EXHAUSTED') throw e; }
  }
  const wordCount = (text.match(/\S+/g) || []).length;
  return { analysis: { v: 1, ...overview, ...m, words: wordCount, minutesToRead: Math.max(1, Math.round(wordCount / 220)), partsRead: chunks.length - failed, partsFailed: failed, truncated }, chunks };
}

/** The line a creator reads on the Resources tab. */
export const summaryLine = (a) => `${a.topics.length} topics, ${a.terms.length} terms, ${a.procedures.length} procedures, about ${a.minutesToRead} minutes to read`;

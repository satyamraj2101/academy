// Ask Soomy, step 1: find the passages of the course that answer a student's question. No model and no database in here.
// Lesson text is cut into passages (one per heading, long ones split by paragraph); video scripts are cut into one passage per scene.
// Passages are scored BM25-style on words (a light stemmer, no stop words). The current lesson is tried first and counts for more;
// the rest of the course fills in only when the lesson does not cover the question. With six courses this is cheap and needs no vectors.
export type PassageKind = 'text' | 'script';
export interface Passage { id: string; lessonId: string; lessonTitle: string; sectionIndex: number; heading: string; kind: PassageKind; text: string }
export interface LessonSource { lessonId: string; lessonTitle: string; sections: { type: string; content: string | null }[]; scriptScenes?: { title?: string; narration: string }[] }
export interface Hit { passage: Passage; score: number }

const STOP = new Set('a an and are as at be but by can do does for from how i if in is it its me my of on or so than that the their then there these this to was what when where which who why will with you your about into not no yes please tell explain mean means'.split(' '));
export const stem = (w: string) => w.length > 4 ? w.replace(/(ing|edly|ed|es|ly|s)$/, '') : w;
export function tokens(s: string): string[] {
  return (s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]+/g) || []).filter(w => w.length > 1 && !STOP.has(w)).map(stem);
}

const MAX_CHARS = 900;
const clean = (s: string) => s.replace(/\r/g, '').replace(/```[\s\S]*?```/g, m => m).trim();

/** One lesson's text and script as passages. Sections that are not text (quiz, video player, attachment) add nothing. */
export function passagesOf(src: LessonSource): Passage[] {
  const out: Passage[] = [];
  let n = 0;
  const push = (sectionIndex: number, heading: string, kind: PassageKind, text: string) => {
    const t = text.trim(); if (t.length < 20) return;
    out.push({ id: `${src.lessonId}:${n++}`, lessonId: src.lessonId, lessonTitle: src.lessonTitle, sectionIndex, heading: heading || src.lessonTitle, kind, text: t });
  };
  src.sections.forEach((s, i) => {
    if (s.type !== 'markdown' || !s.content) return;
    let heading = '', buf: string[] = [];
    const flush = () => {
      const body = buf.join('\n').trim(); buf = [];
      if (!body) return;
      if (body.length <= MAX_CHARS) return push(i, heading, 'text', body);
      let cur = '';
      for (const para of body.split(/\n{2,}/)) {
        if (cur && cur.length + para.length > MAX_CHARS) { push(i, heading, 'text', cur); cur = ''; }
        cur += (cur ? '\n\n' : '') + para;
      }
      push(i, heading, 'text', cur);
    };
    for (const line of clean(s.content).split('\n')) {
      const h = /^#{1,4}\s+(.*)$/.exec(line);
      if (h) { flush(); heading = h[1].trim(); } else buf.push(line);
    }
    flush();
  });
  (src.scriptScenes || []).forEach((sc, i) => push(-1 - i, sc.title || 'Video', 'script', sc.narration || ''));
  return out;
}

export interface Index { passages: Passage[]; tf: Map<string, number>[]; len: number[]; df: Map<string, number>; avg: number }
export function buildIndex(passages: Passage[]): Index {
  const tf: Map<string, number>[] = [], len: number[] = [], df = new Map<string, number>();
  for (const p of passages) {
    const m = new Map<string, number>(); const ts = tokens(`${p.heading} ${p.heading} ${p.text}`);
    for (const t of ts) m.set(t, (m.get(t) || 0) + 1);
    for (const t of m.keys()) df.set(t, (df.get(t) || 0) + 1);
    tf.push(m); len.push(ts.length);
  }
  return { passages, tf, len, df, avg: len.length ? len.reduce((a, b) => a + b, 0) / len.length : 1 };
}

const K1 = 1.4, B = 0.7;
/** BM25 score of every passage for the query; only passages that share at least one word are returned. */
export function score(idx: Index, query: string): Hit[] {
  const q = [...new Set(tokens(query))]; const N = idx.passages.length; const hits: Hit[] = [];
  if (!q.length) return hits;
  idx.passages.forEach((p, i) => {
    let s = 0, matched = 0;
    for (const t of q) {
      const f = idx.tf[i].get(t); if (!f) continue;
      matched++;
      const idf = Math.log(1 + N / (idx.df.get(t) || 1));   // always positive, even in a lesson of two passages
      s += idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * idx.len[i] / idx.avg));
    }
    // a question about one word needs that word; a longer one needs at least a third of its words, so one shared common word is not "coverage"
    if (matched && matched >= Math.ceil(q.length / 3)) hits.push({ passage: p, score: s * (0.6 + 0.4 * matched / q.length) });
  });
  return hits.sort((a, b) => b.score - a.score);
}

export const MIN_SCORE = 1.2;
export interface Retrieval { hits: Hit[]; covered: boolean; fromLesson: number }
/** Current lesson first; the course only when the lesson gives fewer than `want` good passages. `covered` is false when nothing clears MIN_SCORE. */
export function retrieve(lessons: LessonSource[], currentLessonId: string, query: string, want = 4): Retrieval {
  const all = lessons.flatMap(passagesOf);
  const here = all.filter(p => p.lessonId === currentLessonId);
  const good = (h: Hit[]) => h.filter(x => x.score >= MIN_SCORE);
  const own = good(score(buildIndex(here), query)).slice(0, want);
  let hits = own;
  if (own.length < Math.min(2, want)) {
    const rest = good(score(buildIndex(all), query)).filter(h => h.passage.lessonId !== currentLessonId);
    hits = [...own, ...rest].slice(0, want);
  }
  return { hits, covered: hits.length > 0, fromLesson: own.length };
}

export interface Source { lessonId: string; lessonTitle: string; sectionIndex: number; heading: string; kind: PassageKind }
/** What the student is shown for each passage used: where it came from and nothing of the script text. One entry per section. */
export function sourcesOf(hits: Hit[]): Source[] {
  const seen = new Set<string>(); const out: Source[] = [];
  for (const { passage: p } of hits) {
    const key = `${p.lessonId}:${p.sectionIndex}:${p.heading}`; if (seen.has(key)) continue; seen.add(key);
    out.push({ lessonId: p.lessonId, lessonTitle: p.lessonTitle, sectionIndex: p.sectionIndex, heading: p.heading, kind: p.kind });
  }
  return out;
}

/** True when `answer` repeats a run of `run` or more words from any script passage word for word: the tutor may use the script, not recite it. */
export function repeatsScript(answer: string, hits: Hit[], run = 9): boolean {
  const words = (s: string) => s.toLowerCase().match(/[a-z0-9']+/g) || [];
  const a = words(answer);
  if (a.length < run) return false;
  const grams = new Set<string>();
  for (const h of hits) if (h.passage.kind === 'script') { const w = words(h.passage.text); for (let i = 0; i + run <= w.length; i++) grams.add(w.slice(i, i + run).join(' ')); }
  if (!grams.size) return false;
  for (let i = 0; i + run <= a.length; i++) if (grams.has(a.slice(i, i + run).join(' '))) return true;
  return false;
}

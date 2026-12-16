// M9: what learners do with a course, for the person who made it. Where they stop watching each lesson video, which questions
// inside the video and in the quizzes they get wrong. Counts only: no learner is named. Pure functions; learner-stats.ts reads the rows.
// Kept free of authoring code, so both the studio and the school can serve it (the learner rows live in the school).

import type { GradedAnswers, Range, VideoContent } from '../../academy/_interactiveVideo';

/** Below this many learners a number says more about one person than about the lesson, so the screen says "too few yet". */
export const MIN_LEARNERS = 5;
export const BUCKETS = 20;

const parse = <T,>(s: unknown, fallback: T): T => { try { return typeof s === 'string' && s ? JSON.parse(s) : (s as T) ?? fallback; } catch { return fallback; } };
const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);

/**
 * How many of the viewers played each twentieth of the video, as a share of the viewers (0 to 100).
 * A viewer counts for a part when they played at least half of it, so skipping past a few seconds does not count as watching.
 */
export function retention(viewers: Range[][], duration: number, buckets = BUCKETS): number[] {
  if (!viewers.length || !(duration > 0)) return [];
  const size = duration / buckets;
  return Array.from({ length: buckets }, (_, i) => {
    const a = i * size, b = a + size;
    const n = viewers.filter(rs => rs.reduce((s, [x, y]) => s + Math.max(0, Math.min(b, y) - Math.max(a, x)), 0) >= size / 2).length;
    return pct(n, viewers.length);
  });
}

/** The place where the most viewers stop: the biggest fall from one part to the next, with the chapter it falls in. Null when nobody leaves early. */
export function biggestDrop(curve: number[], duration: number, chapters: Pick<VideoContent['chapters'][number], 'title' | 'start' | 'end'>[] = []) {
  let best = { i: -1, fall: 0 };
  for (let i = 1; i < curve.length; i++) { const fall = curve[i - 1] - curve[i]; if (fall > best.fall) best = { i, fall }; }
  if (best.i < 0 || best.fall < 10) return null;
  const at = Math.round((best.i * duration) / curve.length);
  const chapter = chapters.find(c => at >= c.start && at < c.end)?.title || null;
  return { at, fall: best.fall, chapter };
}

export interface VideoRow { watched: string | Range[]; answers: string | GradedAnswers; completed: number | boolean }

/** One lesson video: how many watched, how many finished, the watching curve, where most stop, and the in-video questions. */
export function videoStats(content: VideoContent, rows: VideoRow[]) {
  const ranges = rows.map(r => parse<Range[]>(r.watched, [])).filter(rs => rs.some(([a, b]) => b > a));
  const answers = rows.map(r => parse<GradedAnswers>(r.answers, {}));
  const curve = retention(ranges, content.duration);
  const watchedShare = ranges.length ? Math.round(ranges.reduce((s, rs) => s + Math.min(1, rs.reduce((n, [a, b]) => n + (b - a), 0) / content.duration), 0) / ranges.length * 100) : 0;
  return {
    videoId: content.videoId, title: content.title, duration: content.duration,
    viewers: ranges.length, finished: rows.filter(r => !!Number(r.completed)).length, watchedShare,
    few: ranges.length < MIN_LEARNERS, curve, drop: biggestDrop(curve, content.duration, content.chapters),
    checkpoints: content.checkpoints.map(cp => {
      const given = answers.map(a => a[cp.sceneId]).filter(Boolean);
      const wrong = given.filter(g => !g.correct).length;
      return { id: cp.sceneId, text: cp.question, answered: given.length, wrong, wrongShare: pct(wrong, given.length) };
    }),
  };
}

export interface QuestionRow { id: string; question_text: string; question_type?: string | null; correct_answer: string }
export interface AttemptRow { user_id: string; answers: string; attempted_at: string }

const sortedSet = (v: unknown): string[] => { const a = parse<unknown>(v, []); return Array.isArray(a) ? a.map(String).sort() : []; };
/** Graded the way the quiz endpoint grades it. Short answers are marked by a person, so they are left out (null). */
export function isRight(q: QuestionRow, given: unknown): boolean | null {
  if (q.question_type === 'short_answer') return null;
  if (q.question_type === 'multi_select') { const c = sortedSet(q.correct_answer), g = sortedSet(given); return c.length > 0 && c.length === g.length && c.every((x, i) => x === g[i]); }
  return given === q.correct_answer;
}

/**
 * Each question of a quiz: how many first tries answered it and how many got it wrong. Only a learner's first attempt counts,
 * because later attempts show what they remembered from the review, not what the lesson taught. Hardest first.
 */
export function questionStats(questions: QuestionRow[], attempts: AttemptRow[]) {
  const first = new Map<string, AttemptRow>();
  for (const a of [...attempts].sort((x, y) => x.attempted_at.localeCompare(y.attempted_at))) if (!first.has(a.user_id)) first.set(a.user_id, a);
  const tries = [...first.values()].map(a => parse<Record<string, unknown>>(a.answers, {}));
  const rows = questions.map(q => {
    let answered = 0, wrong = 0;
    for (const t of tries) {
      if (!(q.id in t) || t[q.id] === '' || t[q.id] == null) continue;
      const ok = isRight(q, t[q.id]);
      if (ok === null) continue;
      answered++; if (!ok) wrong++;
    }
    return { id: q.id, text: q.question_text, answered, wrong, wrongShare: pct(wrong, answered), graded: q.question_type !== 'short_answer' };
  });
  return { takers: tries.length, few: tries.length < MIN_LEARNERS, questions: rows.sort((a, b) => b.wrongShare - a.wrongShare || b.wrong - a.wrong) };
}

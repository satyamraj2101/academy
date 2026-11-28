// Editing the in-video questions without making the video again. The video only says "Quiz time" and waits; the question, the options,
// the right answer and the explanation live in the video's checkpoint data, so changing them is a data edit. Pure helpers, unit-tested.

export interface Question { sceneId: string; question: string; options: string[]; answer: number; explanation?: string | null; pauseAt: number; revealAt: number }
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 6;

/** What is wrong with a question, in plain words. Empty when it can be saved. */
export function questionProblems(q: Pick<Question, 'question' | 'options' | 'answer'>): string[] {
  const out: string[] = [];
  if (!q.question.trim()) out.push('Write the question.');
  if (q.options.length < MIN_OPTIONS) out.push(`Give at least ${MIN_OPTIONS} options.`);
  if (q.options.length > MAX_OPTIONS) out.push(`Use at most ${MAX_OPTIONS} options.`);
  if (q.options.some(o => !o.trim())) out.push('Every option needs text.');
  const seen = new Set(q.options.map(o => o.trim().toLowerCase()).filter(Boolean));
  if (seen.size !== q.options.filter(o => o.trim()).length) out.push('Two options are the same.');
  if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length) out.push('Mark which option is right.');
  return out;
}

/** Returns the video's JSON with one question changed. Everything else in the video is left exactly as it was. */
export function withQuestion(json: string, sceneId: string, next: Pick<Question, 'question' | 'options' | 'answer' | 'explanation'>): string {
  const v = JSON.parse(json);
  v.checkpoints = (v.checkpoints || []).map((c: Question) => (c.sceneId === sceneId ? {
    ...c, question: next.question.slice(0, 300), options: next.options.map(o => o.slice(0, 160)), answer: next.answer, explanation: next.explanation ? next.explanation.slice(0, 300) : null,
  } : c));
  return JSON.stringify(v);
}

/** Removing an option keeps the right answer pointing at the same option, or at none when that option was the one removed. */
export function removeOption(options: string[], answer: number, at: number): { options: string[]; answer: number } {
  const next = options.filter((_, i) => i !== at);
  return { options: next, answer: answer === at ? -1 : answer > at ? answer - 1 : answer };
}

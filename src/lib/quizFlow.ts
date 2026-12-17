// Small rules for taking a quiz one question at a time. Pure, so they are unit-tested.

export type QuizAnswer = string | string[];
interface Q { id: string; question_type?: string }

/** Whether a question has an answer worth moving on with: a choice, at least one box ticked, or some text. */
export function isAnswered(q: Q | undefined, a: QuizAnswer | undefined): boolean {
  if (!q || a === undefined || a === null) return false;
  if (q.question_type === 'multi_select') return Array.isArray(a) && a.length > 0;
  if (Array.isArray(a)) return a.length > 0;
  return a.trim().length > 0;
}

export function answeredCount(questions: Q[], answers: Record<string, QuizAnswer>): number {
  return questions.filter(q => isAnswered(q, answers[q.id])).length;
}

/** Letter keys that pick an option: A to H. Returns the option index, or -1 when the key is not a pick. */
export function optionIndexForKey(key: string, optionCount: number): number {
  if (key.length !== 1) return -1;
  const i = 'ABCDEFGH'.indexOf(key.toUpperCase());
  return i >= 0 && i < optionCount ? i : -1;
}

/**
 * How the questions are split into screens. On a phone, or whenever feedback comes after each question, a screen holds one question. On a
 * wide screen a short quiz (up to 10 questions) with no per-question feedback shows up to five at once.
 */
export const PAGE_SIZE_DESKTOP = 5;
export const SHORT_QUIZ_MAX = 10;
export function pageSize(opts: { wide: boolean; questionCount: number; instantFeedback: boolean }): number {
  return opts.wide && !opts.instantFeedback && opts.questionCount <= SHORT_QUIZ_MAX ? PAGE_SIZE_DESKTOP : 1;
}
export function paginate<T>(items: T[], size: number): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += Math.max(1, size)) pages.push(items.slice(i, i + Math.max(1, size)));
  return pages;
}
/** "Question 3 of 10", or "Questions 1 to 5 of 10" when a screen holds several. */
export function positionLabel(pageIndex: number, size: number, total: number): string {
  const first = pageIndex * size + 1, last = Math.min(total, first + size - 1);
  return first === last ? `Question ${first} of ${total}` : `Questions ${first} to ${last} of ${total}`;
}

export interface ReviewItem { correct: boolean | null; pendingGrading?: boolean }
/** The breakdown shown on the results screen. */
export function breakdown(review: ReviewItem[]): { correct: number; wrong: number; pending: number; total: number } {
  let correct = 0, wrong = 0, pending = 0;
  for (const r of review) { if (r.pendingGrading) pending++; else if (r.correct) correct++; else wrong++; }
  return { correct, wrong, pending, total: review.length };
}

/** Attempts a learner has left, or null when the quiz has no limit. */
export function attemptsLeft(maxAttempts: number | null | undefined, used: number): number | null {
  return maxAttempts ? Math.max(0, maxAttempts - used) : null;
}

/** What the retry policy says, in one sentence, for the start screen and the results. */
export function retryPolicyText(opts: { maxAttempts: number | null | undefined; used: number; best: number | null }): string {
  const left = attemptsLeft(opts.maxAttempts, opts.used);
  const best = opts.best !== null ? ` Best so far: ${opts.best}%.` : '';
  if (left === null) return `You can retake this quiz as often as you like. Your best score is kept.${best}`;
  if (left === 0) return `You have used all ${opts.maxAttempts} attempts. Your best score is kept.${best}`;
  return `You have ${left} of ${opts.maxAttempts} attempt${opts.maxAttempts === 1 ? '' : 's'} left. Your best score is kept.${best}`;
}

/** The number shown while the score ring fills: eases out over `ms`, then holds the real score. */
export function countUpValue(target: number, elapsedMs: number, ms = 600): number {
  const t = Math.min(1, Math.max(0, elapsedMs / ms));
  return Math.round(target * (1 - Math.pow(1 - t, 3)));
}
/** Circumference fraction of the ring that is filled for a score of 0 to 100. */
export function ringOffset(score: number, circumference: number): number {
  return circumference * (1 - Math.min(100, Math.max(0, score)) / 100);
}

// The daily goal. The learner picks how many "steps" a day is for them; the default is small on purpose (one step).
// One step is any one of: finishing a lesson, taking a quiz, or answering five review questions. Pure, so it is unit-tested.

export const DEFAULT_GOAL = 1;
export const MIN_GOAL = 1;
export const MAX_GOAL = 5;
export const GOAL_OPTIONS = [1, 2, 3, 5] as const;
export const REVIEW_QUESTIONS_PER_STEP = 5;

export interface DayActivity { lessons: number; quizzes: number; reviewAnswers: number }

export function clampGoal(n: unknown): number {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.min(MAX_GOAL, Math.max(MIN_GOAL, v)) : DEFAULT_GOAL;
}

export function stepsDone(a: DayActivity): number {
  const n = (x: number) => Math.max(0, Math.floor(x || 0));
  return n(a.lessons) + n(a.quizzes) + Math.floor(n(a.reviewAnswers) / REVIEW_QUESTIONS_PER_STEP);
}

export function goalProgress(a: DayActivity, target: number) {
  const goal = clampGoal(target);
  const steps = stepsDone(a);
  return { goal, steps, left: Math.max(0, goal - steps), met: steps >= goal, percent: Math.min(100, Math.round((steps / goal) * 100)) };
}

/** One line under the ring. Warm, never a scold. */
export function goalMessage(p: ReturnType<typeof goalProgress>): string {
  if (p.met) return p.steps > p.goal ? 'Goal met, and then some.' : 'Goal met for today.';
  if (p.steps === 0) return p.goal === 1 ? 'One step today: a lesson, a quiz or a short review.' : `${p.goal} steps today: lessons, quizzes or short reviews.`;
  return `${p.left} more ${p.left === 1 ? 'step' : 'steps'} to reach today's goal.`;
}

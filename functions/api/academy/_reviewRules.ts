// The review queue's rules: spaced repetition in the SM-2 style (SuperMemo 2), with no model involved. Pure, so the maths is unit-tested.
//
// Each question a learner has met is an "item" with an ease factor, a run of correct answers (`reps`) and an interval in days. A right answer
// pushes the next review further out (1 day, 6 days, then interval x ease); a wrong one brings it back tomorrow and starts the run again.
// Days are plain 'YYYY-MM-DD' strings (UTC, like the streak) so there is no clock or time zone inside these functions.

export interface ReviewState { ease: number; intervalDays: number; reps: number; lapses: number; dueOn: string }
export interface ReviewItemRow extends ReviewState { id: string }

export const START_EASE = 2.5;
export const MIN_EASE = 1.3;
export const MAX_INTERVAL_DAYS = 180;
/** How many questions one review session holds, and the time quoted for it (about 35 seconds a question). */
export const SESSION_SIZE = 5;
export const SECONDS_PER_QUESTION = 35;
/** A question answered right when the learner first met it (in a quiz) comes back after this many days. */
export const FIRST_RIGHT_GAP_DAYS = 3;

/** The right/wrong answers we get map onto SM-2's 0 to 5 scale: a right answer is a 4 ("correct after a little thought"), a wrong one a 1. */
export const QUALITY_RIGHT = 4;
export const QUALITY_WRONG = 1;

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

/** SM-2: the next state after an answer of quality 0 to 5, on `today`. */
export function schedule(prev: ReviewState, quality: number, today: string): ReviewState {
  const q = Math.min(5, Math.max(0, Math.round(quality)));
  if (q < 3) {
    // A lapse: start the run again and see it tomorrow. SM-2 leaves the ease alone on a failed answer.
    return { ease: prev.ease, intervalDays: 1, reps: 0, lapses: prev.lapses + 1, dueOn: addDays(today, 1) };
  }
  const reps = prev.reps + 1;
  const interval = reps === 1 ? 1 : reps === 2 ? 6 : Math.round(Math.max(1, prev.intervalDays) * prev.ease);
  const ease = Math.max(MIN_EASE, prev.ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
  const intervalDays = Math.min(MAX_INTERVAL_DAYS, interval);
  return { ease: round2(ease), intervalDays, reps, lapses: prev.lapses, dueOn: addDays(today, intervalDays) };
}
export const scheduleAnswer = (prev: ReviewState, correct: boolean, today: string) => schedule(prev, correct ? QUALITY_RIGHT : QUALITY_WRONG, today);

/**
 * The state of an item the first time we learn of it from a quiz attempt on `attemptDay`. A question got wrong is due straight away; one got right
 * counts as the first correct answer and comes back after a few days.
 */
export function seedState(correct: boolean, attemptDay: string): ReviewState {
  return correct
    ? { ease: START_EASE, intervalDays: FIRST_RIGHT_GAP_DAYS, reps: 1, lapses: 0, dueOn: addDays(attemptDay, FIRST_RIGHT_GAP_DAYS) }
    : { ease: START_EASE, intervalDays: 0, reps: 0, lapses: 1, dueOn: attemptDay };
}
/** A question got wrong again in a later quiz attempt: due now, run restarted. A right answer there leaves the schedule alone. */
export function lapseInQuiz(prev: ReviewState, attemptDay: string): ReviewState {
  return { ease: prev.ease, intervalDays: 0, reps: 0, lapses: prev.lapses + 1, dueOn: prev.dueOn < attemptDay ? prev.dueOn : attemptDay };
}

export const isDue = (item: { dueOn: string }, today: string) => item.dueOn <= today;

/**
 * The questions for one session: only items due today or earlier, most overdue first, then the ones forgotten most often, then the lowest ease,
 * then by id so the order never changes between two loads.
 */
export function selectQueue<T extends ReviewItemRow>(items: T[], today: string, limit = SESSION_SIZE): T[] {
  return items
    .filter(i => isDue(i, today))
    .sort((a, b) => (daysBetween(b.dueOn, today) - daysBetween(a.dueOn, today)) || (b.lapses - a.lapses) || (a.ease - b.ease) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, Math.max(0, limit));
}

export function estimateMinutes(questions: number): number {
  return questions <= 0 ? 0 : Math.max(1, Math.ceil((questions * SECONDS_PER_QUESTION) / 60));
}

/** What the dashboard card says. `dueTotal` is every item due today, `shown` is the size of the next session. */
export function queueSummary(dueTotal: number, nextDueOn: string | null, today: string, limit = SESSION_SIZE) {
  const shown = Math.min(Math.max(0, dueTotal), limit);
  const minutes = estimateMinutes(shown);
  const noun = (n: number) => `${n} ${n === 1 ? 'question' : 'questions'}`;
  let label: string;
  if (shown > 0) label = `${noun(shown)}, about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  else if (nextDueOn) {
    const gap = daysBetween(today, nextDueOn);
    label = gap <= 1 ? 'Nothing due. Next review tomorrow' : `Nothing due. Next review in ${gap} days`;
  } else label = 'Questions from your quizzes will show up here';
  return { dueTotal: Math.max(0, dueTotal), shown, minutes, label };
}

function round2(n: number) { return Math.round(n * 100) / 100; }

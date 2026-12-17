// Day-streak rules. Pure: days are 'YYYY-MM-DD' strings (UTC, the same clock the streak has always used).
//
// One missed day is forgiven: the streak "freezes" for a day and carries on when the learner next studies. Two or more missed days start a new
// streak (the longest one is always kept). The wording never scolds: a paused or ended streak just says what happens next.

export interface StreakRow { current: number; longest: number; lastActive: string | null }
/** How many days in a row may pass without activity before the streak starts again. 2 means "yesterday was missed, today still counts". */
export const MAX_GAP_DAYS = 2;

const diff = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

/** The streak after the learner does something on `today`. Calling it twice in one day changes nothing. */
export function advanceStreak(prev: StreakRow | null, today: string): StreakRow {
  if (!prev || !prev.lastActive) return { current: 1, longest: Math.max(1, prev?.longest || 0), lastActive: today };
  const gap = diff(prev.lastActive, today);
  if (gap <= 0) return prev;
  const current = gap <= MAX_GAP_DAYS ? prev.current + 1 : 1;
  return { current, longest: Math.max(prev.longest, current), lastActive: today };
}

export type StreakState = 'none' | 'done_today' | 'keep_going' | 'frozen' | 'fresh';
export interface StreakView { count: number; longest: number; state: StreakState; message: string; doneToday: boolean }

/** What to show right now. A streak the learner could still pick up shows its count; one that has lapsed shows 0 and an invitation. */
export function streakView(prev: StreakRow | null, today: string): StreakView {
  const longest = prev?.longest || 0;
  if (!prev || !prev.lastActive || prev.current <= 0) return { count: 0, longest, state: 'none', message: 'Finish a lesson or a review to start a streak.', doneToday: false };
  const gap = diff(prev.lastActive, today);
  if (gap <= 0) return { count: prev.current, longest, state: 'done_today', message: 'Done for today.', doneToday: true };
  if (gap === 1) return { count: prev.current, longest, state: 'keep_going', message: 'Do one thing today to keep it going.', doneToday: false };
  if (gap <= MAX_GAP_DAYS) return { count: prev.current, longest, state: 'frozen', message: 'Paused for a day. It carries on as soon as you study.', doneToday: false };
  return { count: 0, longest, state: 'fresh', message: longest > 0 ? `A fresh start is one lesson away. Your best is ${longest}.` : 'A fresh start is one lesson away.', doneToday: false };
}

/** The last seven days (oldest first) with whether each had any activity: the little week strip under the streak. */
export function weekStrip(activeDays: string[], today: string): { day: string; active: boolean; isToday: boolean }[] {
  const set = new Set(activeDays);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - (6 - i));
    const day = d.toISOString().slice(0, 10);
    return { day, active: set.has(day), isToday: day === today };
  });
}

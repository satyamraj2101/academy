import { describe, it, expect } from 'vitest';
import { schedule, scheduleAnswer, seedState, lapseInQuiz, selectQueue, queueSummary, estimateMinutes, addDays, daysBetween, START_EASE, MIN_EASE, MAX_INTERVAL_DAYS, SESSION_SIZE, type ReviewState } from '../../functions/api/academy/_reviewRules';
import { advanceStreak, streakView, weekStrip } from '../../functions/api/academy/_streakRules';
import { clampGoal, stepsDone, goalProgress, goalMessage, DEFAULT_GOAL } from '../../functions/api/academy/_dailyGoal';

const today = '2026-12-17';
const fresh: ReviewState = { ease: START_EASE, intervalDays: 0, reps: 0, lapses: 0, dueOn: today };

describe('SM-2 scheduling', () => {
  it('follows 1 day, then 6 days, then interval x ease for right answers', () => {
    const a = scheduleAnswer(fresh, true, today);
    expect(a).toMatchObject({ reps: 1, intervalDays: 1, dueOn: '2026-12-18' });
    const b = scheduleAnswer(a, true, '2026-12-18');
    expect(b).toMatchObject({ reps: 2, intervalDays: 6, dueOn: '2026-12-24' });
    const c = scheduleAnswer(b, true, '2026-12-24');
    expect(c).toMatchObject({ reps: 3, intervalDays: 15, dueOn: '2027-01-08' }); // 6 x 2.5
    expect(scheduleAnswer(c, true, '2027-01-08').intervalDays).toBe(38); // 15 x 2.5 = 37.5 rounds up
  });
  it('a wrong answer restarts the run, is due tomorrow, counts a lapse and leaves the ease alone', () => {
    const grown = { ease: 2.5, intervalDays: 15, reps: 3, lapses: 0, dueOn: today };
    expect(scheduleAnswer(grown, false, today)).toEqual({ ease: 2.5, intervalDays: 1, reps: 0, lapses: 1, dueOn: '2026-12-18' });
  });
  it('uses the SM-2 ease formula: quality 5 raises it, 4 holds it, 3 lowers it, never below 1.3', () => {
    expect(schedule(fresh, 5, today).ease).toBe(2.6);
    expect(schedule(fresh, 4, today).ease).toBe(2.5);
    expect(schedule(fresh, 3, today).ease).toBe(2.36);
    let s: ReviewState = { ...fresh, ease: 1.35 };
    for (let i = 0; i < 5; i++) s = schedule(s, 3, today);
    expect(s.ease).toBe(MIN_EASE);
  });
  it('treats quality under 3 as a lapse and clamps odd input', () => {
    expect(schedule(fresh, 2, today).reps).toBe(0);
    expect(schedule(fresh, -4, today).lapses).toBe(1);
    expect(schedule(fresh, 99, today).reps).toBe(1);
  });
  it('caps the interval', () => {
    const s = schedule({ ease: 2.5, intervalDays: 170, reps: 9, lapses: 0, dueOn: today }, 4, today);
    expect(s.intervalDays).toBe(MAX_INTERVAL_DAYS);
  });
  it('does not mutate what it was given', () => {
    const prev = Object.freeze({ ...fresh });
    expect(() => schedule(prev, 4, today)).not.toThrow();
  });
});

describe('seeding from quizzes', () => {
  it('a wrong answer is due on the day of the attempt', () => {
    expect(seedState(false, today)).toMatchObject({ reps: 0, lapses: 1, dueOn: today });
  });
  it('a right answer counts as the first correct run and returns in 3 days, so the next right answer gives 6', () => {
    const s = seedState(true, today);
    expect(s).toMatchObject({ reps: 1, dueOn: '2026-12-20' });
    expect(scheduleAnswer(s, true, '2026-12-20').intervalDays).toBe(6);
  });
  it('getting a known item wrong again in a later quiz makes it due now', () => {
    const known = { ease: 2.5, intervalDays: 15, reps: 3, lapses: 0, dueOn: '2027-01-08' };
    expect(lapseInQuiz(known, today)).toMatchObject({ reps: 0, lapses: 1, dueOn: today });
  });
});

describe('queue selection', () => {
  const item = (id: string, dueOn: string, over: Partial<ReviewState> = {}) => ({ id, ease: 2.5, intervalDays: 1, reps: 1, lapses: 0, dueOn, ...over });
  it('only picks items due today or earlier', () => {
    const q = selectQueue([item('a', '2026-12-18'), item('b', today), item('c', '2026-12-10')], today);
    expect(q.map(i => i.id)).toEqual(['c', 'b']);
  });
  it('orders by how overdue, then lapses, then ease, then id', () => {
    const q = selectQueue([item('z', today), item('y', today, { lapses: 2 }), item('x', today, { ease: 1.8 }), item('w', today), item('old', '2026-12-01')], today);
    expect(q.map(i => i.id)).toEqual(['old', 'y', 'x', 'w', 'z']);
  });
  it('holds at most five by default, or the limit given', () => {
    const many = Array.from({ length: 12 }, (_, i) => item(`i${String(i).padStart(2, '0')}`, today));
    expect(selectQueue(many, today)).toHaveLength(SESSION_SIZE);
    expect(selectQueue(many, today, 3)).toHaveLength(3);
    expect(selectQueue(many, today, 0)).toEqual([]);
  });
  it('is stable: the same input gives the same order', () => {
    const many = [item('b', today), item('a', today)];
    expect(selectQueue(many, today).map(i => i.id)).toEqual(['a', 'b']);
  });
});

describe('queue summary', () => {
  it('says "5 questions, about 3 minutes"', () => {
    expect(queueSummary(9, null, today).label).toBe('5 questions, about 3 minutes');
    expect(queueSummary(5, null, today)).toMatchObject({ shown: 5, minutes: 3, dueTotal: 5 });
  });
  it('is singular for one question', () => {
    expect(queueSummary(1, null, today).label).toBe('1 question, about 1 minute');
  });
  it('says when the next review is, or what will fill the queue, when nothing is due', () => {
    expect(queueSummary(0, '2026-12-18', today).label).toBe('Nothing due. Next review tomorrow');
    expect(queueSummary(0, '2026-12-24', today).label).toBe('Nothing due. Next review in 7 days');
    expect(queueSummary(0, null, today).label).toMatch(/from your quizzes/);
  });
  it('estimates time from the number of questions', () => {
    expect([0, 1, 2, 5, 10].map(estimateMinutes)).toEqual([0, 1, 2, 3, 6]);
  });
});

describe('day helpers', () => {
  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(daysBetween('2026-12-17', '2026-12-24')).toBe(7);
  });
});

describe('streak rules', () => {
  const s = (current: number, lastActive: string | null, longest = current) => ({ current, longest, lastActive });
  it('starts at 1, and a second activity on the same day changes nothing', () => {
    expect(advanceStreak(null, today)).toEqual(s(1, today));
    expect(advanceStreak(s(4, today), today)).toEqual(s(4, today));
  });
  it('adds a day when the last activity was yesterday', () => {
    expect(advanceStreak(s(4, '2026-12-16'), today)).toEqual(s(5, today));
  });
  it('forgives exactly one missed day', () => {
    expect(advanceStreak(s(4, '2026-12-15'), today)).toEqual(s(5, today));
    expect(advanceStreak(s(4, '2026-12-14'), today)).toEqual(s(1, today, 4));
  });
  it('never loses the longest streak', () => {
    expect(advanceStreak(s(1, '2026-11-01', 12), today)).toEqual({ current: 1, longest: 12, lastActive: today });
  });
  it('shows the right state and no scolding words', () => {
    expect(streakView(null, today)).toMatchObject({ count: 0, state: 'none' });
    expect(streakView(s(3, today), today)).toMatchObject({ count: 3, state: 'done_today', doneToday: true });
    expect(streakView(s(3, '2026-12-16'), today)).toMatchObject({ count: 3, state: 'keep_going' });
    expect(streakView(s(3, '2026-12-15'), today)).toMatchObject({ count: 3, state: 'frozen' });
    const lapsed = streakView(s(3, '2026-12-10', 9), today);
    expect(lapsed).toMatchObject({ count: 0, state: 'fresh' });
    for (const v of [lapsed, streakView(s(3, '2026-12-15'), today), streakView(s(3, '2026-12-16'), today)]) expect(v.message).not.toMatch(/lost|broke|fail|miss|shame|sorry/i);
  });
  it('draws a seven-day strip ending today', () => {
    const w = weekStrip(['2026-12-17', '2026-12-15', '2026-12-01'], today);
    expect(w).toHaveLength(7);
    expect(w[0].day).toBe('2026-12-11');
    expect(w.filter(d => d.active).map(d => d.day)).toEqual(['2026-12-15', '2026-12-17']);
    expect(w[6]).toMatchObject({ day: today, isToday: true, active: true });
  });
});

describe('daily goal', () => {
  it('defaults small and clamps what a learner can set', () => {
    expect(DEFAULT_GOAL).toBe(1);
    expect([0, 1, 3, 5, 9, 'x', null, 2.6].map(clampGoal)).toEqual([1, 1, 3, 5, 5, 1, 1, 3]);
  });
  it('counts lessons, quizzes and sets of five review answers as steps', () => {
    expect(stepsDone({ lessons: 1, quizzes: 1, reviewAnswers: 5 })).toBe(3);
    expect(stepsDone({ lessons: 0, quizzes: 0, reviewAnswers: 4 })).toBe(0);
    expect(stepsDone({ lessons: -2, quizzes: NaN as any, reviewAnswers: 12 })).toBe(2);
  });
  it('reports progress, capped at 100%', () => {
    expect(goalProgress({ lessons: 0, quizzes: 0, reviewAnswers: 0 }, 2)).toEqual({ goal: 2, steps: 0, left: 2, met: false, percent: 0 });
    expect(goalProgress({ lessons: 1, quizzes: 0, reviewAnswers: 0 }, 2)).toMatchObject({ steps: 1, left: 1, percent: 50, met: false });
    expect(goalProgress({ lessons: 4, quizzes: 0, reviewAnswers: 0 }, 2)).toMatchObject({ percent: 100, met: true, left: 0 });
  });
  it('words the state kindly', () => {
    expect(goalMessage(goalProgress({ lessons: 0, quizzes: 0, reviewAnswers: 0 }, 1))).toMatch(/One step today/);
    expect(goalMessage(goalProgress({ lessons: 1, quizzes: 0, reviewAnswers: 0 }, 3))).toBe('2 more steps to reach today\'s goal.');
    expect(goalMessage(goalProgress({ lessons: 1, quizzes: 0, reviewAnswers: 0 }, 1))).toBe('Goal met for today.');
  });
});

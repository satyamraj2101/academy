// @vitest-environment node
// The rules behind "Your path": the config is sane, answers map to the course order the table says, prerequisites come first,
// lessons are never touched, and the model's one-liner is only ever accepted when it is a short plain sentence.
import { describe, it, expect } from 'vitest';
import { DIAGNOSTIC, EXPERIENCES, GOALS, GOAL_WEIGHTS, LEVEL_FIT, PATH_LENGTH, ROLES, ROLE_WEIGHTS, TOPIC_WORDS } from '../../functions/api/academy/_pathConfig';
import { answersKey, buildPath, cleanReason, courseTopics, fallbackReason, parseAnswers, parseReasons, reasonPrompt, scoreDiagnostic, studentLevel, type PathAnswers, type PathCourse } from '../../functions/api/academy/_pathRules';

const A = (o: Partial<PathAnswers> = {}): PathAnswers => ({ role: 'newcomer', goal: 'basics', experience: 'new', diagnostic: null, ...o });
const C = (id: string, title: string, level: string, price = 100, extra: Partial<PathCourse> = {}): PathCourse => ({ id, title, level, price_usd: price, category: 'CLM', ...extra });

// the shape of the real catalogue
const CATALOG: PathCourse[] = [
  C('intro', 'CLM Platform Fundamentals', 'Beginner', 0),
  C('admin', 'Platform Master Administration', 'Intermediate', 1500),
  C('flow', 'Advanced Workflow & Automation', 'Advanced', 3000),
  C('consult', 'Enterprise CLM Consulting Mastery', 'Expert', 8000),
  C('legal', 'Contract Negotiation and Clause Libraries', 'Beginner', 400),
];
const order = (a: PathAnswers, courses = CATALOG, done: string[] = []) => buildPath({ answers: a, courses, completedIds: done }).map(i => i.courseId);

describe('the config is readable and consistent', () => {
  it('every weight points at a real topic', () => {
    for (const w of [...Object.values(ROLE_WEIGHTS), ...Object.values(GOAL_WEIGHTS)]) for (const t of Object.keys(w)) expect(Object.keys(TOPIC_WORDS)).toContain(t);
  });
  it('has weights for every role and goal and a level row for every level', () => {
    expect(Object.keys(ROLE_WEIGHTS).sort()).toEqual(ROLES.map(r => r.id).sort());
    expect(Object.keys(GOAL_WEIGHTS).sort()).toEqual(GOALS.map(g => g.id).sort());
    for (const row of Object.values(LEVEL_FIT)) expect(Object.keys(row).sort()).toEqual(['Advanced', 'Beginner', 'Expert', 'Intermediate']);
  });
  it('has five check questions, each with one right option that exists', () => {
    expect(DIAGNOSTIC).toHaveLength(5);
    for (const q of DIAGNOSTIC) { expect(q.answer).toBeGreaterThanOrEqual(0); expect(q.answer).toBeLessThan(q.options.length); expect(new Set(q.options).size).toBe(q.options.length); }
    expect(new Set(DIAGNOSTIC.map(q => q.id)).size).toBe(5);
  });
});

describe('tagging courses', () => {
  it('finds the topics from title, subtitle and category', () => {
    expect(courseTopics({ title: 'CLM Platform Fundamentals' })).toEqual(expect.arrayContaining(['basics', 'administration']));
    expect(courseTopics({ title: 'Advanced Workflow & Automation' })).toContain('workflow');
    expect(courseTopics({ title: 'Anything', category: 'Implementation' })).toContain('implementation');
    expect(courseTopics({ title: 'Cooking' })).toEqual([]);
  });
});

describe('the mapping from answers to a course order', () => {
  it('sends a newcomer who wants the basics to the free intro first', () => {
    expect(order(A())[0]).toBe('intro');
  });
  it('a contract manager who is new starts with the contracts course after the free intro', () => {
    expect(order(A({ role: 'contracts', goal: 'basics' })).slice(0, 2)).toEqual(['intro', 'legal']);
  });
  it('a platform admin who wants to run the platform starts with administration', () => {
    expect(order(A({ role: 'admin', goal: 'run', experience: 'some' }))[0]).toBe('admin');
  });
  it('a workflow designer with experience starts with the workflow course', () => {
    expect(order(A({ role: 'admin', goal: 'workflows', experience: 'experienced' }))[0]).toBe('flow');
  });
  it('a consultant who wants to lead projects and is experienced starts with consulting', () => {
    expect(order(A({ role: 'consultant', goal: 'rollouts', experience: 'experienced' }))[0]).toBe('consult');
  });
  it('a beginner is not sent to the expert course first', () => {
    expect(order(A({ role: 'consultant', goal: 'rollouts', experience: 'new' }))[0]).not.toBe('consult');
  });
  it('different answers give different orders (the answers matter)', () => {
    const orders = new Set([order(A()), order(A({ role: 'admin', goal: 'run', experience: 'some' })), order(A({ role: 'consultant', goal: 'rollouts', experience: 'experienced' }))].map(o => o.join()));
    expect(orders.size).toBe(3);
  });
  it('is the same every time for the same answers', () => {
    expect(order(A({ role: 'legal', goal: 'certified', experience: 'some' }))).toEqual(order(A({ role: 'legal', goal: 'certified', experience: 'some' })));
  });
  it('lists at most the configured number of courses', () => {
    const many = Array.from({ length: 12 }, (_, i) => C(`c${i}`, `Course ${i}`, 'Beginner'));
    expect(order(A(), many)).toHaveLength(PATH_LENGTH);
  });
});

describe('level: experience, nudged by the five-question check', () => {
  const allRight = Object.fromEntries(DIAGNOSTIC.map(q => [q.id, q.answer]));
  const allWrong = Object.fromEntries(DIAGNOSTIC.map(q => [q.id, (q.answer + 1) % q.options.length]));
  it('scores the check', () => {
    expect(scoreDiagnostic(allRight)).toEqual({ right: 5, answered: 5, total: 5 });
    expect(scoreDiagnostic(allWrong).right).toBe(0);
    expect(scoreDiagnostic(null)).toEqual({ right: 0, answered: 0, total: 5 });
  });
  it('uses experience alone when the check was skipped or left unfinished', () => {
    expect(studentLevel(A({ experience: 'experienced' }))).toBe(2);
    expect(studentLevel(A({ experience: 'experienced', diagnostic: { d1: 0 } }))).toBe(2);
  });
  it('moves a new student who knows it all up, and an experienced one who does not down, but only one step', () => {
    expect(studentLevel(A({ experience: 'new', diagnostic: allRight }))).toBe(1);
    expect(studentLevel(A({ experience: 'experienced', diagnostic: allWrong }))).toBe(1);
    expect(studentLevel(A({ experience: 'some', diagnostic: allRight }))).toBe(2);
  });
  it('a high check score changes the first course', () => {
    const low = order(A({ role: 'admin', goal: 'run', experience: 'new', diagnostic: allWrong }));
    const high = order(A({ role: 'admin', goal: 'run', experience: 'new', diagnostic: allRight }));
    expect(low[0]).toBe('intro');
    expect(high[0]).toBe('admin');
  });
});

describe('order rules that never bend', () => {
  it('puts a prerequisite before the course that needs it, pulling it in if it was cut', () => {
    const courses = [C('b', 'Workflow Automation', 'Advanced', 0, { prerequisites: [{ courseId: 'a' }] }), C('a', 'Cooking', 'Beginner', 900)];
    const o = order(A({ role: 'admin', goal: 'workflows', experience: 'experienced' }), courses);
    expect(o).toEqual(['a', 'b']);
  });
  it('survives a prerequisite loop', () => {
    const courses = [C('a', 'A', 'Beginner', 0, { prerequisites: [{ courseId: 'b' }] }), C('b', 'B', 'Beginner', 0, { prerequisites: [{ courseId: 'a' }] })];
    expect(order(A(), courses).sort()).toEqual(['a', 'b']);
  });
  it('keeps finished courses in the list, marked done, and makes the first unfinished one the current step', () => {
    const p = buildPath({ answers: A(), courses: CATALOG, completedIds: ['intro'] });
    expect(p[0]).toMatchObject({ courseId: 'intro', state: 'done', done: true });
    expect(p.filter(i => i.state === 'current')).toHaveLength(1);
    expect(p.find(i => i.state === 'current')!.position).toBe(2);
    expect(p.slice(2).every(i => i.state === 'upcoming')).toBe(true);
  });
  it('has no current step when everything is done', () => {
    const p = buildPath({ answers: A(), courses: CATALOG, completedIds: CATALOG.map(c => c.id) });
    expect(p.every(i => i.state === 'done')).toBe(true);
  });
  it('an admin-curated learning path settles ties between equal courses', () => {
    const twins = [C('x', 'Twin X', 'Beginner', 0), C('y', 'Twin Y', 'Beginner', 0)];
    expect(buildPath({ answers: A(), courses: twins, completedIds: [], curated: { y: 1, x: 2 } }).map(i => i.courseId)).toEqual(['y', 'x']);
    expect(buildPath({ answers: A(), courses: twins, completedIds: [] }).map(i => i.courseId)).toEqual(['x', 'y']);
  });
  it('has an empty path for an empty catalogue', () => { expect(order(A(), [])).toEqual([]); });
});

describe('answers are checked', () => {
  it('accepts clean answers', () => { expect(parseAnswers({ role: 'legal', goal: 'basics', experience: 'some' })).toMatchObject({ ok: true }); });
  it('says what is wrong, in words', () => {
    expect(parseAnswers({ role: 'wizard', goal: 'basics', experience: 'some' })).toEqual({ ok: false, error: 'Pick the role that fits you best' });
    expect(parseAnswers({ role: 'legal', goal: 'x', experience: 'some' })).toMatchObject({ ok: false });
    expect(parseAnswers(null)).toMatchObject({ ok: false });
    expect(parseAnswers({ role: 'legal', goal: 'basics', experience: 'some', diagnostic: { d1: 99 } })).toMatchObject({ ok: false });
  });
  it('ignores unknown question ids in the check', () => {
    const r = parseAnswers({ role: 'legal', goal: 'basics', experience: 'some', diagnostic: { d1: 0, zzz: 1 } });
    expect(r.ok && r.answers.diagnostic).toEqual({ d1: 0 });
  });
  it('the key changes with any answer, so a saved reason is not reused for different answers', () => {
    const k = (o: Partial<PathAnswers>) => answersKey(A(o));
    expect(new Set([k({}), k({ role: 'legal' }), k({ goal: 'run' }), k({ experience: 'some' }), k({ diagnostic: { d1: 0 } })]).size).toBe(5);
    expect(k({})).toBe(k({}));
  });
});

describe('the one-line reason', () => {
  it('the rules write a true sentence of their own', () => {
    expect(fallbackReason(A({ role: 'contracts' }), { title: 'x', price_usd: 0 }, 1)).toBe('Start here because you manage contracts day to day.');
    expect(fallbackReason(A(), { title: 'x', price_usd: 0 }, 2)).toBe('A free way in, because you want to understand how CLM works.');
    expect(fallbackReason(A({ experience: 'experienced' }), { title: 'x', price_usd: 900 }, 3)).toMatch(/^Next because /);
  });
  it('the prompt carries the answers and the courses in order, and tells the model to add nothing', () => {
    const p = reasonPrompt(A({ role: 'contracts' }), [{ title: 'One', level: 'Beginner' }, { title: 'Two' }]);
    expect(p).toContain('you manage contracts day to day');
    expect(p.indexOf('1. One')).toBeLessThan(p.indexOf('2. Two'));
    expect(p).toMatch(/Do not .*add facts/);
  });
  it('accepts a JSON array of short sentences, with or without a code fence', () => {
    expect(parseReasons('```json\n["Start here because you manage contracts.", "Then learn the platform it runs on."]\n```', 2)).toEqual(['Start here because you manage contracts.', 'Then learn the platform it runs on.']);
  });
  it('refuses anything else', () => {
    expect(parseReasons('no json', 1)).toBeNull();
    expect(parseReasons('["ok sentence here."]', 2)).toBeNull();
    expect(parseReasons('[""]', 1)).toBeNull();
    expect(parseReasons('["' + 'word '.repeat(40) + '"]', 1)).toBeNull();
    expect(parseReasons('[1]', 1)).toBeNull();
  });
  it('strips markup and adds a full stop', () => {
    expect(cleanReason('**Start here** because you work in legal')).toBe('Start here because you work in legal.');
    expect(cleanReason('<b>x</b>')).toBeNull();
  });
});

import { describe, it, expect } from 'vitest';
import { goalCoverage, sameGoal, cleanLinks, goalsInScope, type GoalFacts } from '../../functions/api/admin/academy/_goals';
import { readiness, emptyDoc, newModule, newLesson } from '../../functions/api/admin/academy/_discovery';

const facts = (over: Partial<GoalFacts> = {}): GoalFacts => ({
  lessons: [
    { lessonId: 'L1', title: 'Indemnity', moduleId: 'M1', goals: ['Explain who pays under an indemnity', 'Spot an uncapped indemnity'] },
    { lessonId: 'L2', title: 'Caps', moduleId: 'M1', goals: ['Read a liability cap', 'Name what a cap leaves out'] },
  ],
  quizzes: [{ id: 'Q1', title: 'Risk quiz', moduleId: 'M1', final: false, questionIds: ['a', 'b'] }, { id: 'F', title: 'Final', moduleId: null, final: true, questionIds: ['f1'] }],
  links: [], hasCertificate: true, prerequisites: [], ...over,
});
const ids = (f: { id: string }[]) => f.map(x => x.id);

describe('learning goals (Q13)', () => {
  it('counts a goal as tested only through a question that still exists, and keeps the final assessment apart', () => {
    const c = goalCoverage(facts({ links: [{ questionId: 'a', lessonId: 'L1', goal: 'explain who pays under an indemnity.' }, { questionId: 'gone', lessonId: 'L1', goal: 'Spot an uncapped indemnity' }, { questionId: 'f1', lessonId: 'L2', goal: 'Read a liability cap' }] }));
    const l1 = c.lessons[0].goals, l2 = c.lessons[1].goals;
    expect(l1.map(g => g.tested)).toEqual([1, 0]);
    expect(l2.map(g => [g.tested, g.inFinal])).toEqual([[0, true], [0, false]]);
    expect(ids(c.findings)).toEqual(['goals-untested', 'goals-final']);
    expect(c.findings[0].text).toMatch(/^3 learning goals no quiz question tests yet/);
  });
  it('asks for 2 or 3 goals per lesson, in the plan and before publishing', () => {
    const c = goalCoverage(facts({ lessons: [{ lessonId: 'L1', title: 'One', moduleId: 'M1', goals: ['Only goal'] }, { lessonId: 'L2', title: 'Four', moduleId: 'M1', goals: ['a', 'b', 'c', 'd'] }, { lessonId: 'L3', title: 'None', moduleId: 'M1', goals: [' '] }] }));
    expect(ids(c.findings).slice(0, 3)).toEqual(['goals-none', 'goals-few', 'goals-many']);
    const doc = emptyDoc(); doc.modules = [{ ...newModule('M'), lessons: [{ ...newLesson('One goal'), objectives: ['x'] }, { ...newLesson('Two goals'), objectives: ['x', 'y'] }] }];
    expect(readiness(doc).warnings.join(' ')).toContain('Each lesson should have 2 or 3 learning goals; this one does not: One goal.');
  });
  it('warns when a course with a certificate has no final assessment, and stays quiet when every goal is covered', () => {
    expect(ids(goalCoverage(facts({ quizzes: [{ id: 'Q1', title: 'Risk quiz', moduleId: 'M1', final: false, questionIds: ['a'] }] })).findings)).toContain('goals-no-final');
    const every = facts().lessons.flatMap(l => l.goals.flatMap(g => [{ questionId: 'a', lessonId: l.lessonId, goal: g }, { questionId: 'f1', lessonId: l.lessonId, goal: g }]));
    expect(goalCoverage(facts({ links: every })).findings).toEqual([]);
    expect(ids(goalCoverage(facts({ links: every.filter(k => k.questionId === 'a'), hasCertificate: false })).findings)).toEqual([]);
  });
});

describe('prerequisites against the goals (X5)', () => {
  it('flags a goal a prerequisite already teaches, and a prerequisite that is not live', () => {
    const c = goalCoverage(facts({ hasCertificate: false, prerequisites: [{ courseId: 'P', title: 'Contract basics', status: 'not_live', enforcement: 'hard', goals: ['Read the liability cap'] }] }));
    expect(c.lessons[1].goals[0].taughtBy).toBe('Contract basics');
    const f = c.findings.filter(x => x.id.startsWith('prereq'));
    expect(f.map(x => x.id)).toEqual(['prereq-not-live', 'prereq-repeat']);
    expect(f[0].text).toContain('learners cannot enroll here until a required one is');
  });
  it('compares goals by their words, not by small words or punctuation', () => {
    expect(sameGoal('Read a liability cap.', 'read the  liability cap')).toBe(true);
    expect(sameGoal('Read a liability cap', 'Negotiate a liability cap')).toBe(false);
    expect(sameGoal('Caps', 'Caps!')).toBe(true);
  });
});

describe('linking a question to goals', () => {
  it('offers a module quiz its own lessons and the lessons holding it, and the final every lesson', () => {
    const f = { lessons: [...facts().lessons, { lessonId: 'L3', title: 'Other', moduleId: 'M2', goals: ['g'] }] };
    expect(goalsInScope(f, { moduleId: 'M1', final: false }).map(l => l.lessonId)).toEqual(['L1', 'L2']);
    expect(goalsInScope(f, { moduleId: 'M1', final: false }, ['L3']).map(l => l.lessonId)).toEqual(['L1', 'L2', 'L3']);
    expect(goalsInScope(f, { moduleId: 'M1', final: true }).map(l => l.lessonId)).toEqual(['L1', 'L2', 'L3']);
  });
  it('keeps only goals in scope, in the plan wording, each once', () => {
    const scope = facts().lessons;
    expect(cleanLinks(scope, [{ lessonId: 'L1', goal: 'spot an uncapped indemnity.' }, { lessonId: 'L1', goal: 'Spot an uncapped indemnity' }, { lessonId: 'L9', goal: 'x' }, { lessonId: 'L2', goal: 'made up' }, null as any]))
      .toEqual([{ lessonId: 'L1', goal: 'Spot an uncapped indemnity' }]);
  });
});

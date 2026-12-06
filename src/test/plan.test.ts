import { describe, it, expect } from 'vitest';
import { emptyDoc, newLesson, newModule, cleanDoc, type DiscoveryDoc } from '../../functions/api/admin/academy/_discovery';
import { comparePlan, planToCourse, courseToPlan, lessonStage, type PlanFacts, type LessonFact } from '../../functions/api/admin/academy/_plan';

const lesson = (id: string, title: string, over: Record<string, unknown> = {}) => ({ ...newLesson(title), id, summary: 'Teaches the idea.', ...over });
const lf = (id: string, title: string, sort: number, over: Partial<LessonFact> = {}): LessonFact =>
  ({ id, title, sort, textChars: 600, review: 'reviewed', hasVideo: true, draft: null, assignments: 0, ...over });

function plan(): DiscoveryDoc {
  const d = emptyDoc();
  d.brief = { topic: 'Contract redlining', audience: 'In-house counsel new to CLM', level: 'Beginner', goal: 'Negotiate the riskiest clauses', duration: '4 weeks', tone: '' };
  d.modules = [
    { ...newModule('Risk'), id: 'mod_a', moduleId: 'M1', description: 'The clauses that matter.', lessons: [lesson('les_1', 'Indemnity', { lessonId: 'L1' }), lesson('les_2', 'Liability', { lessonId: 'L2' })] },
    { ...newModule('Negotiation'), id: 'mod_b', moduleId: 'M2', description: '', lessons: [lesson('les_3', 'Redlining', { lessonId: 'L3' })] },
  ];
  return d;
}
function facts(): PlanFacts {
  return {
    course: { id: 'C1', title: 'Contract redlining', description: 'Negotiate the riskiest clauses', level: 'Beginner', duration: '4 weeks' },
    modules: [
      { id: 'M1', title: 'Risk', description: 'The clauses that matter.', sort: 1, quizzes: 1, lessons: [lf('L1', 'Indemnity', 1), lf('L2', 'Liability', 2)] },
      { id: 'M2', title: 'Negotiation', description: '', sort: 2, quizzes: 1, lessons: [lf('L3', 'Redlining', 1)] },
    ],
  };
}

describe('lessonStage', () => {
  it('walks from created to video', () => {
    expect(lessonStage(undefined)).toBe('planned');
    expect(lessonStage(lf('a', 'a', 1, { textChars: 10, hasVideo: false, review: 'none' }))).toBe('created');
    expect(lessonStage(lf('a', 'a', 1, { hasVideo: false, review: 'none' }))).toBe('written');
    expect(lessonStage(lf('a', 'a', 1, { hasVideo: false }))).toBe('reviewed');
    expect(lessonStage(lf('a', 'a', 1, { hasVideo: false, draft: 'review' }))).toBe('scripted');
    expect(lessonStage(lf('a', 'a', 1, { hasVideo: false, draft: 'failed' }))).toBe('reviewed');
    expect(lessonStage(lf('a', 'a', 1))).toBe('video');
  });
});

describe('comparePlan', () => {
  it('a finished course is 100% with nothing drifting', () => {
    const c = comparePlan(plan(), facts());
    expect(c.summary).toMatchObject({ lessons: 3, complete: 3, percent: 100, drift: 0, extra: 0, orphans: 0, planned: 0 });
    expect(c.modules.every(m => m.complete && m.stage === 'complete')).toBe(true);
  });

  it('says what is missing against what the plan wants', () => {
    const f = facts();
    f.modules[0].lessons[0] = lf('L1', 'Indemnity', 1, { textChars: 50, review: 'none', hasVideo: false });
    f.modules[0].lessons[1] = lf('L2', 'Liability', 2, { review: 'stale' });
    f.modules[1].quizzes = 0;
    const d = plan();
    d.modules[1].lessons[0].wantAssignment = true;
    const c = comparePlan(d, f);
    expect(c.modules[0].lessons[0].missing).toEqual(['text', 'review', 'video']);
    expect(c.modules[0].lessons[1].missing).toEqual(['review again']);
    expect(c.modules[1].lessons[0].missing).toEqual(['assignment']);
    expect(c.modules[1].missing).toEqual(['quiz']);
    expect(c.modules[1].stage).toBe('building');
    expect(c.summary.complete).toBe(0);
  });

  it('wantVideo false and wantQuiz false remove those needs', () => {
    const f = facts();
    f.modules[0].lessons[0] = lf('L1', 'Indemnity', 1, { hasVideo: false });
    f.modules[0].quizzes = 0;
    const d = plan();
    d.modules[0].lessons[0].wantVideo = false;
    d.modules[0].wantQuiz = false;
    const c = comparePlan(d, f);
    expect(c.modules[0].lessons[0].missing).toEqual([]);
    expect(c.modules[0].missing).toEqual([]);
    expect(c.modules[0].complete).toBe(true);
  });

  it('a lesson that is only planned has no course lesson yet', () => {
    const d = plan();
    d.modules[1].lessons.push(lesson('les_4', 'New idea'));
    const c = comparePlan(d, facts());
    const added = c.modules[1].lessons[1];
    expect(added).toMatchObject({ stage: 'planned', lessonId: null, missing: ['lesson'], complete: false });
    expect(c.summary.planned).toBe(1);
    expect(c.modules[1].complete).toBe(false);
  });

  it('finds drift in titles, descriptions and order', () => {
    const f = facts();
    f.modules[0].title = 'Risk clauses';
    f.modules[0].description = 'Changed in the builder';
    f.modules[0].lessons = [lf('L2', 'Liability', 1), lf('L1', 'Indemnity', 2)];
    f.modules[1].sort = 0;                                    // the course now has Negotiation first
    const c = comparePlan(plan(), f);
    expect(c.modules[0].drift.map(x => x.field).sort()).toEqual(['description', 'order', 'title']);
    expect(c.modules[1].drift.map(x => x.field)).toEqual(['order']);
    expect(c.modules[0].lessons.every(l => l.drift.some(x => x.field === 'order'))).toBe(true);
    expect(c.summary.drift).toBeGreaterThan(4);
  });

  it('reports a lesson that was moved to another module', () => {
    const f = facts();
    const moved = f.modules[0].lessons.pop()!;
    f.modules[1].lessons.push(moved);
    const c = comparePlan(plan(), f);
    expect(c.modules[0].lessons[1].drift).toEqual([{ field: 'module', plan: 'Risk', course: 'Negotiation' }]);
  });

  it('lists what exists only in the course, and marks plan items whose course item was deleted', () => {
    const f = facts();
    f.modules[0].lessons.push(lf('LX', 'Added in the builder', 3));
    f.modules.push({ id: 'MX', title: 'Bonus', description: '', sort: 3, quizzes: 0, lessons: [lf('LY', 'Bonus lesson', 1)] });
    f.modules[1].lessons = [];                                // L3 was deleted
    const c = comparePlan(plan(), f);
    expect(c.extra.map(x => `${x.kind}:${x.id}`).sort()).toEqual(['lesson:LX', 'lesson:LY', 'module:MX']);
    expect(c.modules[1].lessons[0]).toMatchObject({ orphan: true, stage: 'planned', lessonId: null });
    expect(c.summary.orphans).toBe(1);
  });
});

describe('planToCourse', () => {
  let n = 0;
  const ids = () => `new${++n}`;

  it('does nothing when the course already matches', () => {
    const r = planToCourse(plan(), facts(), ids);
    expect(r.ops).toEqual([]);
    expect(r.doc).toEqual(plan());
  });

  it('creates missing modules and lessons, with starter text, and links them', () => {
    n = 0;
    const d = plan();
    d.modules.push({ ...newModule('Wrap up'), id: 'mod_c', description: 'Last words.', lessons: [lesson('les_9', 'Recap')] });
    d.modules[0].lessons.push(lesson('les_8', 'Termination'));
    const r = planToCourse(d, facts(), ids);
    expect(r.created).toEqual({ modules: 1, lessons: 2 });
    const kinds = r.ops.map(o => o.t);
    expect(kinds).toContain('module.insert');
    const lessonInsert = r.ops.find(o => o.t === 'lesson.insert' && o.title === 'Termination')!;
    expect(lessonInsert).toMatchObject({ moduleId: 'M1', sort: 3 });
    expect((lessonInsert as any).body).toContain('Teaches the idea.');
    const recap = r.ops.find(o => o.t === 'lesson.insert' && o.title === 'Recap')!;
    const newModuleOp = r.ops.find(o => o.t === 'module.insert')!;
    expect((recap as any).moduleId).toBe((newModuleOp as any).id);
    // the order matters: a module is written before the lessons that go in it
    expect(r.ops.indexOf(newModuleOp)).toBeLessThan(r.ops.indexOf(recap));
    expect(r.doc.modules[2].moduleId).toBe((newModuleOp as any).id);
    expect(r.doc.modules[2].lessons[0].lessonId).toBe((recap as any).id);
  });

  it('updates titles and order, moves a lesson back, never deletes and never touches text', () => {
    const f = facts();
    f.modules[0].title = 'Old title';
    f.modules[0].lessons = [lf('L2', 'Liability', 1), lf('L1', 'Indemnity old', 2)];
    f.modules[1].lessons.push(lf('LX', 'Course only', 2));
    const r = planToCourse(plan(), f, ids);
    expect(r.ops.every(o => o.t.endsWith('update'))).toBe(true);
    const upd = r.ops.filter(o => o.t === 'lesson.update').map(o => (o as any).id).sort();
    expect(upd).toEqual(['L1', 'L2']);
    expect(r.ops.some(o => (o as any).id === 'LX')).toBe(false);
    expect(JSON.stringify(r.ops)).not.toMatch(/delete/i);
  });

  it('creates a lesson again when the plan points at one that was deleted, and says so', () => {
    const f = facts();
    f.modules[1].lessons = [];
    const r = planToCourse(plan(), f, () => 'again');
    expect(r.created.lessons).toBe(1);
    expect(r.notes[0]).toMatch(/no longer exists/);
    expect(r.doc.modules[1].lessons[0].lessonId).toBe('again');
  });
});

describe('courseToPlan', () => {
  it('builds a whole plan from a course that had none', () => {
    const r = courseToPlan(emptyDoc(), facts());
    expect(r.added).toEqual({ modules: 2, lessons: 3 });
    expect(r.doc.modules.map(m => m.title)).toEqual(['Risk', 'Negotiation']);
    expect(r.doc.modules[0].lessons.map(l => l.lessonId)).toEqual(['L1', 'L2']);
    expect(r.doc.brief).toMatchObject({ topic: 'Contract redlining', goal: 'Negotiate the riskiest clauses', duration: '4 weeks' });
    // the plan it makes is in line with the course
    expect(comparePlan(r.doc, facts()).summary).toMatchObject({ drift: 0, extra: 0, complete: 3 });
    expect(cleanDoc(r.doc).doc.modules[0].moduleId).toBe('M1');
  });

  it('adds what only the course has, follows titles and order, unlinks what was deleted', () => {
    const f = facts();
    f.modules[0].title = 'Risk clauses';
    f.modules[0].lessons = [lf('L2', 'Liability', 1), lf('LX', 'New', 2)];      // L1 deleted, LX added, order changed
    const r = courseToPlan(plan(), f);
    expect(r.doc.modules[0].title).toBe('Risk clauses');
    expect(r.doc.modules[0].lessons.map(l => l.title)).toEqual(['Liability', 'New', 'Indemnity']);
    expect(r.doc.modules[0].lessons[2].lessonId).toBeUndefined();               // kept in the plan, unlinked
    expect(r.added.lessons).toBe(1);
    expect(r.notes.join(' ')).toMatch(/Indemnity.*no longer exists/);
    // the lesson text the planner wrote is kept
    expect(r.doc.modules[0].lessons[2].summary).toBe('Teaches the idea.');
  });

  it('moves a plan lesson under the module it is in now', () => {
    const f = facts();
    const moved = f.modules[0].lessons.pop()!;
    f.modules[1].lessons.unshift(moved);
    const r = courseToPlan(plan(), f);
    expect(r.doc.modules[0].lessons.map(l => l.lessonId)).toEqual(['L1']);
    expect(r.doc.modules[1].lessons.map(l => l.lessonId)).toEqual(['L2', 'L3']);
    expect(r.doc.modules[1].lessons[0].summary).toBe('Teaches the idea.');
  });
});

describe('the want flags survive cleaning', () => {
  it('keeps booleans and drops anything else', () => {
    const d = plan();
    d.modules[0].lessons[0].wantVideo = false; d.modules[0].lessons[1].wantAssignment = true; d.modules[0].wantQuiz = false;
    (d.modules[1].lessons[0] as any).wantVideo = 'no';
    const c = cleanDoc(d).doc;
    expect(c.modules[0].lessons[0].wantVideo).toBe(false);
    expect(c.modules[0].lessons[1].wantAssignment).toBe(true);
    expect(c.modules[0].wantQuiz).toBe(false);
    expect('wantVideo' in c.modules[1].lessons[0]).toBe(false);
  });
});

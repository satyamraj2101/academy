import { describe, it, expect } from 'vitest';
import { emptyDoc, newLesson, newModule, type DiscoveryDoc } from '../../functions/api/admin/academy/_discovery';
import { diffDocs, applyChanges, affectsOf, fingerprint, summarize } from '../../functions/api/admin/academy/_planChange';
import type { PlanFacts, LessonFact } from '../../functions/api/admin/academy/_plan';

const lesson = (id: string, title: string, over: Record<string, unknown> = {}) => ({ ...newLesson(title), id, summary: 'Teaches the idea.', ...over });
const lf = (id: string, title: string, sort: number, over: Partial<LessonFact> = {}): LessonFact => ({ id, title, sort, textChars: 600, review: 'reviewed', hasVideo: false, draft: null, assignments: 0, ...over });

function plan(): DiscoveryDoc {
  const d = emptyDoc();
  d.brief = { topic: 'Contract redlining', audience: 'In-house counsel new to CLM', level: 'Beginner', goal: 'Negotiate the riskiest clauses', duration: '4 weeks', tone: '' };
  d.modules = [
    { ...newModule('Risk'), id: 'mod_a', moduleId: 'M1', lessons: [lesson('les_1', 'Indemnity', { lessonId: 'L1' }), lesson('les_2', 'Liability', { lessonId: 'L2' }), lesson('les_4', 'Caps', { lessonId: 'L4' })] },
    { ...newModule('Negotiation'), id: 'mod_b', moduleId: 'M2', lessons: [lesson('les_3', 'Redlining', { lessonId: 'L3' })] },
  ];
  d.glossary = [{ term: 'MSA', definition: 'Master services agreement' }];
  return d;
}
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

describe('diffDocs', () => {
  it('finds nothing when nothing changed', () => { expect(diffDocs(plan(), plan())).toEqual([]); });

  it('reports a changed field with before and after', () => {
    const a = plan(), b = clone(a);
    b.modules[0].lessons[0].summary = 'A new summary.';
    const c = diffDocs(a, b);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ kind: 'changed', area: 'lesson', key: 'les_1', field: 'summary', before: 'Teaches the idea.', after: 'A new summary.' });
  });

  it('reports added, removed and moved lessons, and a changed brief and glossary', () => {
    const a = plan(), b = clone(a);
    b.brief.level = 'Advanced';
    b.modules[0].lessons.splice(1, 1);                                    // Liability removed
    b.modules[1].lessons.push(b.modules[0].lessons.splice(1, 1)[0]);     // Caps moved to Negotiation
    b.modules[0].lessons.push(lesson('les_9', 'Warranties'));            // added
    b.glossary[0].definition = 'Master agreement';
    const kinds = diffDocs(a, b).map(c => `${c.kind}:${c.area}:${c.key}`).sort();
    expect(kinds).toEqual(['added:lesson:les_9', 'changed:brief:level', 'changed:glossary:msa', 'moved:lesson:les_4', 'removed:lesson:les_2']);
  });

  it('counts one lesson moved up as one move, not a move of everything it passed', () => {
    const a = plan(), b = clone(a);
    b.modules[0].lessons = [a.modules[0].lessons[2], a.modules[0].lessons[0], a.modules[0].lessons[1]];
    const moved = diffDocs(a, b).filter(c => c.kind === 'moved');
    expect(moved.map(c => c.key)).toEqual(['les_4']);
  });
});

describe('applyChanges', () => {
  it('applying the whole diff to the old plan gives the new plan', () => {
    const a = plan(), b = clone(a);
    b.brief.goal = 'A different goal for the course overall.';
    b.modules[0].lessons.splice(1, 1);
    b.modules[1].lessons.push(b.modules[0].lessons.splice(1, 1)[0]);
    b.modules.push({ ...newModule('Wrap up'), id: 'mod_c', lessons: [lesson('les_10', 'Next steps')] });
    b.modules[0].title = 'Risk and liability';
    b.notes.push({ id: 'note_1', title: 'Client case', text: 'The client case changed.' });
    const r = applyChanges(a, diffDocs(a, b));
    expect(r.conflicts).toEqual([]);
    expect(r.doc).toEqual(b);
  });

  it('applies on top of edits made in the meantime, and reports an item whose value moved on', () => {
    const a = plan(), b = clone(a);
    b.modules[0].lessons[0].summary = 'Proposed summary.';
    b.modules[0].lessons[1].title = 'Proposed title';
    const changes = diffDocs(a, b);
    const now = clone(a);
    now.modules[0].lessons[0].summary = 'Edited by a person since.';       // conflicts
    now.brief.tone = 'Warm';                                                // unrelated, must survive
    const r = applyChanges(now, changes);
    expect(r.conflicts.map(c => c.id)).toEqual([changes.find(c => c.field === 'summary')!.id]);
    expect(r.doc.modules[0].lessons[0].summary).toBe('Edited by a person since.');
    expect(r.doc.modules[0].lessons[1].title).toBe('Proposed title');
    expect(r.doc.brief.tone).toBe('Warm');
  });

  it('applies only the items it is given', () => {
    const a = plan(), b = clone(a);
    b.brief.level = 'Advanced'; b.brief.tone = 'Warm';
    const changes = diffDocs(a, b);
    const r = applyChanges(a, changes.filter(c => c.field === 'tone'));
    expect(r.doc.brief.tone).toBe('Warm'); expect(r.doc.brief.level).toBe('Beginner');
  });

  it('is repeatable: an item already in the plan counts as applied', () => {
    const a = plan(), b = clone(a);
    b.modules[0].lessons.push(lesson('les_9', 'Warranties'));
    const ch = diffDocs(a, b);
    const once = applyChanges(a, ch).doc;
    const twice = applyChanges(once, ch);
    expect(twice.conflicts).toEqual([]); expect(twice.doc).toEqual(once);
  });
});

describe('affectsOf', () => {
  const facts = (): PlanFacts => ({
    course: { id: 'C', title: 't', description: '', level: '', duration: '' },
    modules: [
      { id: 'M1', title: 'Risk', description: '', sort: 1, quizzes: 2, lessons: [lf('L1', 'Indemnity', 1, { hasVideo: true, draft: 'published' }), lf('L2', 'Liability', 2, { textChars: 0 }), lf('L4', 'Caps', 3, { draft: 'review' })] },
      { id: 'M2', title: 'Negotiation', description: '', sort: 2, quizzes: 0, lessons: [lf('L3', 'Redlining', 1)] },
    ],
  });

  it('lists the text, scripts and videos a rewritten lesson would outdate', () => {
    const a = plan(), b = clone(a);
    b.modules[0].lessons[0].objectives = ['Explain indemnity'];
    const r = affectsOf(diffDocs(a, b), a, facts());
    expect(r.lessons).toHaveLength(1);
    expect(r.lessons[0]).toMatchObject({ lessonId: 'L1', text: true, script: true, video: true });
    expect(r.totals).toMatchObject({ text: 1, scripts: 1, videos: 1, quizzes: 0 });
  });

  it('a removed module affects its lessons and its quizzes; a lesson with nothing built is skipped', () => {
    const a = plan(), b = clone(a);
    b.modules.shift();
    const r = affectsOf(diffDocs(a, b), a, facts());
    expect(r.lessons.map(l => l.lessonId).sort()).toEqual(['L1', 'L4']);   // L2 has no text, script or video
    expect(r.totals.quizzes).toBe(2);
  });

  it('order changes and wishes outdate nothing; no course means no effects', () => {
    const a = plan(), b = clone(a);
    b.modules[0].lessons.reverse(); b.modules[0].lessons[0].wantVideo = false;
    expect(affectsOf(diffDocs(a, b), a, facts()).lessons).toEqual([]);
    b.modules[0].lessons[0].summary = 'x';
    expect(affectsOf(diffDocs(a, b), a, null).lessons).toEqual([]);
  });
});

describe('fingerprint and summarize', () => {
  it('is the same for the same proposal and differs when the wording differs', () => {
    const a = plan(), b = clone(a), c = clone(a);
    b.brief.goal = 'Goal one for this course'; c.brief.goal = 'Goal two for this course';
    expect(fingerprint(diffDocs(a, b))).toBe(fingerprint(diffDocs(a, clone(b))));
    expect(fingerprint(diffDocs(a, b))).not.toBe(fingerprint(diffDocs(a, c)));
  });
  it('summarizes in one line', () => {
    const a = plan(), b = clone(a);
    b.brief.level = 'Expert'; b.modules[0].lessons.pop();
    expect(summarize(diffDocs(a, b))).toBe('1 changed, 1 removed');
    expect(summarize([])).toBe('No changes');
  });
});

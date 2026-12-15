import { describe, it, expect } from 'vitest';
import { emptyDoc, newLesson, newModule, type DiscoveryDoc } from '../../functions/api/admin/academy/_discovery';
import { buildBoard, filterRows, nextStep, textState, videoState } from '../../functions/api/admin/academy/_board';
import type { PlanFacts, LessonFact } from '../../functions/api/admin/academy/_plan';

const lf = (id: string, over: Partial<LessonFact> = {}): LessonFact => ({ id, title: id, sort: 1, textChars: 0, review: 'none', hasVideo: false, draft: null, assignments: 0, ...over });
const lesson = (id: string, lessonId: string | undefined, over: Record<string, unknown> = {}) => ({ ...newLesson(id), id, ...(lessonId ? { lessonId } : {}), summary: `About ${id}`, ...over });

function doc(): DiscoveryDoc {
  const d = emptyDoc();
  d.modules = [
    { ...newModule('Risk'), id: 'm1', moduleId: 'M1', lessons: [lesson('a', 'A'), lesson('b', 'B'), lesson('c', 'C'), lesson('d', 'D'), lesson('e', undefined)] },
    { ...newModule('Negotiation'), id: 'm2', moduleId: 'M2', lessons: [lesson('f', 'F', { wantVideo: false })] },
  ];
  return d;
}
function facts(): PlanFacts {
  return {
    course: { id: 'C', title: 't', description: '', level: '', duration: '' },
    modules: [
      { id: 'M1', title: 'Risk', description: '', sort: 1, quizzes: 0, lessons: [
        lf('A', { textChars: 900, review: 'reviewed', hasVideo: true }),        // done
        lf('B', { textChars: 900, review: 'reviewed', draft: 'review' }),        // script in review: waits on a person
        lf('C', { textChars: 50, draft: 'rendering' }),                          // engine rendering
        lf('D', { draft: 'failed' }),                                            // failed
      ] },
      { id: 'M2', title: 'Negotiation', description: '', sort: 2, quizzes: 0, lessons: [lf('F', { textChars: 900, review: 'stale' })] },
    ],
  };
}

describe('states', () => {
  it('text', () => {
    expect(textState(undefined)).toBe('none'); expect(textState(lf('x', { textChars: 40 }))).toBe('short');
    expect(textState(lf('x', { textChars: 400 }))).toBe('written'); expect(textState(lf('x', { textChars: 400, review: 'reviewed' }))).toBe('reviewed'); expect(textState(lf('x', { textChars: 400, review: 'stale' }))).toBe('stale');
  });
  it('video: a live video wins over a newer draft, a published draft counts as live, a superseded draft counts as none', () => {
    expect(videoState(lf('x', { hasVideo: true, draft: 'review' }))).toBe('live');
    expect(videoState(lf('x', { draft: 'published' }))).toBe('live');
    expect(videoState(lf('x', { draft: 'superseded' }))).toBe('none');
    expect(videoState(lf('x', { draft: 'approved' }))).toBe('approved');
  });
});

describe('nextStep', () => {
  it('goes video first, then text, and says who it waits on', () => {
    expect(nextStep(false, true, 'none', 'none', false)).toMatchObject({ owner: 'person' });
    expect(nextStep(true, true, 'none', 'none', false).label).toBe('Write the script');
    expect(nextStep(true, true, 'reviewed', 'rendering', false)).toMatchObject({ label: 'The video is rendering', owner: 'engine' });
    expect(nextStep(true, true, 'none', 'live', false).label).toBe('Draft the lesson text from the script');
    expect(nextStep(true, true, 'none', 'review', false).label).toBe('Review the script');
    expect(nextStep(true, false, 'none', 'none', false).label).toBe('Write the lesson text');
    expect(nextStep(true, false, 'written', 'none', false).label).toBe('Review the lesson text');
    expect(nextStep(true, true, 'reviewed', 'live', false)).toMatchObject({ label: 'Done', owner: 'none' });
    expect(nextStep(true, true, 'reviewed', 'live', true).label).toBe('Check what is out of date');
  });
});

describe('buildBoard', () => {
  const b = buildBoard(doc(), facts(), [{ lessonId: 'A', kind: 'video', reason: 'The course builder: summary changed' }], { A: 'Intro text' });
  const row = (id: string) => b.rows.find(r => r.itemId === id)!;

  it('one row per planned lesson, in plan order, with module and number', () => {
    expect(b.rows.map(r => `${r.moduleNo}.${r.no}`)).toEqual(['1.1', '1.2', '1.3', '1.4', '1.5', '2.1']);
  });
  it('shows text and video on their own paths (ST-F)', () => {
    expect(row('b')).toMatchObject({ text: { state: 'reviewed' }, video: { state: 'review' }, next: { label: 'Review the script', owner: 'person' } });
    expect(row('c')).toMatchObject({ text: { state: 'short' }, video: { state: 'rendering' }, next: { owner: 'engine' } });
    expect(row('d').video.state).toBe('failed');
    expect(row('f')).toMatchObject({ wantVideo: false, text: { state: 'stale' } });
  });
  it('a lesson not in the course yet says so', () => { expect(row('e')).toMatchObject({ lessonId: null, next: { label: expect.stringContaining('Create the lesson') } }); });
  it('an out-of-date mark keeps a finished lesson from reading as done', () => {
    expect(row('a').outOfDate).toMatchObject({ video: true, text: false });
    expect(row('a').done).toBe(false); expect(row('a').text.snippet).toBe('Intro text');
  });
  it('counts each output on its own (ST-J)', () => {
    expect(b.counts).toMatchObject({ lessons: 6, textReviewed: 2, videosLive: 1, videosWanted: 5, failed: 1, outOfDate: 1, notCreated: 1 });
    expect(b.counts.scriptsApproved).toBe(2);               // rendering and live
  });
  it('a plan with no course still lists the lessons', () => {
    const n = buildBoard(doc(), null, []);
    expect(n.rows).toHaveLength(6); expect(n.counts.notCreated).toBe(6);
  });
});

describe('filterRows: a view is a filter, not a copy (V5)', () => {
  const b = buildBoard(doc(), facts(), []);
  it('videos hides lessons with no video planned', () => { expect(filterRows(b.rows, { view: 'videos', filter: 'all' }).map(r => r.itemId)).not.toContain('f'); expect(filterRows(b.rows, { view: 'text', filter: 'all' })).toHaveLength(6); });
  it('waiting on a person, engine, failed, module and search', () => {
    expect(filterRows(b.rows, { view: 'everything', filter: 'engine' }).map(r => r.itemId)).toEqual(['c']);
    expect(filterRows(b.rows, { view: 'everything', filter: 'failed' }).map(r => r.itemId)).toEqual(['d']);
    expect(filterRows(b.rows, { view: 'everything', filter: 'all', module: 'm2' }).map(r => r.itemId)).toEqual(['f']);
    expect(filterRows(b.rows, { view: 'everything', filter: 'all', q: 'NEGOT' }).map(r => r.itemId)).toEqual(['f']);
    expect(filterRows(b.rows, { view: 'everything', filter: 'mine' }).length).toBeGreaterThan(0);
  });
});

describe('learner reports are rework items (M7)', () => {
  it('a lesson with unhandled reports says so first, counts as rework, and shows under Failed', () => {
    const b = buildBoard(doc(), facts(), [], {}, {}, { A: 2 });
    const a = b.rows.find(r => r.itemId === 'a')!;
    expect(a.feedback).toBe(2); expect(a.next.label).toMatch(/2 learner reports/); expect(a.done).toBe(true);   // the lesson itself is complete: the reports are a separate item
    expect(b.counts.rework).toBe(1);
    expect(filterRows(b.rows, { view: 'everything', filter: 'failed' }).map(r => r.itemId)).toContain('a');
    expect(nextStep(true, true, 'reviewed', 'live', false, 1).label).toMatch(/1 learner report to look at/);
  });
});

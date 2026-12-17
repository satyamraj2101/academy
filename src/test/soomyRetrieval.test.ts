// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { passagesOf, retrieve, sourcesOf, repeatsScript, tokens, type LessonSource } from '../../functions/api/academy/ai/_tutorRetrieval';
import { gradedAttemptActive, levelFor, normalise } from '../../functions/api/academy/ai/_tutor';

const lessons: LessonSource[] = [
  { lessonId: 'A', lessonTitle: 'Renewals', sections: [{ type: 'quiz', content: '{}' }, { type: 'markdown', content: '# Overview\nWhy contracts end.\n## Renewal notice\nA renewal notice must go out before the deadline.\n## Fees\nLate fees apply after thirty days.' }], scriptScenes: [{ title: 'Timing', narration: 'Send the notice ninety days before the end so nobody is surprised by an extension.' }] },
  { lessonId: 'B', lessonTitle: 'Termination', sections: [{ type: 'markdown', content: 'Termination for cause needs a material breach and a cure period.' }] },
];
describe('retrieval', () => {
  it('cuts text at headings, skips non-text sections, and keeps script scenes apart', () => {
    const p = passagesOf(lessons[0]);
    expect(p.filter(x => x.kind === 'text').map(x => x.heading)).toEqual(['Renewal notice', 'Fees'])      // "Overview" has one short line and is dropped;
    expect(p.find(x => x.kind === 'script')).toMatchObject({ heading: 'Timing', sectionIndex: -1 });
    expect(p.every(x => x.sectionIndex !== 0)).toBe(true);        // the quiz section is section 0 and gives nothing
  });
  it('finds the section for a question, current lesson first, and names it', () => {
    const r = retrieve(lessons, 'A', 'When does the renewal notice have to go out?');
    expect(r.covered).toBe(true);
    expect(sourcesOf(r.hits)[0]).toMatchObject({ lessonId: 'A', heading: 'Renewal notice', sectionIndex: 1 });
  });
  it('goes to the rest of the course when the lesson has nothing', () => {
    const r = retrieve(lessons, 'A', 'what is a material breach and the cure period');
    expect(r.fromLesson).toBe(0); expect(sourcesOf(r.hits)[0].lessonId).toBe('B');
  });
  it('is not covered for off-topic or empty questions', () => {
    expect(retrieve(lessons, 'A', 'best pizza topping in naples').covered).toBe(false);
    expect(retrieve(lessons, 'A', 'what is the?').covered).toBe(false);
    expect(retrieve(lessons, 'A', 'how do I file a trademark renewal notice for my pizza business abroad').covered).toBe(false);   // one shared word is not coverage
  });
  it('stems and ignores filler words', () => { expect(tokens('What are the Renewals?')).toEqual(tokens('renewal')); });
  it('spots a recital of the script and nothing shorter', () => {
    const hits = retrieve(lessons, 'A', 'notice ninety days before the end').hits;
    expect(repeatsScript('Send the notice ninety days before the end so nobody is surprised by an extension.', hits)).toBe(true);
    expect(repeatsScript('Send it about three months ahead of time.', hits)).toBe(false);
  });
});
describe('rules that need no database', () => {
  const dbOf = (rows: any[]) => ({ prepare: () => ({ bind: () => ({ all: async () => ({ results: rows }) }) }) }) as any;
  it('a graded attempt counts while open and inside its time, three hours when untimed', async () => {
    const now = Date.now(), iso = (t: number) => new Date(t).toISOString();
    expect(await gradedAttemptActive(dbOf([{ started_at: iso(now - 1000), expires_at: iso(now + 5000) }]), 'u', 'c', now)).toBe(true);
    expect(await gradedAttemptActive(dbOf([{ started_at: iso(now - 1000), expires_at: iso(now - 5) }]), 'u', 'c', now)).toBe(false);
    expect(await gradedAttemptActive(dbOf([{ started_at: iso(now - 3_600_000), expires_at: null }]), 'u', 'c', now)).toBe(true);
    expect(await gradedAttemptActive(dbOf([{ started_at: iso(now - 4 * 3_600_000), expires_at: null }]), 'u', 'c', now)).toBe(false);
    expect(await gradedAttemptActive(dbOf([]), 'u', 'c', now)).toBe(false);
  });
  it('asks again, however it is spelled, move up to the answer', async () => {
    expect(normalise('What is  THIS?!')).toBe('what is this');
    expect(await levelFor(dbOf([{ content: 'What is this?' }]), 'u', 'l', 'what is this')).toBe('answer');
    expect(await levelFor(dbOf([]), 'u', 'l', 'what is this')).toBe('hint');
    expect(await levelFor(dbOf([]), 'u', 'l', 'I give up')).toBe('answer');
  });
});

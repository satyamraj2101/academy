import { describe, it, expect } from 'vitest';
import { explain, jobState, failureItems, repeatedRenders, summarize, eventText, MAX_ATTEMPTS, type JobRow } from '../../functions/api/admin/academy/_failures';

const NOW = new Date('2026-12-15T12:00:00Z');
const job = (over: Partial<JobRow> = {}): JobRow => ({ id: 'j1', type: 'lesson_script_write', status: 'failed', error: null, attempts: 1, run_after: null, locked_until: null, created_at: '2026-12-15T10:00:00Z', finished_at: '2026-12-15T10:05:00Z', payload: { lessonId: 'L1', courseId: 'C1' }, ...over });

describe('explain (F3)', () => {
  it('says what happened, why, the one next step, and whether trying again is safe', () => {
    expect(explain('AI capacity used up; next slot 2026-12-16')).toMatchObject({ title: 'Waiting for free AI capacity', retry: 'wait' });
    expect(explain('"Intro" has too little text (40 characters) to make a video from. Write the lesson first.')).toMatchObject({ retry: 'after_fix', next: expect.stringMatching(/Complete the lesson in the plan/) });
    expect(explain('Runner lost the job 3 times')).toMatchObject({ title: 'The worker kept losing this job', retry: 'operator' });
    expect(explain('The AI could not produce a valid script after 3 tries.')).toMatchObject({ retry: 'after_fix' });
    expect(explain('Modal budget: over the monthly budget')).toMatchObject({ title: 'Monthly render budget reached' });
  });
  it('an unknown error still gets a plain title and a next step, never a raw stack', () => {
    const e = explain('TypeError: x is not a function', 'lesson_video_render');
    expect(e.title).toBe('Something went wrong making the video'); expect(e.next).toMatch(/Try again/); expect(e.retry).toBe('safe');
    expect(explain(null).why).toBe('No reason was recorded.');
  });
});

describe('jobState (F1, F4)', () => {
  it('a queued job with a start time in the future is waiting for quota, not failed (F1)', () => {
    expect(jobState(job({ status: 'queued', run_after: '2026-12-16T00:00:00Z' }), NOW)).toBe('waiting');
    expect(jobState(job({ status: 'queued' }), NOW)).toBe('queued');
  });
  it('a running job whose lease ran out is stuck, and parked once it lost the worker too often', () => {
    expect(jobState(job({ status: 'running', locked_until: '2026-12-15T11:00:00Z', attempts: 1 }), NOW)).toBe('stuck');
    expect(jobState(job({ status: 'running', locked_until: '2026-12-15T11:00:00Z', attempts: MAX_ATTEMPTS }), NOW)).toBe('parked');
    expect(jobState(job({ status: 'running', locked_until: '2026-12-15T13:00:00Z' }), NOW)).toBe('running');
  });
  it('a failed job that used all its attempts, or lost its worker, is parked', () => {
    expect(jobState(job({ attempts: 3 }), NOW)).toBe('parked');
    expect(jobState(job({ error: 'Runner lost the job 3 times' }), NOW)).toBe('parked');
    expect(jobState(job(), NOW)).toBe('failed');
  });
});

describe('failureItems (F3, F4)', () => {
  it('lists failed, parked, stuck and waiting jobs with a plain next step; done and running are left out', () => {
    const items = failureItems([
      job({ id: 'a', error: 'Runner lost the job 3 times', attempts: 3 }),
      job({ id: 'b', status: 'queued', run_after: '2026-12-16T00:00:00Z', payload: { lessonId: 'L2', courseId: 'C1' } }),
      job({ id: 'c', status: 'done' }), job({ id: 'd', status: 'running', locked_until: '2026-12-15T13:00:00Z' }),
      job({ id: 'e', error: 'timeout', finished_at: '2026-12-15T11:30:00Z' }),
    ], NOW);
    expect(items.map(i => `${i.jobId}:${i.state}`)).toEqual(['e:failed', 'a:parked', 'b:waiting']);
    expect(items.find(i => i.jobId === 'b')).toMatchObject({ resumesAt: '2026-12-16T00:00:00Z', retry: 'wait', lessonId: 'L2' });
  });
});

describe('C4, F7 and the feed (F9)', () => {
  it('flags a lesson rendered more than three times', () => { expect(repeatedRenders([{ lessonId: 'L1', title: 'A', n: 4 }, { lessonId: 'L2', title: 'B', n: 3 }]).map(r => r.lessonId)).toEqual(['L1']); });
  it('summarizes the last day: what moved, what failed, what waits', () => {
    const s = summarize([job({ id: '1', status: 'done' }), job({ id: '2', type: 'lesson_video_render', status: 'done' }), job({ id: '3', attempts: 3 }), job({ id: '4', status: 'queued', run_after: '2026-12-16T00:00:00Z' }), job({ id: '5', status: 'done', finished_at: '2026-12-10T00:00:00Z' })], NOW, false);
    expect(s).toMatchObject({ moved: { scriptsWritten: 1, videosMade: 1, scriptsReviewed: 0 }, parked: 1, waiting: 1, stuck: 0, paused: false });
  });
  it('writes the line a person reads for a finished or failed job', () => {
    expect(eventText('lesson_script_write', 'done', 'Indemnity')).toEqual({ text: 'The script for "Indemnity" finished.', level: 'info' });
    expect(eventText('lesson_video_render', 'failed', 'Indemnity', 'timeout')).toMatchObject({ level: 'error', text: expect.stringMatching(/did not finish: it took too long\. Try again/) });
  });
});

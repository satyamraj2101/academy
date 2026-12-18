// @vitest-environment node
// Failures and the pause switch on a real database: what stopped is shown in plain words per lesson, waiting for free quota is a wait, the pause switch makes the
// queue hand out nothing (and one course can be paused alone), finished jobs reach the feed, and only a person switches the engine back on.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshDb } from './helpers/sqliteDb';

const ctx = vi.hoisted(() => ({ admin: null as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { onRequestGet as failuresGet, onRequestPost as failuresPost } from '../../functions/api/admin/academy/failures';
import { onRequestPost as claim } from '../../functions/api/admin/academy/ai-jobs/claim';
import { onRequestPatch as patchJob } from '../../functions/api/admin/academy/ai-jobs/[id]';

const PERSON = { role: 'admin', email: 'aditya@x.com', permissions: ['academy'] }, RUNNER = { role: 'service', email: 'runner', permissions: [] };
let h: ReturnType<typeof freshDb>;
const call = async (fn: any, who: any, o: { url?: string; method?: string; body?: unknown; headers?: Record<string, string>; params?: any } = {}) => {
  ctx.admin = who; ctx.db = h.db;
  const r = await fn({ request: new Request(o.url || 'https://x.test/api', { method: o.method || 'POST', headers: o.headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) }), env: {}, params: o.params || {}, waitUntil: () => {} });
  return { status: r.status, body: await r.json() as any };
};
const job = (id: string, type: string, status: string, lesson: string, extra: Record<string, unknown> = {}) => {
  const v = { error: null, attempts: 1, run_after: null, locked_until: null, finished_at: null, created_at: new Date().toISOString(), course: 'C1', ...extra } as any;
  h.sqlite.prepare('INSERT INTO academy_ai_jobs (id, type, status, payload, error, attempts, created_at, run_after, locked_until, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, type, status, JSON.stringify({ courseId: v.course, lessonId: lesson }), v.error, v.attempts, v.created_at, v.run_after, v.locked_until, v.finished_at);
};
beforeEach(() => {
  h = freshDb();
  h.sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, category, created_at, updated_at) VALUES ('C1', 'Course', 'd', 'Beginner', '1w', 'CLM', 'n', 'n'), ('C2', 'Other', 'd', 'Beginner', '1w', 'CLM', 'n', 'n');
    INSERT INTO academy_modules (id, course_id, title, sort_order) VALUES ('M1', 'C1', 'Risk', 1);
    INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order) VALUES ('L1', 'M1', 'Indemnity', 'blocks', 1), ('L2', 'M1', 'Liability', 'blocks', 2);`);
});

describe('failures view (F1, F3, F4, C4)', () => {
  it('shows each lesson\'s problem in plain words with one next step; waiting for quota is a wait, parked jobs are shown', async () => {
    job('a', 'lesson_script_write', 'failed', 'L1', { error: 'The AI could not produce a valid script after 3 tries.', finished_at: new Date().toISOString() });
    job('b', 'lesson_script_write', 'queued', 'L2', { run_after: new Date(Date.now() + 6 * 3600_000).toISOString() });
    job('c', 'lesson_video_render', 'failed', 'L1', { error: 'Runner lost the job 3 times', attempts: 3, finished_at: new Date().toISOString() });
    job('d', 'lesson_script_write', 'queued', 'L1', { course: 'C2' });                       // another course: left out of this view
    const r = (await call(failuresGet, PERSON, { method: 'GET', url: 'https://x.test/api?courseId=C1' })).body;
    expect(r.items.map((i: any) => `${i.jobId}:${i.state}`).sort()).toEqual(['a:failed', 'b:waiting', 'c:parked']);
    const a = r.items.find((i: any) => i.jobId === 'a'); expect(a).toMatchObject({ lessonTitle: 'Indemnity', title: 'The AI could not write a clean script', retry: 'after_fix' });
    expect(r.items.find((i: any) => i.jobId === 'b')).toMatchObject({ title: 'Waiting for free AI capacity', lessonTitle: 'Liability', resumesAt: expect.any(String) });
    expect(r.summary).toMatchObject({ parked: 1, waiting: 1, paused: false });
  });
  it('a failed draft with no newer draft is a failure however long ago it was', async () => {
    h.sqlite.prepare("INSERT INTO academy_video_drafts (id, course_id, lesson_id, version, status, error, created_at, updated_at) VALUES ('dx', 'C1', 'L2', 1, 'failed', 'timeout while rendering', '2026-11-01', '2026-11-01')").run();
    const r = (await call(failuresGet, PERSON, { method: 'GET', url: 'https://x.test/api?courseId=C1' })).body;
    expect(r.items).toMatchObject([{ jobId: 'dx', state: 'failed', lessonTitle: 'Liability', title: 'It took too long' }]);
    h.sqlite.prepare("INSERT INTO academy_video_drafts (id, course_id, lesson_id, version, status, created_at, updated_at) VALUES ('dy', 'C1', 'L2', 2, 'review', 'n', 'n')").run();
    expect((await call(failuresGet, PERSON, { method: 'GET', url: 'https://x.test/api?courseId=C1' })).body.items).toEqual([]);
  });
  it('flags a lesson that was rendered more than three times', async () => {
    for (let i = 0; i < 4; i++) job(`r${i}`, 'lesson_video_render', 'done', 'L1', { finished_at: new Date().toISOString() });
    expect((await call(failuresGet, PERSON, { method: 'GET', url: 'https://x.test/api?courseId=C1' })).body.repeats).toMatchObject([{ lessonId: 'L1', n: 4, title: 'Indemnity' }]);
  });
  it('a live video whose script was not kept is listed, because it could not be rebuilt (F8)', async () => {
    h.sqlite.prepare("INSERT INTO academy_lesson_sections (id, lesson_id, section_type, sort_order, content, is_mandatory, created_at) VALUES ('s1', 'L1', 'interactive_video', 1, ?, 0, 'n')").run(JSON.stringify({ videoId: 'v1', src: '/api/assets/x.mp4' }));
    expect((await call(failuresGet, PERSON, { method: 'GET', url: 'https://x.test/api?courseId=C1' })).body.unrebuildable).toEqual([{ lessonId: 'L1', title: 'Indemnity' }]);
    h.sqlite.prepare("INSERT INTO academy_video_drafts (id, course_id, lesson_id, version, status, script, video_id, created_at, updated_at) VALUES ('d1', 'C1', 'L1', 1, 'published', '{}', 'v1', 'n', 'n')").run();
    expect((await call(failuresGet, PERSON, { method: 'GET', url: 'https://x.test/api?courseId=C1' })).body.unrebuildable).toEqual([]);
  });
});

describe('pause switch (X7, E12)', () => {
  it('pausing everything makes the queue hand out nothing; the job stays queued and starts again when switched back', async () => {
    job('q', 'lesson_script_write', 'queued', 'L1');
    expect((await call(claim, RUNNER, { body: {} })).body.job.id).toBe('q');                // not paused: claimed
    h.sqlite.prepare("UPDATE academy_ai_jobs SET status = 'queued', locked_until = NULL").run();
    await call(failuresPost, PERSON, { body: { action: 'pause', scope: 'all', reason: 'Something looked wrong overnight' } });
    expect((await call(claim, RUNNER, { body: {} })).body).toEqual({ job: null, paused: true });
    expect((h.sqlite.prepare("SELECT status FROM academy_ai_jobs WHERE id = 'q'").get() as any).status).toBe('queued');
    const st = (await call(failuresGet, PERSON, { method: 'GET' })).body; expect(st.paused.all).toBe(true); expect(st.summary.paused).toBe(true);
    await call(failuresPost, PERSON, { body: { action: 'resume', scope: 'all' } });
    expect((await call(claim, RUNNER, { body: {} })).body.job.id).toBe('q');
  });
  it('pausing one course leaves the others running (E12)', async () => {
    job('c1', 'lesson_script_write', 'queued', 'L1'); job('c2', 'lesson_script_write', 'queued', 'L9', { course: 'C2', created_at: new Date(Date.now() + 1000).toISOString() });
    await call(failuresPost, PERSON, { body: { action: 'pause', scope: 'course', courseId: 'C1' } });
    expect((await call(claim, RUNNER, { body: {} })).body.job.id).toBe('c2');
    expect((await call(claim, RUNNER, { body: {} })).body.job).toBeNull();                   // C1's job waits
    expect((await call(failuresGet, PERSON, { method: 'GET', url: 'https://x.test/api?courseId=C1' })).body).toMatchObject({ isPaused: true, paused: { courses: ['C1'] } });
  });
  it('anyone may pause, but only a person switches the engine back on (N2); a bad request is refused', async () => {
    expect((await call(failuresPost, RUNNER, { body: { action: 'pause', scope: 'all' } })).status).toBe(200);
    expect((await call(failuresPost, RUNNER, { body: { action: 'resume', scope: 'all' } })).status).toBe(403);
    expect((await call(failuresPost, PERSON, { body: { action: 'resume', scope: 'all' }, headers: { 'X-Acting-As': 'a@x.com' } })).status).toBe(403);
    expect((await call(failuresPost, PERSON, { body: { action: 'pause', scope: 'course' } })).status).toBe(400);
  });
});

describe('the feed (F9, S9)', () => {
  it('a finished or failed job reaches the feed in plain words, and "seen" clears what the admin has read', async () => {
    job('f1', 'lesson_script_write', 'running', 'L1', { locked_until: new Date(Date.now() + 60_000).toISOString() });
    job('f2', 'lesson_video_render', 'running', 'L2', { locked_until: new Date(Date.now() + 60_000).toISOString() });
    await call(patchJob, RUNNER, { method: 'PATCH', params: { id: 'f1' }, body: { status: 'done' } });
    await call(patchJob, RUNNER, { method: 'PATCH', params: { id: 'f2' }, body: { status: 'failed', error: 'timeout' } });
    let r = (await call(failuresGet, PERSON, { method: 'GET', url: 'https://x.test/api?courseId=C1' })).body;
    expect(r.feed.map((e: any) => e.text).sort()).toEqual(['The script for "Indemnity" finished.', expect.stringMatching(/The video for "Liability" did not finish: it took too long/)]);
    expect(r).toMatchObject({ unseen: 2, unseenErrors: 1 });
    await call(failuresPost, PERSON, { body: { action: 'seen' } });
    r = (await call(failuresGet, PERSON, { method: 'GET', url: 'https://x.test/api?courseId=C1' })).body;
    expect(r.unseen).toBe(0);
  });
});

// The admin queue manager on a real SQLite: the filters and paging, the counts and the indexes they use, every action, the skipped counts, two admins acting on the
// same jobs, the new-version warning, the render confirmation, a service key refused, the audit log, and delete only of old finished or failed rows.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const state = vi.hoisted(() => ({ db: null as any, admin: null as any, audit: [] as any[] }));
vi.mock('../../functions/api/admin/middleware', () => ({
  verifyAdminRequest: async () => ({ context: { admin: state.admin, db: state.db } }),
  hasPermission: () => true, corsOptionsResponse: () => new Response(),
  logAdminAction: async (_db: unknown, email: string, action: string, targetType: string, targetId: string, details: unknown) => { state.audit.push({ email, action, targetType, targetId, details }); },
  corsResponse: (b: unknown, status = 200) => new Response(JSON.stringify(b), { status }),
  errorResponse: (error: string, status: number) => new Response(JSON.stringify({ error }), { status }),
}));
import { onRequestGet, onRequestPost } from '../../functions/api/admin/academy/job-queue';
import { onRequestPost as claim } from '../../functions/api/admin/academy/ai-jobs/claim';
import { whyWaiting, cleanFilter, listJobs, jobCounts, runAction, type Actor } from '../../functions/api/admin/academy/_jobQueue';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
function d1() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(`CREATE TABLE academy_ai_jobs (id TEXT PRIMARY KEY, type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued', payload TEXT NOT NULL DEFAULT '{}', progress TEXT NOT NULL DEFAULT '{}', result TEXT, error TEXT,
      attempts INTEGER NOT NULL DEFAULT 0, created_by TEXT, created_at TEXT NOT NULL, started_at TEXT, finished_at TEXT, locked_until TEXT, run_after TEXT);
    CREATE INDEX idx_ai_jobs_status ON academy_ai_jobs(status, created_at);
    CREATE TABLE academy_courses (id TEXT PRIMARY KEY, title TEXT); CREATE TABLE academy_lessons (id TEXT PRIMARY KEY, title TEXT);
    CREATE TABLE academy_video_drafts (id TEXT PRIMARY KEY, course_id TEXT, lesson_id TEXT, version INTEGER, status TEXT, error TEXT, script TEXT, job_id TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE academy_engine_switches (key TEXT PRIMARY KEY, value TEXT, reason TEXT, set_by TEXT, set_at TEXT);`);
  sql.exec(readFileSync('migrations/0071_job_queue_manager.sql', 'utf8'));   // the real migration: priority column, indexes, proposals
  const bound = (q: string, a: unknown[]) => ({
    q, a,
    run: async () => { const r = sql.prepare(q).run(...a); return { meta: { changes: Number(r.changes) } }; },
    first: async () => sql.prepare(q).get(...a) ?? null,
    all: async () => ({ results: sql.prepare(q).all(...a) }),
  });
  const stmt = (q: string) => ({ ...bound(q, []), bind: (...a: unknown[]) => bound(q, a) });
  const db = { prepare: stmt, batch: async (list: any[]) => { sql.exec('BEGIN'); try { const out = list.map(s => ({ results: sql.prepare(s.q).all(...s.a) })); sql.exec('COMMIT'); return out; } catch (e) { sql.exec('ROLLBACK'); throw e; } } };
  return { sql, db };
}

const NOW = new Date('2026-12-17T12:00:00.000Z');
const ago = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();
const person: Actor = { email: 'sam@x.y', role: 'superadmin', permissions: [], connector: false };
const staff: Actor = { email: 'ann@x.y', role: 'admin', permissions: ['academy'], connector: false };
const env = { now: NOW, allowPaid: false, budgetEnv: {} };

let h: ReturnType<typeof d1>;
let n = 0;
function job(o: Partial<{ id: string; type: string; status: string; payload: object; error: string | null; attempts: number; created_at: string; run_after: string; locked_until: string; created_by: string; finished_at: string; priority: number }> = {}) {
  const status = o.status || 'failed';
  const id = o.id || `j${++n}`;
  const error = o.error !== undefined ? o.error : status === 'failed' ? 'Runner lost the job 3 times' : null;
  h.sql.prepare('INSERT INTO academy_ai_jobs (id, type, status, payload, progress, error, attempts, created_by, created_at, run_after, locked_until, finished_at, priority) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, o.type || 'lesson_script_write', status, JSON.stringify(o.payload || { courseId: 'c1', lessonId: 'l1' }), '{}', error, o.attempts ?? (status === 'failed' ? 3 : 0), o.created_by || 'sam@x.y', o.created_at || ago(2), o.run_after ?? null, o.locked_until ?? null, o.finished_at ?? null, o.priority ?? 0);
  return id;
}
const row = (id: string) => h.sql.prepare('SELECT * FROM academy_ai_jobs WHERE id = ?').get(id) as any;
const act = (a: Actor, body: any) => runAction(h.db as any, a, body, env);

beforeEach(() => {
  h = d1(); state.db = h.db; state.admin = { ...person, permissions: [] }; state.audit = []; n = 0;
  h.sql.exec("INSERT INTO academy_courses VALUES ('c1', 'Contract Basics'), ('c2', 'Procurement')");
  h.sql.exec("INSERT INTO academy_lessons VALUES ('l1', 'What is a contract'), ('l2', 'Payment terms'), ('l3', 'Termination')");
});

describe('the list and the filters', () => {
  beforeEach(() => {
    job({ id: 'a', status: 'failed', payload: { courseId: 'c1', lessonId: 'l1', ranOn: 'ws-one' }, created_at: ago(1) });
    job({ id: 'b', status: 'queued', payload: { courseId: 'c1', lessonId: 'l2' }, created_at: ago(3), created_by: 'ann@x.y' });
    job({ id: 'c', status: 'done', type: 'lesson_video_render', payload: { courseId: 'c2', lessonId: 'l3' }, created_at: ago(5) });
    job({ id: 'old', status: 'done', created_at: new Date(NOW.getTime() - 45 * 86_400_000).toISOString() });
  });
  const list = async (q: string, limit = 50, offset = 0) => listJobs(h.db as any, cleanFilter(new URLSearchParams(q)), { now: NOW, email: 'sam@x.y', limit, offset, paused: { all: false, allReason: '', courses: [] } });

  it('filters by status, type, course, lesson words and "only mine"; the 30-day window hides older jobs until "older" is on', async () => {
    expect((await list('')).jobs.map(j => j.id)).toEqual(['a', 'b', 'c']);
    expect((await list('older=1')).jobs.map(j => j.id)).toEqual(['a', 'b', 'c', 'old']);
    expect((await list('status=failed,queued')).jobs.map(j => j.id)).toEqual(['a', 'b']);
    expect((await list('type=lesson_video_render')).jobs.map(j => j.id)).toEqual(['c']);
    expect((await list('courseId=c2')).jobs.map(j => j.id)).toEqual(['c']);
    expect((await list('q=payment')).jobs.map(j => j.id)).toEqual(['b']);
    expect((await list('q=zzz')).jobs).toEqual([]);
    expect((await list('mine=1')).jobs.map(j => j.id)).toEqual(['a', 'c']);
    expect((await list('', 50, 1)).jobs.map(j => j.id)).toEqual(['b', 'c']);
  });

  it('filters by a date range', async () => {
    const d = (h: number) => ago(h).slice(0, 10);
    expect((await list(`from=${d(0)}`)).jobs.length).toBe(3);
    expect((await list(`from=2026-12-01&to=2026-12-10`)).jobs).toEqual([]);
    expect((await list(`from=2026-01-01&to=2026-12-17`)).jobs.map(j => j.id)).toEqual(['a', 'b', 'c', 'old']);
  });

  it('shows course and lesson titles, the workspace that ran it, and the error in plain words', async () => {
    const a = (await list('')).jobs.find(j => j.id === 'a')!;
    expect(a).toMatchObject({ courseTitle: 'Contract Basics', lessonTitle: 'What is a contract', ranOn: 'ws-one', typeName: 'Write a script', state: 'parked' });
    expect(a.errorPlain).toMatch(/The worker kept losing this job/);
    expect(a.error).toBe('Runner lost the job 3 times');
  });

  it('never returns more than 100 rows, however many are asked for or exist', async () => {
    for (let i = 0; i < 130; i++) job({ status: 'done', created_at: ago(1) });
    const r = await list('', 5000);
    expect(r.jobs.length).toBe(100); expect(r.limit).toBe(100);
    const res = await onRequestGet({ request: new Request('http://x/job-queue?limit=1000'), env: {} } as any);
    expect((await res.json() as any).jobs.length).toBe(100);
  });

  it('sorts "next to run": ready jobs first, then waiting ones, then the rest, with "run next" ahead', async () => {
    job({ id: 'q-late', status: 'queued', created_at: ago(9), run_after: new Date(NOW.getTime() + 3600_000).toISOString() });
    job({ id: 'q-pri', status: 'queued', created_at: ago(1), priority: 2 });
    expect((await list('sort=next')).jobs.map(j => j.id).slice(0, 3)).toEqual(['q-pri', 'b', 'q-late']);
  });

  it('counts per status and per type over the window, and says how many waiting jobs are older than it', async () => {
    job({ id: 'ancient', status: 'queued', created_at: new Date(NOW.getTime() - 60 * 86_400_000).toISOString() });
    const c = await jobCounts(h.db as any, cleanFilter(new URLSearchParams('')), { now: NOW, email: 'x' });
    expect(c.byStatus).toEqual({ failed: 1, queued: 1, done: 1 });
    expect(c.byType).toEqual({ lesson_script_write: 2, lesson_video_render: 1 });
    expect(c.olderActive).toBe(1);
    const all = await jobCounts(h.db as any, cleanFilter(new URLSearchParams('older=1')), { now: NOW, email: 'x' });
    expect(all.byStatus.done).toBe(2);
  });

  it('reads through indexes: the list and the course filter use an index, the counts a covering index', () => {
    const plan = (q: string, ...a: unknown[]) => (h.sql.prepare(`EXPLAIN QUERY PLAN ${q}`).all(...a) as any[]).map(r => r.detail).join(' | ');
    const since = ago(24 * 30);
    expect(plan('SELECT id FROM academy_ai_jobs WHERE created_at >= ? ORDER BY created_at DESC LIMIT 50', since)).toMatch(/USING (COVERING )?INDEX/);
    expect(plan("SELECT id FROM academy_ai_jobs WHERE created_at >= ? AND json_extract(payload, '$.courseId') = ? ORDER BY created_at DESC LIMIT 50", since, 'c1')).toMatch(/idx_ai_jobs_course|idx_ai_jobs_window/);
    expect(plan('SELECT status, type, COUNT(*) AS n FROM academy_ai_jobs INDEXED BY idx_ai_jobs_window WHERE created_at >= ? GROUP BY status, type', since)).toMatch(/COVERING INDEX idx_ai_jobs_window/);
    expect(plan("SELECT id FROM academy_ai_jobs WHERE status = 'failed' AND created_at >= ?", since)).toMatch(/USING (COVERING )?INDEX/);
    expect(plan("SELECT COUNT(*) FROM academy_ai_jobs WHERE status IN ('queued', 'running') AND created_at < ?", since)).toMatch(/USING (COVERING )?INDEX/);
    expect(plan("SELECT id FROM academy_ai_jobs WHERE json_extract(payload, '$.courseId') = ? AND created_at >= ?", 'c1', since)).toMatch(/idx_ai_jobs_course/);
  });
});

describe('why a job is where it is', () => {
  const ctx = { now: NOW, pausedAll: false, pausedCourses: new Set<string>() };
  const base = { type: 'lesson_script_write', status: 'queued', error: null, attempts: 0, run_after: null, locked_until: null, ranOn: '', account: '', courseId: 'c1' };
  it('says it in plain words', () => {
    const later = new Date(NOW.getTime() + 3600_000).toISOString();
    expect(whyWaiting({ ...base, run_after: later }, ctx).text).toMatch(/Waiting for free AI quota until 2026-12-17 13:00 UTC/);
    expect(whyWaiting({ ...base, type: 'lesson_video_render', run_after: later }, ctx).kind).toBe('delayed');
    expect(whyWaiting(base, { ...ctx, pausedAll: true }).kind).toBe('paused');
    expect(whyWaiting(base, { ...ctx, pausedCourses: new Set(['c1']) }).text).toMatch(/course is paused/);
    expect(whyWaiting({ ...base, status: 'running', ranOn: 'ws-one', locked_until: later }, ctx).text).toMatch(/Running on the "ws-one" workspace.*held until/);
    expect(whyWaiting({ ...base, status: 'running', attempts: 1, ranOn: 'ws-one', locked_until: ago(1) }, ctx).kind).toBe('lease_lost');
    expect(whyWaiting({ ...base, status: 'failed', attempts: 3, error: 'Runner lost the job 3 times' }, ctx).text).toMatch(/Ran out of tries \(3 of 3\)/);
    expect(whyWaiting({ ...base, status: 'failed', attempts: 1, error: 'Stopped by sam@x.y: not needed' }, ctx)).toMatchObject({ kind: 'stopped' });
    expect(whyWaiting({ ...base, account: 'ws-two' }, ctx).text).toMatch(/Only a worker in the "ws-two" workspace/);
  });
});

describe('Retry now', () => {
  it('turns failed jobs into queued ones: no tries used, no error, a valid progress, due now; and skips what is not failed, saying why', async () => {
    const f1 = job({ id: 'f1' }), f2 = job({ id: 'f2', type: 'lesson_script_review' }), q = job({ id: 'qq', status: 'queued' }), d = job({ id: 'dd', status: 'done', attempts: 1 });
    const r = await act(person, { action: 'retry', ids: [f1, f2, q, d, 'nope', 'f1'] });
    expect(r).toMatchObject({ status: 200, requested: 5, changed: 2, skipped: 3 });
    expect(r.skippedBy).toMatchObject({ 'it no longer exists': 1 });
    expect(Object.keys(r.skippedBy).join(' ')).toMatch(/it is "queued", only a failed job can be tried again/);
    const j = row(f1);
    expect(j).toMatchObject({ status: 'queued', attempts: 0, error: null, locked_until: null, started_at: null, finished_at: null, run_after: NOW.toISOString() });
    expect(() => JSON.parse(j.progress)).not.toThrow();
    expect(row(q).status).toBe('queued');
  });

  it('warns that retrying a script for a lesson that already has one waiting for review makes the next version, and needs the box ticked', async () => {
    h.sql.exec(`INSERT INTO academy_video_drafts (id, course_id, lesson_id, version, status, created_at) VALUES ('d-old', 'c1', 'l1', 3, 'review', 'x'), ('d-fail', 'c1', 'l1', 2, 'failed', 'x')`);
    const id = job({ id: 'w1', payload: { courseId: 'c1', lessonId: 'l1', draftId: 'd-fail' }, error: 'could not produce a valid script' });
    const pre = await act(person, { action: 'retry', ids: [id], preview: true });
    expect(pre.warnings[0].text).toBe('This lesson already has a script waiting for review (version 3). Retrying makes version 4.');
    expect(pre.needs.ackVersions).toBe(true); expect(pre.changed).toBe(0); expect(row(id).status).toBe('failed');
    const no = await act(person, { action: 'retry', ids: [id] });
    expect(no.status).toBe(409); expect(row(id).status).toBe('failed');
    const yes = await act(person, { action: 'retry', ids: [id], ackVersions: true });
    expect(yes).toMatchObject({ status: 200, changed: 1 });
    expect(h.sql.prepare("SELECT status, version, error FROM academy_video_drafts WHERE id = 'd-fail'").get()).toEqual({ status: 'writing', version: 4, error: null });
  });

  it('shows no warning when no script waits for review', async () => {
    const id = job({ payload: { courseId: 'c1', lessonId: 'l2' } });
    const r = await act(person, { action: 'retry', ids: [id] });
    expect(r.warnings).toEqual([]); expect(r.changed).toBe(1);
  });

  it('a render retry shows count x price, needs that count confirmed, and never runs for a connector', async () => {
    h.sql.exec("INSERT INTO academy_video_drafts (id, course_id, lesson_id, version, status, script, created_at) VALUES ('dr1', 'c1', 'l1', 1, 'failed', NULL, 'x')");
    const ids = [1, 2, 3].map(i => job({ id: `r${i}`, type: 'lesson_video_render', payload: { courseId: 'c1', lessonId: `l${i}`, draftId: i === 1 ? 'dr1' : `dx${i}` } }));
    const pre = await act(person, { action: 'retry', ids, preview: true });
    expect(pre.renders).toEqual({ count: 3, usd: 2.82, each: 0.94 });
    expect(pre.warnings[0].text).toBe('This makes 3 video renders on Modal: 3 × about $0.94 = about $2.82 of credit.');
    expect((await act(person, { action: 'retry', ids })).status).toBe(409);
    expect((await act(person, { action: 'retry', ids, ackRenders: 2 })).status).toBe(409);
    expect(ids.every(i => row(i).status === 'failed')).toBe(true);
    const r = await act(person, { action: 'retry', ids, ackRenders: 3 });
    expect(r.changed).toBe(3);
    expect(h.sql.prepare("SELECT status FROM academy_video_drafts WHERE id = 'dr1'").get()).toEqual({ status: 'rendering' });
    for (const connector of [{ ...person, connector: true }, { ...staff, role: 'service', connector: true }]) {
      const c = await runAction(h.db as any, connector, { action: 'retry', ids: ['r1'], ackRenders: 1 }, env);
      expect(c.status).toBe(403);
    }
  });

  it('refuses a render the monthly budget cannot cover (paid use is off), and lets a superadmin override with a reason', async () => {
    const id = job({ type: 'lesson_video_render', payload: { courseId: 'c1', lessonId: 'l1' } });
    const e = { now: NOW, allowPaid: false, budgetEnv: { MODAL_BUDGET_USD: '0.5' } };
    const r = await runAction(h.db as any, person, { action: 'retry', ids: [id], ackRenders: 1 }, e);
    expect(r.status).toBe(409); expect(r.skipped).toBe(1); expect(row(id).status).toBe('failed');
    const o = await runAction(h.db as any, person, { action: 'retry', ids: [id], ackRenders: 1, overBudgetOk: true, reason: 'owner agreed' }, e);
    expect(o.changed).toBe(1);
  });
});

describe('Stop, Delay, Run next, Release the lock', () => {
  it('Stop needs a reason, stops waiting and failed jobs, leaves running ones alone, and frees the lesson', async () => {
    h.sql.exec("INSERT INTO academy_video_drafts (id, course_id, lesson_id, version, status, created_at) VALUES ('dw', 'c1', 'l1', 1, 'writing', 'x')");
    const q = job({ id: 'sq', status: 'queued', payload: { courseId: 'c1', lessonId: 'l1', draftId: 'dw' } }), f = job({ id: 'sf' }), r = job({ id: 'sr', status: 'running', attempts: 1, locked_until: new Date(NOW.getTime() + 60_000).toISOString() });
    expect((await act(person, { action: 'stop', ids: [q] })).status).toBe(400);
    const s = await act(person, { action: 'stop', ids: [q, f, r], reason: 'wrong course' });
    expect(s).toMatchObject({ changed: 2, skipped: 1 });
    expect(row(q)).toMatchObject({ status: 'failed', error: 'Stopped by sam@x.y: wrong course', run_after: null });
    expect(row(r).status).toBe('running');
    expect(h.sql.prepare("SELECT status FROM academy_video_drafts WHERE id = 'dw'").get()).toEqual({ status: 'failed' });
  });

  it('Delay sets the start time of waiting jobs, within 30 days', async () => {
    const q = job({ status: 'queued' }), f = job({});
    const until = new Date(NOW.getTime() + 6 * 3600_000).toISOString();
    expect(await act(person, { action: 'delay', ids: [q, f], until })).toMatchObject({ changed: 1, skipped: 1 });
    expect(row(q).run_after).toBe(until);
    expect((await act(person, { action: 'delay', ids: [q], until: new Date(NOW.getTime() + 40 * 86_400_000).toISOString() })).status).toBe(400);
    expect((await act(person, { action: 'delay', ids: [q], until: 'soon' })).status).toBe(400);
  });

  it('Run next puts a job first in line for the real claim step', async () => {
    const a = job({ id: 'first', status: 'queued', created_at: ago(5) }), b = job({ id: 'second', status: 'queued', created_at: ago(4) }), c = job({ id: 'third', status: 'queued', created_at: ago(3), run_after: new Date(NOW.getTime() + 3600_000).toISOString() });
    const r = await act(person, { action: 'next', ids: [c] });
    expect(r.changed).toBe(1); expect(row(c)).toMatchObject({ priority: 1, run_after: null });
    state.admin = { email: 'w@x.y', role: 'service', permissions: [] };
    const got = await (await claim({ request: new Request('http://x/claim', { method: 'POST', body: '{}' }), env: {} } as any)).json() as any;
    expect(got.job.id).toBe(c);
    expect([a, b].every(i => row(i).status === 'queued')).toBe(true);
  });

  it('Release the lock works only after the lease ended', async () => {
    const held = job({ status: 'running', attempts: 1, locked_until: new Date(NOW.getTime() + 120_000).toISOString() }), lost = job({ status: 'running', attempts: 1, locked_until: ago(1) });
    const r = await act(person, { action: 'release', ids: [held, lost] });
    expect(r).toMatchObject({ changed: 1, skipped: 1 });
    expect(Object.keys(r.skippedBy)[0]).toMatch(/lease is still held until/);
    expect(row(lost)).toMatchObject({ status: 'queued', locked_until: null }); expect(row(held).status).toBe('running');
  });
});

describe('two admins on the same jobs', () => {
  it('each job is changed once; the second action reports what it lost', async () => {
    const ids = Array.from({ length: 6 }, () => job({}));
    const [x, y] = await Promise.all([act(person, { action: 'retry', ids }), act({ ...person, email: 'kim@x.y' }, { action: 'retry', ids })]);
    expect(x.changed + y.changed).toBe(6);
    expect(x.skipped + y.skipped).toBe(6);
    expect([...x.changedIds, ...y.changedIds].sort()).toEqual([...ids].sort());
    const again = await act(person, { action: 'retry', ids });
    expect(again).toMatchObject({ status: 409, changed: 0, skipped: 6 });
  });

  it('a job that was claimed between the check and the change is skipped, not overwritten', async () => {
    const id = job({ status: 'queued' });
    const real = h.db.batch;
    (h.db as any).batch = async (list: any[]) => { h.sql.exec(`UPDATE academy_ai_jobs SET status = 'running', attempts = 1 WHERE id = '${id}'`); return real(list); };
    const r = await act(person, { action: 'delay', ids: [id], until: new Date(NOW.getTime() + 3600_000).toISOString() });
    expect(r.changed).toBe(0); expect(r.skippedList[0].why).toMatch(/changed while you were acting: it is now "running"/);
    expect(row(id).run_after).toBeNull();
  });
});

describe('Delete finished and failed rows', () => {
  const seed = () => {
    const old = new Date(NOW.getTime() - 40 * 86_400_000).toISOString(), fresh = ago(2);
    job({ id: 'del-done', status: 'done', created_at: old }); job({ id: 'del-failed', status: 'failed', created_at: old });
    job({ id: 'keep-q', status: 'queued', created_at: old }); job({ id: 'keep-r', status: 'running', attempts: 1, created_at: old }); job({ id: 'keep-new', status: 'done', created_at: fresh });
  };
  it('counts first, needs the count typed, and removes only done or failed rows older than the age', async () => {
    seed();
    const pre = await act(person, { action: 'delete', olderThanDays: 30, preview: true });
    expect(pre).toMatchObject({ deleteCount: 2, needs: { confirm: 'delete 2' } });
    expect((await act(person, { action: 'delete', olderThanDays: 30, reason: 'tidy up' })).status).toBe(409);
    expect((await act(person, { action: 'delete', olderThanDays: 30, confirm: 'delete 2' })).status).toBe(400);      // no reason
    const r = await act(person, { action: 'delete', olderThanDays: 30, confirm: 'delete 2', reason: 'tidy up' });
    expect(r).toMatchObject({ status: 200, changed: 2 });
    expect((h.sql.prepare('SELECT id FROM academy_ai_jobs ORDER BY id').all() as any[]).map(x => x.id)).toEqual(['keep-new', 'keep-q', 'keep-r']);
  });
  it('never deletes a waiting or running job, even when the filter names them; only a superadmin may delete', async () => {
    seed();
    const r = await act(person, { action: 'delete', olderThanDays: 30, filter: { status: ['queued', 'running'] }, preview: true });
    expect(r.deleteCount).toBe(2);
    expect((await act(staff, { action: 'delete', olderThanDays: 30, preview: true })).status).toBe(403);
    expect((await act(person, { action: 'delete', olderThanDays: 0 })).status).toBe(400);
  });
});

describe('who may do what, the audit log, and an outside AI', () => {
  const post = async (admin: any, body: object, headers: Record<string, string> = {}) => {
    state.admin = admin;
    const res = await onRequestPost({ request: new Request('http://x/job-queue', { method: 'POST', body: JSON.stringify(body), headers }), env: {} } as any);
    return { status: res.status, body: await res.json() as any };
  };
  it('needs the academy permission; bulk needs a superadmin; one job needs only academy', async () => {
    const [a, b] = [job({}), job({})];
    expect((await post({ email: 'n@x.y', role: 'admin', permissions: [] }, { action: 'retry', ids: [a] })).status).toBe(403);
    expect((await post({ email: 'ann@x.y', role: 'admin', permissions: ['academy'] }, { action: 'retry', ids: [a, b] })).status).toBe(403);
    expect((await post({ email: 'ann@x.y', role: 'admin', permissions: ['academy'] }, { action: 'retry', ids: [a] })).body).toMatchObject({ changed: 1 });
  });
  it('writes the audit log with the ids, the count, the filter and the reason; a preview writes nothing', async () => {
    const ids = [job({}), job({}), job({})];
    await post(person, { action: 'stop', ids, reason: 'testing the audit', preview: true });
    expect(state.audit).toEqual([]);
    const r = await post({ ...person, permissions: [] }, { action: 'retry', all: true, filter: { status: 'failed', courseId: 'c1' }, reason: 'testing the audit' });
    expect(r.body.changed).toBe(3);
    expect(state.audit).toHaveLength(1);
    expect(state.audit[0]).toMatchObject({ email: 'sam@x.y', action: 'academy.job_queue.retry', targetId: 'bulk', details: { count: 3, reason: 'testing the audit', filter: { courseId: 'c1', status: ['failed'] } } });
    expect(state.audit[0].details.ids.sort()).toEqual([...ids].sort());
  });
  it('"select all matching" stops at 200', async () => {
    for (let i = 0; i < 230; i++) job({ created_at: ago(1) });
    const r = await post({ ...person, permissions: [] }, { action: 'retry', all: true, filter: { status: 'failed' }, preview: true });
    expect(r.body.requested).toBe(200);
  });
  it('a service key lists, but cannot retry, stop, delay, release or delete anything', async () => {
    const id = job({ type: 'lesson_video_render' }), svc = { email: 'service-key:bot', role: 'service', permissions: ['academy'] };
    expect((await post(svc, { action: 'retry', ids: [id], ackRenders: 1 })).status).toBe(403);
    expect((await post(svc, { action: 'stop', ids: [id], reason: 'because i said so' })).status).toBe(403);
    expect((await post(svc, { action: 'delete', olderThanDays: 1, confirm: 'delete 0' })).status).toBe(403);
    expect(row(id).status).toBe('failed');
    state.admin = svc;
    const list = await onRequestGet({ request: new Request('http://x/job-queue'), env: {} } as any);
    expect(list.status).toBe(200);
  });
  it('a connector acting as a person is also refused, and may only offer; a person approves the offer', async () => {
    const f = job({}), g = job({}), r = job({ type: 'lesson_video_render' });
    const asAnn = { email: 'ann@x.y', role: 'superadmin', permissions: [] };
    expect((await post(asAnn, { action: 'retry', ids: [f] }, { 'X-Acting-As': 'ann@x.y' })).status).toBe(403);
    const offer = await post(asAnn, { action: 'propose', proposal: 'retry', ids: [f, g, r], reason: 'These lost their worker overnight' }, { 'X-Acting-As': 'ann@x.y' });
    expect(offer.status).toBe(201); expect(offer.body.offered).toBe(2); expect(offer.body.refused[0].why).toMatch(/render costs money/);
    expect(row(f).status).toBe('failed');                                             // nothing moved
    expect((await post(asAnn, { action: 'propose', proposal: 'retry', ids: [g, f], reason: 'These lost their worker overnight' }, { 'X-Acting-As': 'ann@x.y' })).body.already).toBe(true);
    state.admin = person;
    const got = await (await onRequestGet({ request: new Request('http://x/job-queue'), env: {} } as any)).json() as any;
    expect(got.proposals).toHaveLength(1);
    const id = got.proposals[0].id;
    expect((await post(asAnn, { action: 'retry', proposalId: id }, { 'X-Acting-As': 'ann@x.y' })).status).toBe(403);   // the connector cannot approve
    const ok = await post({ ...person }, { action: 'retry', proposalId: id });
    expect(ok.body).toMatchObject({ changed: 2 });
    expect(row(f).status).toBe('queued');
    expect(h.sql.prepare('SELECT status, decided_by FROM academy_job_proposals WHERE id = ?').get(id)).toEqual({ status: 'approved', decided_by: 'sam@x.y' });
    expect((await post(person, { action: 'retry', proposalId: id })).status).toBe(404);   // not twice
  });
  it('an offer can be dismissed by a person', async () => {
    const f = job({});
    const o = await post(person, { action: 'propose', proposal: 'stop', ids: [f], reason: 'looks like a duplicate' });
    expect((await post(person, { action: 'dismiss-proposal', id: o.body.proposalId })).body.ok).toBe(true);
    expect(row(f).status).toBe('failed');
  });
});

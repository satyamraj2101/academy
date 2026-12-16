// @vitest-environment node
// Modal workspaces: reading a worker's version in plain words, per-workspace work and credit from the job table, the build check, and the endpoint on a real database.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshDb } from './helpers/sqliteDb';

const ctx = vi.hoisted(() => ({ admin: null as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { baseOf, checkNewWorkspace, classifyProbe, freeCredit, nextSettingNames, probeWorker, unassignedVideos, versionState, workspaceStats, type JobRow } from '../../functions/api/admin/academy/_aiWorkspaces';
import { onRequestGet, onRequestPost } from '../../functions/api/admin/academy/ai-workspaces';
import { onRequestPost as claim } from '../../functions/api/admin/academy/ai-jobs/claim';

const SHA = 'a'.repeat(40);
describe('reading a worker\'s answer', () => {
  it('a worker that reports its build is up, with the build and the deploy time', () => {
    expect(classifyProbe({ status: 200, body: { sha: SHA, account: 'satyamraj620', deployedAt: '2026-12-16T08:30Z' }, ms: 240 })).toMatchObject({ state: 'up', sha: SHA, account: 'satyamraj620', deployedAt: '2026-12-16T08:30Z', ms: 240 });
  });
  it('an older worker without /version is up but says to deploy again; a wrong address is unreachable', () => {
    const old = classifyProbe({ status: 404, body: { detail: 'Not Found' }, ms: 90 });
    expect(old.state).toBe('up'); expect(old.message).toMatch(/older build/);
    expect(classifyProbe({ status: 404, body: null, ms: 50 })).toMatchObject({ state: 'unreachable' });
    expect(classifyProbe({ status: 500, ms: 50 }).message).toMatch(/HTTP 500/);
  });
  it('a worker that is asleep is waking, and a dead address says so in plain words', () => {
    expect(classifyProbe({ timedOut: true, ms: 10000 }).state).toBe('waking');
    expect(classifyProbe({ status: 503, ms: 100 }).state).toBe('waking');
    const down = classifyProbe({ error: 'getaddrinfo ENOTFOUND', ms: 5 });
    expect(down.state).toBe('unreachable'); expect(down.message).toMatch(/could not be reached/);
  });
  it('a made-up build id is dropped, not shown', () => { expect(classifyProbe({ status: 200, body: { sha: '<script>' }, ms: 1 }).sha).toBe(''); });
  it('probeWorker asks <address>/version, never throws, and tells a timeout from a network error', async () => {
    const seen: string[] = [];
    const ok = vi.fn(async (u: any) => { seen.push(String(u)); return new Response(JSON.stringify({ sha: SHA, account: 'x' }), { status: 200 }); }) as any;
    expect((await probeWorker('https://x--academy-video-web.modal.run/kick', ok)).state).toBe('up');
    expect(seen[0]).toBe('https://x--academy-video-web.modal.run/version');
    const slow = (async () => { const e: any = new Error('t'); e.name = 'TimeoutError'; throw e; }) as any;
    expect((await probeWorker('https://x.modal.run', slow)).state).toBe('waking');
    expect((await probeWorker('https://x.modal.run', (async () => { throw new Error('refused'); }) as any)).state).toBe('unreachable');
  });
});

describe('work and credit per workspace', () => {
  const now = new Date('2026-12-16T12:00:00Z').getTime();
  const job = (id: string, type: string, status: string, payload: object, extra: Partial<JobRow> = {}): JobRow => ({ id, type, status, payload: JSON.stringify(payload), error: null, started_at: '2026-12-16T11:00:00Z', finished_at: null, lesson_title: null, ...extra });
  const jobs: JobRow[] = [
    job('r1', 'lesson_video_render', 'running', { ranOn: 'satyamraj620' }, { lesson_title: 'Indemnity' }),
    job('d1', 'lesson_video_render', 'done', { ranOn: 'satyamraj620' }, { finished_at: '2026-12-10T10:00:00Z', lesson_title: 'Liability' }),
    job('d2', 'lesson_video_render', 'done', { account: 'satyamraj620' }, { finished_at: '2026-12-12T10:00:00Z' }),
    job('old', 'lesson_video_render', 'done', { ranOn: 'satyamraj620' }, { finished_at: '2026-11-20T10:00:00Z' }),       // last month: not counted
    job('f1', 'lesson_video_render', 'failed', { ranOn: 'satyamraj620' }, { finished_at: '2026-12-15T10:00:00Z', error: 'No frames', lesson_title: 'Risk' }),
    job('a1', 'lesson_video_render', 'done', { ranOn: 'adiroy12266' }, { finished_at: '2026-12-11T10:00:00Z' }),
    job('n1', 'lesson_video_render', 'done', {}, { finished_at: '2026-12-11T10:00:00Z' }),                                // nobody recorded
  ];
  it('counts this month\'s videos, the running one, GPUs and credit for one workspace only', () => {
    const s = workspaceStats('satyamraj620', jobs, now);
    expect(s.rendering).toBe(1); expect(s.running[0]).toMatchObject({ jobId: 'r1', lesson: 'Indemnity' });
    expect(s.videosThisMonth).toBe(3);                       // two done this month plus the one running
    expect(s.creditUsedUsd).toBeCloseTo(1.86, 2);
    expect(s.gpusInUse).toBeGreaterThan(0);
    expect(s.lastJob).toMatchObject({ status: 'failed', error: 'No frames', lesson: 'Risk' });
    expect(workspaceStats('adiroy12266', jobs, now).videosThisMonth).toBe(1);
    expect(workspaceStats('nobody', jobs, now)).toMatchObject({ videosThisMonth: 0, lastJob: null });
  });
  it('says how many videos belong to no known workspace', () => { expect(unassignedVideos(jobs, ['satyamraj620', 'adiroy12266'], now)).toBe(1); });
  it('the free credit is 150 unless the site says otherwise', () => { expect(freeCredit({})).toBe(150); expect(freeCredit({ MODAL_FREE_CREDIT_USD: '30' })).toBe(30); expect(freeCredit({ MODAL_FREE_CREDIT_USD: 'x' })).toBe(150); });
});

describe('the build check and the add form', () => {
  it('compares builds by prefix, and says unknown when a side is missing', () => {
    expect(versionState(SHA, SHA)).toBe('current'); expect(versionState(SHA.slice(0, 7), SHA)).toBe('current');
    expect(versionState('b'.repeat(40), SHA)).toBe('behind'); expect(versionState('', SHA)).toBe('unknown'); expect(versionState(SHA, '')).toBe('unknown');
  });
  it('names the next free setting, and none when all five are used', () => {
    expect(nextSettingNames([1])).toEqual({ slot: 2, url: 'MODAL_JOBS_URL_2', token: 'MODAL_JOBS_TOKEN_2' });
    expect(nextSettingNames([])).toMatchObject({ slot: 1, url: 'MODAL_JOBS_URL' });
    expect(nextSettingNames([1, 2, 3, 4, 5])).toBeNull();
  });
  it('accepts a name and address that match, and refuses a mismatch or a non-Modal address', () => {
    expect(checkNewWorkspace('AdiRoy12266', 'https://adiroy12266--academy-video-web.modal.run/kick')).toEqual({ ok: true, name: 'adiroy12266', address: 'https://adiroy12266--academy-video-web.modal.run' });
    expect(checkNewWorkspace('someone', 'https://adiroy12266--academy-video-web.modal.run')).toMatchObject({ ok: false });
    expect(checkNewWorkspace('a', 'http://a--x.modal.run')).toMatchObject({ ok: false });
    expect(checkNewWorkspace('a', 'https://evil.example.com')).toMatchObject({ ok: false });
    expect(checkNewWorkspace('bad name!', 'https://a--x.modal.run')).toMatchObject({ ok: false });
    expect(baseOf('https://a.modal.run/kick/')).toBe('https://a.modal.run');
  });
});

describe('the endpoint', () => {
  const env = { MODAL_JOBS_URL: 'https://satyamraj620--academy-video-web.modal.run/kick', MODAL_JOBS_TOKEN: 'secret-one', MODAL_JOBS_URL_2: 'https://adiroy12266--academy-video-web.modal.run/kick', MODAL_JOBS_TOKEN_2: 'secret-two' };
  const PERSON = { role: 'admin', email: 'a@x.com', permissions: ['academy'] }, SUPER = { role: 'superadmin', email: 's@x.com', permissions: ['academy'] }, RUNNER = { role: 'service', email: 'runner', permissions: [] };
  let h: ReturnType<typeof freshDb>;
  beforeEach(() => {
    h = freshDb();
    h.sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, category, created_at, updated_at) VALUES ('C1', 'Course', 'd', 'Beginner', '1w', 'CLM', 'n', 'n');
      INSERT INTO academy_modules (id, course_id, title, sort_order) VALUES ('M1', 'C1', 'Risk', 1);
      INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order) VALUES ('L1', 'M1', 'Indemnity', 'blocks', 1);`);
  });
  const call = async (fn: any, who: any, body?: unknown, e: any = env) => {
    ctx.admin = who; ctx.db = h.db;
    const r = await fn({ request: new Request('https://x.test/api', { method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body) }), env: e, params: {}, waitUntil: () => {} });
    return { status: r.status, text: await r.clone().text(), body: await r.json() as any };
  };

  it('lists each workspace once with its running video and lesson, and never a token', async () => {
    h.sqlite.prepare("INSERT INTO academy_ai_jobs (id, type, status, payload, created_at, started_at) VALUES ('r1', 'lesson_video_render', 'running', ?, ?, ?)").run(JSON.stringify({ lessonId: 'L1', ranOn: 'satyamraj620' }), new Date().toISOString(), new Date().toISOString());
    const r = await call(onRequestGet, PERSON);
    expect(r.status).toBe(200);
    expect(r.body.workspaces.map((w: any) => w.id)).toEqual(['satyamraj620', 'adiroy12266']);
    expect(r.body.workspaces[0]).toMatchObject({ rendering: 1, address: 'https://satyamraj620--academy-video-web.modal.run' });
    expect(r.body.workspaces[0].running[0].lesson).toBe('Indemnity');
    expect(r.body.next).toMatchObject({ slot: 3, url: 'MODAL_JOBS_URL_3' });
    expect(r.text).not.toMatch(/secret-one|secret-two/);
    expect(r.body.canAdd).toBe(false); expect((await call(onRequestGet, SUPER)).body.canAdd).toBe(true);
  });

  it('the claim step records which workspace took a job, and a worker that names none records nothing', async () => {
    h.sqlite.prepare("INSERT INTO academy_ai_jobs (id, type, status, payload, created_at) VALUES ('j1', 'lesson_video_render', 'queued', '{}', ?), ('j2', 'lesson_video_render', 'queued', '{}', ?)").run('2026-12-16T01:00:00Z', '2026-12-16T02:00:00Z');
    const a = await call(claim, RUNNER, { account: 'adiroy12266' });
    expect(a.body.job.id).toBe('j1'); expect(a.body.job.payload.ranOn).toBe('adiroy12266');
    const b = await call(claim, RUNNER, {});
    expect(b.body.job.id).toBe('j2'); expect(b.body.job.payload.ranOn).toBeUndefined();
    const w = (await call(onRequestGet, PERSON)).body.workspaces.find((x: any) => x.id === 'adiroy12266');
    expect(w.rendering).toBe(1);
  });

  it('probes and wakes only a known workspace; the wake uses the site token, which is never returned', async () => {
    const fetchMock = vi.fn(async (u: any, init?: any) => String(u).endsWith('/version') ? new Response(JSON.stringify({ sha: SHA, account: 'satyamraj620' }), { status: 200 }) : new Response('{}', { status: init?.headers?.Authorization === 'Bearer secret-one' ? 200 : 401 }));
    vi.stubGlobal('fetch', fetchMock);
    const p = await call(onRequestPost, PERSON, { action: 'probe', id: 'satyamraj620' });
    expect(p.body.probe).toMatchObject({ state: 'up', sha: SHA });
    expect((await call(onRequestPost, PERSON, { action: 'probe', id: 'unknown' })).status).toBe(404);
    const w = await call(onRequestPost, PERSON, { action: 'wake', id: 'satyamraj620' });
    expect(w.body.started).toBe(true); expect(w.text).not.toMatch(/secret-one/);
    expect((await call(onRequestPost, RUNNER, { action: 'wake', id: 'satyamraj620' })).status).toBe(403);
    vi.unstubAllGlobals();
  });

  it('only a superadmin can check a new workspace; it saves nothing and takes no token', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ sha: SHA, account: 'zed' }), { status: 200 })));
    const body = { action: 'check-new', name: 'zed', address: 'https://zed--academy-video-web.modal.run' };
    expect((await call(onRequestPost, PERSON, body)).status).toBe(403);
    const r = await call(onRequestPost, SUPER, body);
    expect(r.status).toBe(200); expect(r.body).toMatchObject({ name: 'zed', next: { slot: 3 } }); expect(r.body.probe.state).toBe('up');
    expect((await call(onRequestPost, SUPER, { ...body, name: 'satyamraj620', address: 'https://satyamraj620--x.modal.run' })).status).toBe(409);
    expect((await call(onRequestPost, SUPER, { ...body, address: 'https://evil.example.com' })).status).toBe(400);
    vi.unstubAllGlobals();
  });
});

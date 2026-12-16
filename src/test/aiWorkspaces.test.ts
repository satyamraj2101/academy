// @vitest-environment node
// Modal workspaces: reading a worker's version in plain words, per-workspace work and credit from the job table, the build check, and the endpoint on a real database.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshDb } from './helpers/sqliteDb';

const ctx = vi.hoisted(() => ({ admin: null as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { baseOf, classifyProbe, freeCredit, probeWorker, unassignedVideos, versionState, workspaceStats, type JobRow } from '../../functions/api/admin/academy/_aiWorkspaces';
import { validateWorkspaceInput, withWorkspaces } from '../../functions/api/admin/academy/_workspaceVault';
import { cleanAccount, kickConfigs } from '../../functions/api/admin/academy/_videoEdit';
import { checkGithubToken } from '../../functions/api/admin/academy/_githubDeploy';
import { appGroup, cleanReport, groupSpend, spendFor, FREE_CREDIT_PER_WORKSPACE } from '../../functions/api/admin/academy/_modalBilling';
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
  it('the free credit is 30 a workspace unless the site says otherwise', () => { expect(freeCredit({})).toBe(30); expect(freeCredit({ MODAL_FREE_CREDIT_USD: '30' })).toBe(30); expect(freeCredit({ MODAL_FREE_CREDIT_USD: 'x' })).toBe(30); });
});

describe('the build check', () => {
  it('compares builds by prefix, and says unknown when a side is missing', () => {
    expect(versionState(SHA, SHA)).toBe('current'); expect(versionState(SHA.slice(0, 7), SHA)).toBe('current');
    expect(versionState('b'.repeat(40), SHA)).toBe('behind'); expect(versionState('', SHA)).toBe('unknown'); expect(versionState(SHA, '')).toBe('unknown');
    expect(baseOf('https://a.modal.run/kick/')).toBe('https://a.modal.run');
  });
});

describe('what a person types into the add form', () => {
  const ok = { name: 'AdiRoy12266', address: 'https://adiroy12266--academy-video-web.modal.run/kick', jobsToken: 'j'.repeat(24), modalTokenId: 'ak-abc123', modalTokenSecret: 'as-def456' };
  it('accepts a full set and tidies the name and address', () => {
    expect(validateWorkspaceInput(ok, null, false)).toEqual({ ok: true, name: 'adiroy12266', address: 'https://adiroy12266--academy-video-web.modal.run', values: { MODAL_JOBS_TOKEN: 'j'.repeat(24), MODAL_TOKEN_ID: 'ak-abc123', MODAL_TOKEN_SECRET: 'as-def456' } });
  });
  it('the Modal token is optional (the workspace can be woken without it), but both halves or neither', () => {
    expect(validateWorkspaceInput({ ...ok, modalTokenId: '', modalTokenSecret: '' }, null, false)).toMatchObject({ ok: true });
    expect(validateWorkspaceInput({ ...ok, modalTokenSecret: '' }, null, false)).toMatchObject({ ok: false, error: expect.stringMatching(/both/) });
  });
  it('refuses a wrong address, a mismatched name, a short or spaced token, and tokens that do not look like Modal\'s, without repeating them', () => {
    for (const bad of [{ address: 'http://adiroy12266--x.modal.run' }, { address: 'https://evil.example.com' }, { address: 'https://someone--x.modal.run' }, { name: 'bad name!' }, { jobsToken: 'short' }, { jobsToken: 'has space inside it okay' }, { modalTokenId: 'nope' }, { modalTokenSecret: 'nope' }]) {
      const r = validateWorkspaceInput({ ...ok, ...bad }, null, false) as any;
      expect(r.ok).toBe(false); expect(JSON.stringify(r)).not.toContain('has space inside');
    }
  });
  it('an empty field keeps what is stored; a workspace set on the Pages project takes only the Modal token', () => {
    const stored = { name: 'adiroy12266', address: 'https://adiroy12266--academy-video-web.modal.run', values: { MODAL_JOBS_TOKEN: 'k'.repeat(24) } };
    expect(validateWorkspaceInput({ name: 'adiroy12266', modalTokenId: 'ak-1', modalTokenSecret: 'as-1' }, stored, false)).toMatchObject({ ok: true, values: { MODAL_JOBS_TOKEN: 'k'.repeat(24), MODAL_TOKEN_ID: 'ak-1' } });
    expect(validateWorkspaceInput({ name: 'adiroy12266' }, null, false)).toMatchObject({ ok: false });                          // nothing to store
    expect(validateWorkspaceInput({ name: 'satyamraj620', modalTokenId: 'ak-1', modalTokenSecret: 'as-1' }, null, true)).toMatchObject({ ok: true, address: '' });
    expect(validateWorkspaceInput({ name: 'satyamraj620', jobsToken: 'j'.repeat(24), modalTokenId: 'ak-1', modalTokenSecret: 'as-1' }, null, true)).toMatchObject({ ok: false });
  });
});

describe('the endpoint', () => {
  const MASTER = Buffer.alloc(32, 7).toString('base64');
  const env = { KEYVAULT_MASTER_KEY: MASTER, MODAL_JOBS_URL: 'https://satyamraj620--academy-video-web.modal.run/kick', MODAL_JOBS_TOKEN: 'secret-one', MODAL_JOBS_URL_2: 'https://adiroy12266--academy-video-web.modal.run/kick', MODAL_JOBS_TOKEN_2: 'secret-two' };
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
    expect(r.body.workspaces.map((w: any) => w.source)).toEqual(['site', 'site']);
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

  const form = { action: 'save', name: 'zed', address: 'https://zed--academy-video-web.modal.run', jobsToken: 'wake-token-zed-0123456789', modalTokenId: 'ak-zedid', modalTokenSecret: 'as-zedsecret' };
  it('only a superadmin can add a workspace; it is stored sealed, probed, and then woken like any other, and no response or audit entry holds a token', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u: any) => String(u).endsWith('/version') ? new Response(JSON.stringify({ sha: SHA, account: 'zed' }), { status: 200 }) : new Response('{}', { status: 200 })));
    expect((await call(onRequestPost, PERSON, form)).status).toBe(403);
    const r = await call(onRequestPost, SUPER, form);
    expect(r.status).toBe(201); expect(r.body.probe.state).toBe('up'); expect(r.text).not.toMatch(/wake-token-zed|as-zedsecret|ak-zedid/);
    const row = h.sqlite.prepare('SELECT * FROM academy_modal_workspaces WHERE name = ?').get('zed') as any;
    expect(row).toMatchObject({ address: 'https://zed--academy-video-web.modal.run', jobs_last4: '6789', has_deploy_token: 1 });
    expect(JSON.stringify(row)).not.toMatch(/wake-token-zed|as-zedsecret|ak-zedid/);                  // sealed in the database
    const list = (await call(onRequestGet, PERSON)).body;
    expect(list.workspaces.find((w: any) => w.id === 'zed')).toMatchObject({ source: 'stored', hasDeployToken: true, jobsLast4: '6789', addedBy: 's@x.com' });
    expect(JSON.stringify(list)).not.toMatch(/wake-token-zed|as-zedsecret|ak-zedid/);
    vi.unstubAllGlobals();
  });

  it('a stored workspace can be chosen for a job and is woken with its stored token; an empty field on replace keeps the old token', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
    await call(onRequestPost, SUPER, form);
    const wide = await withWorkspaces(env as any, h.db);
    expect(cleanAccount(wide, 'zed')).toEqual({ account: 'zed' });
    expect(cleanAccount(env as any, 'zed')).toHaveProperty('error');                                  // not known without the stored list
    expect(kickConfigs(wide as any).find(k => k.url.includes('zed--'))).toMatchObject({ token: 'wake-token-zed-0123456789', slot: 3 });
    const again = await call(onRequestPost, SUPER, { action: 'save', name: 'zed', modalTokenId: 'ak-newid', modalTokenSecret: 'as-newsecret' });
    expect(again.status).toBe(200); expect(again.body.replaced).toBe(true);
    const open = (await import('../../functions/api/admin/academy/_workspaceVault')).openWorkspaces;
    expect((await open(h.db, MASTER)).find(w => w.name === 'zed')!.values).toMatchObject({ MODAL_JOBS_TOKEN: 'wake-token-zed-0123456789', MODAL_TOKEN_ID: 'ak-newid' });
    vi.unstubAllGlobals();
  });

  it('a workspace set on the Pages project can still get a Modal token stored; removing a stored one forgets it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
    const r = await call(onRequestPost, SUPER, { action: 'save', name: 'adiroy12266', modalTokenId: 'ak-aid', modalTokenSecret: 'as-asecret' });
    expect(r.status).toBe(201);
    expect((await call(onRequestGet, PERSON)).body.workspaces.map((w: any) => w.id)).toEqual(['satyamraj620', 'adiroy12266']);   // not listed twice
    expect((await call(onRequestPost, PERSON, { action: 'delete', name: 'adiroy12266' })).status).toBe(403);
    expect((await call(onRequestPost, SUPER, { action: 'delete', name: 'adiroy12266' })).status).toBe(200);
    expect((await call(onRequestPost, SUPER, { action: 'delete', name: 'adiroy12266' })).status).toBe(404);
    vi.unstubAllGlobals();
  });

  it('nothing is stored while the vault has no master key', async () => {
    const r = await call(onRequestPost, SUPER, form, { ...env, KEYVAULT_MASTER_KEY: '' });
    expect(r.status).toBe(503);
  });

  it('the deploy list is for the workers\' service key only, is never cached, and carries the tokens the deploy needs', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
    await call(onRequestPost, SUPER, form);
    const asGet = async (who: any) => { ctx.admin = who; ctx.db = h.db; return onRequestGet({ request: new Request('https://x.test/api?deploy=1'), env, params: {}, waitUntil: () => {} } as any); };
    expect((await asGet(SUPER)).status).toBe(403); expect((await asGet(PERSON)).status).toBe(403);
    const res = await asGet(RUNNER);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const j = await res.json() as any;
    expect(j.workspaces.find((w: any) => w.name === 'zed')).toMatchObject({ address: 'https://zed--academy-video-web.modal.run', modalTokenId: 'ak-zedid', modalTokenSecret: 'as-zedsecret' });
    expect(j.workspaces.find((w: any) => w.name === 'satyamraj620')).toMatchObject({ modalTokenId: '' });
    vi.unstubAllGlobals();
  });
});

describe('starting the deploy from the page', () => {
  const MASTER = Buffer.alloc(32, 7).toString('base64');
  const env = { KEYVAULT_MASTER_KEY: MASTER, MODAL_JOBS_URL: 'https://satyamraj620--academy-video-web.modal.run/kick', MODAL_JOBS_TOKEN: 'secret-one' };
  const SUPER = { role: 'superadmin', email: 's@x.com', permissions: ['academy'] }, PERSON = { role: 'admin', email: 'a@x.com', permissions: ['academy'] }, RUNNER = { role: 'service', email: 'runner', permissions: [] };
  const GH = 'github_pat_' + 'A1b2C3d4'.repeat(6);
  let h: ReturnType<typeof freshDb>, gh: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    h = freshDb();
    gh = vi.fn(async (u: any, init?: any) => {
      const url = String(u);
      if (url.includes('/dispatches')) return new Response(null, { status: 204 });
      if (url.includes('/runs')) return new Response(JSON.stringify({ workflow_runs: [{ status: 'in_progress', conclusion: null, created_at: '2026-12-16T09:00:00Z', html_url: 'https://github.com/x/y/actions/runs/1', event: 'workflow_dispatch' }] }), { status: 200 });
      if (url.includes('/actions/workflows/')) return new Response('{}', { status: 200 });
      return new Response(JSON.stringify({ sha: 'a'.repeat(40), account: 'zed' }), { status: 200 });       // a worker's /version
    });
    vi.stubGlobal('fetch', gh);
  });
  const call = async (fn: any, who: any, body?: unknown) => {
    ctx.admin = who; ctx.db = h.db;
    const r = await fn({ request: new Request('https://x.test/api', { method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body) }), env, params: {}, waitUntil: () => {} });
    return { status: r.status, text: await r.clone().text(), body: await r.json() as any };
  };
  const form = { action: 'save', name: 'zed', address: 'https://zed--academy-video-web.modal.run', jobsToken: 'wake-token-zed-0123456789', modalTokenId: 'ak-zedid', modalTokenSecret: 'as-zedsecret' };

  it('a GitHub token looks like one, and an odd paste is refused without being repeated', () => {
    expect(checkGithubToken(` ${GH}\n`)).toEqual({ ok: true, token: GH });
    for (const bad of ['', 'not a token', 'ghp_short']) { const r = checkGithubToken(bad) as any; expect(r.ok).toBe(false); expect(JSON.stringify(r)).not.toContain('not a token'); }
  });
  it('only a superadmin stores it, it is tested against GitHub first, stored sealed, and never shown again', async () => {
    expect((await call(onRequestPost, PERSON, { action: 'save-github', token: GH })).status).toBe(403);
    gh.mockImplementationOnce(async () => new Response('{}', { status: 404 }));
    expect((await call(onRequestPost, SUPER, { action: 'save-github', token: GH })).status).toBe(400);            // GitHub cannot see the workflow
    expect((await call(onRequestGet, SUPER)).body.deploy.configured).toBe(false);
    const ok = await call(onRequestPost, SUPER, { action: 'save-github', token: GH });
    expect(ok.status).toBe(200); expect(ok.text).not.toContain(GH);
    const row = h.sqlite.prepare("SELECT * FROM academy_modal_workspaces WHERE name = '__github__'").get() as any;
    expect(JSON.stringify(row)).not.toContain(GH.slice(-12));
    const list = await call(onRequestGet, PERSON);
    expect(list.body.deploy).toMatchObject({ configured: true, last4: GH.slice(-4), repo: 'satyamraj2101/academy' });
    expect(list.text).not.toContain(GH);
    expect(list.body.workspaces.map((w: any) => w.id)).not.toContain('__github__');                               // not a workspace
  });
  it('saving a workspace with its Modal token starts the deploy at once when a GitHub token is stored', async () => {
    await call(onRequestPost, SUPER, { action: 'save-github', token: GH });
    gh.mockClear();
    const r = await call(onRequestPost, SUPER, form);
    expect(r.body.deploy).toMatchObject({ started: true }); expect(r.body.note).toMatch(/deploy to this workspace was started/);
    const d = gh.mock.calls.find(c => String(c[0]).includes('/dispatches'))!;
    expect(d[1].headers.Authorization).toBe(`Bearer ${GH}`); expect(JSON.parse(d[1].body)).toEqual({ ref: 'main' });
    expect(r.text).not.toContain(GH);
    // without a Modal token there is nothing to deploy with
    gh.mockClear();
    const noTok = await call(onRequestPost, SUPER, { ...form, name: 'zed2', address: 'https://zed2--academy-video-web.modal.run', modalTokenId: '', modalTokenSecret: '' });
    expect(gh.mock.calls.some(c => String(c[0]).includes('/dispatches'))).toBe(false); expect(noTok.body.note).toMatch(/Add a Modal token/);
  });
  it('without a GitHub token the save still works and says the deploy waits for the daily check', async () => {
    const r = await call(onRequestPost, SUPER, form);
    expect(r.status).toBe(201); expect(r.body.deploy).toBeNull(); expect(r.body.note).toMatch(/daily check/);
  });
  it('a person can start the deploy and read its newest run; a worker key cannot; nothing is started without a stored token', async () => {
    expect((await call(onRequestPost, PERSON, { action: 'deploy' })).status).toBe(409);
    await call(onRequestPost, SUPER, { action: 'save-github', token: GH });
    expect((await call(onRequestPost, RUNNER, { action: 'deploy' })).status).toBe(403);
    expect((await call(onRequestPost, PERSON, { action: 'deploy' })).status).toBe(202);
    const s = await call(onRequestPost, PERSON, { action: 'deploy-status' });
    expect(s.body.run).toMatchObject({ status: 'in_progress', url: 'https://github.com/x/y/actions/runs/1' });
  });
  it('a refused dispatch is reported in plain words', async () => {
    await call(onRequestPost, SUPER, { action: 'save-github', token: GH });
    gh.mockImplementation(async (u: any) => String(u).includes('/dispatches') ? new Response('{}', { status: 403 }) : new Response('{}', { status: 200 }));
    const r = await call(onRequestPost, PERSON, { action: 'deploy' });
    expect(r.status).toBe(502); expect(r.body.message).toMatch(/Actions: Read and write/);
  });
});

describe('real Modal spend and credit left', () => {
  const NOW = new Date('2026-12-16T10:00:00Z').getTime();
  const ok = (over: any = {}) => ({ status: 'ok', message: '', periodStart: '2026-12-01', apps: { 'academy-video': 3.32, 'academy-studio-tts': 2.63, 'academy-studio-tts-lang': 0.003, 'academy-llm': 1.29, 'env-names-probe': 0.000005 }, lastInterval: '2026-12-16T09:00:00', ...over });
  it('groups apps into video, voice, script model and other', () => {
    expect(['academy-video', 'academy-studio-tts', 'academy-studio-tts-lang', 'academy-llm', 'something-else'].map(appGroup)).toEqual(['video', 'voice', 'voice', 'script', 'other']);
    expect(groupSpend(ok().apps)).toMatchObject({ video: 3.32, voice: 2.63, script: 1.29, other: 0, total: 7.24 });
  });
  it('credit left is the $30 free credit minus real spend, with the split and as-of time', () => {
    const r = cleanReport(ok(), '2026-12-16T09:50:00Z') as any;
    const sp = spendFor(r, { videos: 6, perVideoUsd: 0.62 }, FREE_CREDIT_PER_WORKSPACE, NOW);
    expect(sp).toMatchObject({ source: 'modal', usd: 7.24, creditLeftUsd: 22.76, freeCreditUsd: 30, asOf: '2026-12-16T09:50:00Z', stale: false, byApp: { video: 3.32, voice: 2.63, script: 1.29 } });
    expect(spendFor(r, { videos: 6, perVideoUsd: 0.62 }, 30, NOW + 3 * 3600_000).stale).toBe(true);       // an old read is marked old
    expect(spendFor(cleanReport(ok({ apps: { 'academy-video': 99 } }), '2026-12-16T09:50:00Z') as any, { videos: 0, perVideoUsd: 0.62 }, 30, NOW).creditLeftUsd).toBe(0);   // never below zero
  });
  it('falls back to the estimate, with the reason, when there is no read, the plan refused, or the read is from an earlier month', () => {
    const none = spendFor(null, { videos: 6, perVideoUsd: 0.62 }, 30, NOW);
    expect(none).toMatchObject({ source: 'estimate', usd: 3.72, creditLeftUsd: 26.28, byApp: null }); expect(none.note).toMatch(/No Modal token/);
    const refused = spendFor(cleanReport({ status: 'refused', message: 'Modal does not give the billing report to this plan.' }, '2026-12-16T09:50:00Z') as any, { videos: 2, perVideoUsd: 0.62 }, 30, NOW);
    expect(refused).toMatchObject({ source: 'estimate', usd: 1.24 }); expect(refused.note).toMatch(/does not give the billing report/);
    expect(spendFor(cleanReport(ok({ periodStart: '2026-11-01' }), '2026-12-02T00:00:00Z') as any, { videos: 1, perVideoUsd: 0.62 }, 30, NOW)).toMatchObject({ source: 'estimate' });
  });
  it('a posted report is checked: unknown status refused, junk amounts dropped, long text cut', () => {
    expect(cleanReport({ status: 'weird' })).toHaveProperty('error');
    const r = cleanReport({ status: 'ok', message: 'x'.repeat(900), periodStart: 'nope', apps: { a: 1, b: -5, c: 'x', d: 1e9 }, lastInterval: 'bad' }, 'now') as any;
    expect(r.apps).toEqual({ a: 1 }); expect(r.message.length).toBe(300); expect(r.periodStart).toBe(''); expect(r.lastInterval).toBeNull();
  });
});

describe('the spend endpoint', () => {
  const MASTER = Buffer.alloc(32, 7).toString('base64');
  const env = { KEYVAULT_MASTER_KEY: MASTER, MODAL_JOBS_URL: 'https://satyamraj620--academy-video-web.modal.run/kick', MODAL_JOBS_TOKEN: 'secret-one', MODAL_JOBS_URL_2: 'https://adiroy12266--academy-video-web.modal.run/kick', MODAL_JOBS_TOKEN_2: 'secret-two' };
  const PERSON = { role: 'admin', email: 'a@x.com', permissions: ['academy'] }, SUPER = { role: 'superadmin', email: 's@x.com', permissions: ['academy'] }, RUNNER = { role: 'service', email: 'runner', permissions: [] };
  const GH = 'github_pat_' + 'A1b2C3d4'.repeat(6);
  let h: ReturnType<typeof freshDb>, gh: ReturnType<typeof vi.fn>;
  const month = new Date().toISOString().slice(0, 7);
  beforeEach(() => { h = freshDb(); gh = vi.fn(async () => new Response('{}', { status: 200 })); vi.stubGlobal('fetch', gh); });
  const call = async (fn: any, who: any, body?: unknown) => {
    ctx.admin = who; ctx.db = h.db;
    const r = await fn({ request: new Request('https://x.test/api', { method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body) }), env, params: {}, waitUntil: () => {} });
    return { status: r.status, text: await r.clone().text(), body: await r.json() as any };
  };
  const report = (over: any = {}) => ({ status: 'ok', message: '', periodStart: `${month}-01`, apps: { 'academy-video': 3.32, 'academy-studio-tts': 2.63, 'academy-llm': 1.29 }, lastInterval: `${month}-15T09:00:00`, ...over });

  it('only the workers\' key may post a read, for a known workspace; the tab then shows Modal\'s figure and the other workspace stays an estimate at $30', async () => {
    expect((await call(onRequestPost, SUPER, { action: 'billing-report', name: 'satyamraj620', report: report() })).status).toBe(403);
    expect((await call(onRequestPost, RUNNER, { action: 'billing-report', name: 'nobody', report: report() })).status).toBe(404);
    expect((await call(onRequestPost, RUNNER, { action: 'billing-report', name: 'satyamraj620', report: { status: 'bad' } })).status).toBe(400);
    expect((await call(onRequestPost, RUNNER, { action: 'billing-report', name: 'satyamraj620', report: report() })).status).toBe(200);
    const list = (await call(onRequestGet, PERSON)).body.workspaces;
    const a = list.find((w: any) => w.id === 'satyamraj620'), b = list.find((w: any) => w.id === 'adiroy12266');
    expect(a.spend).toMatchObject({ source: 'modal', usd: 7.24, creditLeftUsd: 22.76, freeCreditUsd: 30, byApp: { video: 3.32, voice: 2.63, script: 1.29, other: 0 } });
    expect(a.creditLeftUsd).toBe(22.76); expect(a.freeCreditUsd).toBe(30);
    expect(b.spend).toMatchObject({ source: 'estimate', freeCreditUsd: 30 }); expect(b.spend.note).toMatch(/No Modal token/);
    // a newer read replaces the old one
    await call(onRequestPost, RUNNER, { action: 'billing-report', name: 'satyamraj620', report: report({ apps: { 'academy-video': 4 } }) });
    expect((await call(onRequestGet, PERSON)).body.workspaces.find((w: any) => w.id === 'satyamraj620').spend.usd).toBe(4);
  });
  it('a refused plan is shown in plain words and falls back to the estimate', async () => {
    await call(onRequestPost, RUNNER, { action: 'billing-report', name: 'adiroy12266', report: { status: 'refused', message: 'Modal does not give the billing report to this workspace\'s plan or token. Its spend stays an estimate.' } });
    const b = (await call(onRequestGet, PERSON)).body.workspaces.find((w: any) => w.id === 'adiroy12266');
    expect(b.spend.source).toBe('estimate'); expect(b.spend.note).toMatch(/plan or token/);
  });
  it('a person can ask for a fresh read: nothing starts without a GitHub token or while a read is running; otherwise the billing workflow is started', async () => {
    expect((await call(onRequestPost, PERSON, { action: 'billing-refresh' })).status).toBe(409);
    gh.mockImplementation(async () => new Response('{}', { status: 200 }));
    await call(onRequestPost, SUPER, { action: 'save-github', token: GH });
    expect((await call(onRequestPost, RUNNER, { action: 'billing-refresh' })).status).toBe(403);
    gh.mockClear();
    gh.mockImplementation(async (u: any) => String(u).includes('/runs') ? new Response(JSON.stringify({ workflow_runs: [{ status: 'in_progress', conclusion: null, created_at: 'x', html_url: 'u', event: 'schedule' }] }), { status: 200 }) : new Response(null, { status: 204 }));
    const running = await call(onRequestPost, PERSON, { action: 'billing-refresh' });
    expect(running.body).toMatchObject({ started: false, running: true }); expect(gh.mock.calls.some(c => String(c[0]).includes('/dispatches'))).toBe(false);
    gh.mockClear();
    gh.mockImplementation(async (u: any) => String(u).includes('/runs') ? new Response(JSON.stringify({ workflow_runs: [{ status: 'completed', conclusion: 'success', created_at: 'x', html_url: 'u', event: 'schedule' }] }), { status: 200 }) : new Response(null, { status: 204 }));
    const fresh = await call(onRequestPost, PERSON, { action: 'billing-refresh' });
    expect(fresh.status).toBe(202); expect(fresh.body.started).toBe(true);
    expect(gh.mock.calls.some(c => String(c[0]).includes('/workflows/modal-billing.yml/dispatches'))).toBe(true);
    expect(fresh.text).not.toContain(GH);
  });
});

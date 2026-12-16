import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { accountIdOf, kickConfigs } from './_videoEdit';
import { GPUS_PER_VIDEO, MODAL_GPU_LIMIT, RENDER } from './_aiEngine';
import { MAX_WORKSPACES, baseOf, freeCredit, probeWorker, unassignedVideos, workspaceStats, type JobRow } from './_aiWorkspaces';
import { masterKeyProblem } from './_keyVault';
import { GITHUB_ROW, deleteWorkspace, githubMeta, githubToken, openWorkspaces, saveWorkspace, validateWorkspaceInput, withWorkspaces, workspaceMetas } from './_workspaceVault';
import { BILLING_WORKFLOW, checkGithubToken, deployRepo, dispatchDeploy, latestDeployRun, testGithubToken } from './_githubDeploy';
import { cleanReport, spendFor, type Billing } from './_modalBilling';

interface Env { DB?: D1Database; KEYVAULT_MASTER_KEY?: string; [more: string]: unknown }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

async function loadBillings(db: D1Database): Promise<Record<string, Billing>> {
  try {
    const { results } = await db.prepare('SELECT name, status, message, period_start, apps, last_interval, fetched_at FROM academy_modal_billing').all();
    const out: Record<string, Billing> = {};
    for (const r of (results || []) as any[]) { let apps = {}; try { apps = JSON.parse(r.apps || '{}'); } catch { /* damaged: no spend */ } out[r.name] = { status: r.status, message: r.message || '', periodStart: r.period_start || '', apps, lastInterval: r.last_interval, fetchedAt: r.fetched_at }; }
    return out;
  } catch { return {}; }                       // a database without the table: nothing read yet
}

// GET  /ai-workspaces               every Modal workspace the site can wake, with what the database knows (no network call to the workers)
// GET  /ai-workspaces?deploy=1      (workers' service key only) the workspaces with their deploy tokens opened, for the automatic deploy. Never cached, never for a browser.
// POST /ai-workspaces { action: 'probe', id }    asks that worker for its version
// POST /ai-workspaces { action: 'wake', id }     wakes that worker now (the site holds its token; the browser never sees it)
// POST /ai-workspaces { action: 'save', name, address, jobsToken, modalTokenId, modalTokenSecret }   superadmin: add a workspace or replace its tokens (empty keeps what is stored)
// POST /ai-workspaces { action: 'delete', name }  superadmin: forget a stored workspace
// POST /ai-workspaces { action: 'save-github', token }   superadmin: the one GitHub token that may start the deploy workflow (stored sealed; tested once)
// POST /ai-workspaces { action: 'billing-report', name, report }   (workers' service key only) the spend the billing workflow read from Modal for one workspace
// POST /ai-workspaces { action: 'billing-refresh' }  a person asks for a fresh spend read now (starts the billing workflow; nothing starts while one is running)
// POST /ai-workspaces { action: 'deploy' }        a person starts the deploy now;  { action: 'deploy-status' } the newest run of it
// Tokens are sealed with the key vault's master key and are never put in a response, a log or an audit entry.
export const onRequestGet: PagesFunction<Env> = async ({ request, env: rawEnv }) => {
  const auth = await verifyAdminRequest(request, rawEnv);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  const p = new URL(request.url).searchParams;
  const env = await withWorkspaces(rawEnv, db);

  if (p.get('deploy') === '1') {
    if (admin.role !== 'service') return errorResponse('Forbidden — workers only', 403);
    const stored = await openWorkspaces(db, rawEnv.KEYVAULT_MASTER_KEY);
    const list = kickConfigs(env as any).map(k => { const id = accountIdOf(k.url); const s = stored.find(w => w.name === id); return { name: id, address: baseOf(k.url), modalTokenId: s?.values.MODAL_TOKEN_ID || '', modalTokenSecret: s?.values.MODAL_TOKEN_SECRET || '', jobsToken: k.token }; });
    return new Response(JSON.stringify({ workspaces: list }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);

  const monthStart = new Date(); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
  const since = new Date(monthStart.getTime() - 35 * 86_400_000).toISOString();
  const { results } = await db.prepare(
    `SELECT j.id, j.type, j.status, j.payload, j.error, j.started_at, j.finished_at, l.title AS lesson_title
     FROM academy_ai_jobs j LEFT JOIN academy_lessons l ON l.id = json_extract(j.payload, '$.lessonId')
     WHERE j.status = 'running' OR j.finished_at >= ? ORDER BY COALESCE(j.finished_at, j.started_at) DESC LIMIT 1500`).bind(since).all();
  const jobs = (results || []) as unknown as JobRow[];
  const metas = await workspaceMetas(db);
  const billings = await loadBillings(db);
  const fromPagesIds = new Set(kickConfigs(rawEnv as any).map(k => accountIdOf(k.url)));
  const ids: string[] = [];
  const workspaces = kickConfigs(env as any).map(k => ({ id: accountIdOf(k.url), slot: k.slot, address: baseOf(k.url) })).filter(w => w.id && !ids.includes(w.id) && ids.push(w.id));
  const free = freeCredit(env as any);
  return corsResponse({
    workspaces: workspaces.map(w => {
      const s = workspaceStats(w.id, jobs), m = metas.find(x => x.name === w.id);
      const spend = spendFor(billings[w.id] || null, { videos: s.videosThisMonth, perVideoUsd: RENDER.usd }, free);
      return { ...w, ...s, creditUsedUsd: spend.usd, freeCreditUsd: free, creditLeftUsd: spend.creditLeftUsd, spend,
        source: fromPagesIds.has(w.id) ? 'site' : 'stored', hasDeployToken: !!m?.hasDeployToken, jobsLast4: m?.jobsLast4 || '', addedBy: m?.addedBy || null, addedAt: m?.addedAt || null };
    }),
    unassignedVideos: unassignedVideos(jobs, ids),
    freeCreditUsd: free, gpuLimit: MODAL_GPU_LIMIT, gpusPerVideo: GPUS_PER_VIDEO, perVideoUsd: RENDER.usd, videosAtOnceEach: RENDER.parallelPerWorkspace,
    room: ids.length < MAX_WORKSPACES, maxWorkspaces: MAX_WORKSPACES,
    vault: { ready: !masterKeyProblem(rawEnv.KEYVAULT_MASTER_KEY), problem: masterKeyProblem(rawEnv.KEYVAULT_MASTER_KEY) },
    canAdd: admin.role === 'superadmin',
    deploy: { ...(await githubMeta(db)), repo: deployRepo(rawEnv) },
  });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env: rawEnv }) => {
  const auth = await verifyAdminRequest(request, rawEnv);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const env = await withWorkspaces(rawEnv, db);
  const cfg = () => kickConfigs(env as any).find(k => accountIdOf(k.url) === String(body?.id || '').toLowerCase());

  if (body?.action === 'probe') {
    const k = cfg(); if (!k) return errorResponse('Unknown workspace', 404);
    return corsResponse({ id: accountIdOf(k.url), probe: await probeWorker(k.url) });
  }
  if (body?.action === 'wake') {
    const k = cfg(); if (!k) return errorResponse('Unknown workspace', 404);
    if (admin.role === 'service') return errorResponse('Only a person can wake a worker from this page.', 403);
    let ok = false, status = 0;
    try { const r = await fetch(k.url, { method: 'POST', headers: { Authorization: `Bearer ${k.token}` }, signal: AbortSignal.timeout(20_000) }); status = r.status; ok = r.ok; } catch { /* unreachable */ }
    await logAdminAction(db, admin.email, 'academy.modal_workspace.wake', 'modal_workspace', accountIdOf(k.url), { ok, status }, request);
    return corsResponse({ id: accountIdOf(k.url), started: ok, message: ok ? 'The worker was woken. It looks for jobs and goes back to sleep when there are none.' : status === 401 ? 'The worker refused the token. The wake token stored here and the one in the workspace do not match.' : 'The worker did not answer. Test it first to see why.' });
  }

  if (body?.action === 'billing-report') {
    if (admin.role !== 'service') return errorResponse('Forbidden — workers only', 403);
    const name = String(body?.name || '').toLowerCase();
    if (!kickConfigs(env as any).some(k => accountIdOf(k.url) === name)) return errorResponse('Unknown workspace', 404);
    const rep = cleanReport(body?.report);
    if ('error' in rep) return errorResponse(rep.error, 400);
    await db.prepare('INSERT INTO academy_modal_billing (name, status, message, period_start, apps, last_interval, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(name) DO UPDATE SET status = excluded.status, message = excluded.message, period_start = excluded.period_start, apps = excluded.apps, last_interval = excluded.last_interval, fetched_at = excluded.fetched_at')
      .bind(name, rep.status, rep.message, rep.periodStart, JSON.stringify(rep.apps), rep.lastInterval, rep.fetchedAt).run();
    return corsResponse({ ok: true });
  }
  if (body?.action === 'billing-refresh') {
    if (admin.role === 'service') return errorResponse('Only a person can ask for a spend read from this page.', 403);
    const token = await githubToken(db, rawEnv.KEYVAULT_MASTER_KEY);
    if (!token) return errorResponse('No GitHub token is stored, so a fresh read cannot be started from here. The spend is read every hour anyway.', 409);
    const run = await latestDeployRun(token, deployRepo(rawEnv), fetch, BILLING_WORKFLOW);
    if (run && run.status !== 'completed') return corsResponse({ started: false, running: true, message: 'A spend read is already running.' }, 202);
    const r = await dispatchDeploy(token, deployRepo(rawEnv), fetch, BILLING_WORKFLOW);
    return corsResponse({ started: r.ok, running: r.ok, message: r.message }, r.ok ? 202 : 502);
  }
  if (body?.action === 'deploy' || body?.action === 'deploy-status') {
    if (admin.role === 'service') return errorResponse('Only a person can start a deploy from this page.', 403);
    const token = await githubToken(db, rawEnv.KEYVAULT_MASTER_KEY);
    if (!token) return errorResponse('No GitHub token is stored, so the deploy cannot be started from here. A superadmin adds one under "Automatic deploys".', 409);
    if (body.action === 'deploy-status') return corsResponse({ run: await latestDeployRun(token, deployRepo(rawEnv)) });
    const r = await dispatchDeploy(token, deployRepo(rawEnv));
    await logAdminAction(db, admin.email, 'academy.modal_workspace.deploy', 'modal_workspace', '', { ok: r.ok }, request);
    return corsResponse({ started: r.ok, message: r.message }, r.ok ? 202 : 502);
  }
  if (body?.action === 'save-github') {
    if (admin.role !== 'superadmin') return errorResponse('Only a superadmin can store the GitHub token.', 403);
    const problem = masterKeyProblem(rawEnv.KEYVAULT_MASTER_KEY);
    if (problem) return errorResponse(problem, 503);
    const t = checkGithubToken(body?.token);
    if ('error' in t) return errorResponse(t.error, 400);
    const test = await testGithubToken(t.token, deployRepo(rawEnv));
    if (!test.ok) return errorResponse(test.message, 400);
    await saveWorkspace(db, String(rawEnv.KEYVAULT_MASTER_KEY), { name: GITHUB_ROW, address: '', values: { GITHUB_TOKEN: t.token }, by: admin.email, now: new Date().toISOString() });
    await logAdminAction(db, admin.email, 'academy.modal_workspace.github_token', 'modal_workspace', '', {}, request);
    return corsResponse({ ok: true, message: test.message });
  }

  if (body?.action === 'save' || body?.action === 'delete') {
    if (admin.role !== 'superadmin') return errorResponse('Only a superadmin can add, replace or remove a workspace.', 403);
    const problem = masterKeyProblem(rawEnv.KEYVAULT_MASTER_KEY);
    if (problem) return errorResponse(problem, 503);
    const name = String(body?.name || '').trim().toLowerCase();
    if (body.action === 'delete') {
      if (!(await deleteWorkspace(db, name))) return errorResponse('That workspace is not stored here. A workspace set on the Pages project is removed there.', 404);
      await logAdminAction(db, admin.email, 'academy.modal_workspace.delete', 'modal_workspace', name, {}, request);
      return corsResponse({ ok: true, note: 'Forgotten. Jobs are no longer sent to it, and the Modal tokens stored for it are deleted. The apps in that Modal workspace keep running until its owner removes them.' });
    }
    const stored = await openWorkspaces(db, rawEnv.KEYVAULT_MASTER_KEY);
    const fromPages = kickConfigs(rawEnv as any).some(k => accountIdOf(k.url) === name);
    const v = validateWorkspaceInput(body, stored.find(w => w.name === name) || null, fromPages);
    if ('error' in v) return errorResponse(v.error, 400);
    const isNew = !fromPages && !stored.some(w => w.name === v.name) && !kickConfigs(env as any).some(k => accountIdOf(k.url) === v.name);
    if (isNew && kickConfigs(env as any).length >= MAX_WORKSPACES) return errorResponse(`The site can wake at most ${MAX_WORKSPACES} workspaces. Remove one first.`, 409);
    const r = await saveWorkspace(db, String(rawEnv.KEYVAULT_MASTER_KEY), { name: v.name, address: v.address, values: v.values, by: admin.email, now: new Date().toISOString() });
    await logAdminAction(db, admin.email, r.replaced ? 'academy.modal_workspace.replace' : 'academy.modal_workspace.add', 'modal_workspace', v.name, { address: v.address, deployToken: !!(v.values.MODAL_TOKEN_ID && v.values.MODAL_TOKEN_SECRET) }, request);
    const now = await withWorkspaces(rawEnv, db);
    const k = kickConfigs(now as any).find(x => accountIdOf(x.url) === v.name);
    let deploy: { started: boolean; message: string } | null = null;
    if (v.values.MODAL_TOKEN_ID && v.values.MODAL_TOKEN_SECRET) {
      const gh = await githubToken(db, rawEnv.KEYVAULT_MASTER_KEY);
      if (gh) { const d = await dispatchDeploy(gh, deployRepo(rawEnv)); deploy = { started: d.ok, message: d.message }; }
    }
    const note = !v.values.MODAL_TOKEN_ID ? 'Stored. Add a Modal token to let the site deploy the worker here.'
      : deploy?.started ? 'Stored. The deploy to this workspace was started; its progress shows under "Automatic deploys".'
      : deploy ? `Stored, but the deploy could not be started: ${deploy.message}`
      : 'Stored. No GitHub token is stored yet, so the deploy waits for the daily check. Store one under "Automatic deploys" to deploy at once.';
    return corsResponse({ ok: true, replaced: r.replaced, probe: k ? await probeWorker(k.url) : null, deploy, note }, r.replaced ? 200 : 201);
  }
  return errorResponse('Unknown action', 400);
};

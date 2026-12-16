import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { accountIdOf, kickConfigs } from './_videoEdit';
import { GPUS_PER_VIDEO, MODAL_GPU_LIMIT, RENDER } from './_aiEngine';
import { baseOf, checkNewWorkspace, freeCredit, nextSettingNames, probeWorker, unassignedVideos, workspaceStats, type JobRow } from './_aiWorkspaces';

interface Env { DB?: D1Database; [more: string]: unknown }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

// GET  /ai-workspaces                          every Modal workspace the site can wake, with what the database knows (no network call to the workers)
// POST /ai-workspaces { action: 'probe', id }  asks that worker for its version (the page does this for every row, so rows fill in one by one)
// POST /ai-workspaces { action: 'wake', id }   wakes that worker now (the site holds its token; the browser never sees it)
// POST /ai-workspaces { action: 'check-new', name, address }   checks a workspace someone is about to add; it saves nothing and takes no token
// Tokens are never read into a response. Storing a new workspace's token is done with the Pages secrets (see the setup steps the page shows).
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);

  const cfgs = kickConfigs(env as any);
  const monthStart = new Date(); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
  const since = new Date(monthStart.getTime() - 35 * 86_400_000).toISOString();
  const { results } = await db.prepare(
    `SELECT j.id, j.type, j.status, j.payload, j.error, j.started_at, j.finished_at, l.title AS lesson_title
     FROM academy_ai_jobs j LEFT JOIN academy_lessons l ON l.id = json_extract(j.payload, '$.lessonId')
     WHERE j.status = 'running' OR j.finished_at >= ? ORDER BY COALESCE(j.finished_at, j.started_at) DESC LIMIT 1500`).bind(since).all();
  const jobs = (results || []) as unknown as JobRow[];
  const ids: string[] = [];
  const workspaces = cfgs.map(k => ({ id: accountIdOf(k.url), slot: k.slot, address: baseOf(k.url) })).filter(w => w.id && !ids.includes(w.id) && ids.push(w.id));
  const free = freeCredit(env as any);
  return corsResponse({
    workspaces: workspaces.map(w => { const s = workspaceStats(w.id, jobs); return { ...w, ...s, freeCreditUsd: free, creditLeftUsd: Math.max(0, Math.round((free - s.creditUsedUsd) * 100) / 100) }; }),
    unassignedVideos: unassignedVideos(jobs, ids),
    freeCreditUsd: free, gpuLimit: MODAL_GPU_LIMIT, gpusPerVideo: GPUS_PER_VIDEO, perVideoUsd: RENDER.usd, videosAtOnceEach: RENDER.parallelPerWorkspace,
    next: nextSettingNames(workspaces.map(w => w.slot)),
    canAdd: admin.role === 'superadmin',
  });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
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
    return corsResponse({ id: accountIdOf(k.url), started: ok, message: ok ? 'The worker was woken. It looks for jobs and goes back to sleep when there are none.' : status === 401 ? 'The worker refused the token. The token on the site and the one in the workspace do not match.' : 'The worker did not answer. Test it first to see why.' });
  }
  if (body?.action === 'check-new') {
    if (admin.role !== 'superadmin') return errorResponse('Only a superadmin can add a workspace.', 403);
    const v = checkNewWorkspace(body?.name, body?.address);
    if ('error' in v) return errorResponse(v.error, 400);
    if (kickConfigs(env as any).some(k => accountIdOf(k.url) === v.name)) return errorResponse(`${v.name} is already connected.`, 409);
    return corsResponse({ name: v.name, address: v.address, probe: await probeWorker(v.address), next: nextSettingNames(kickConfigs(env as any).map(k => k.slot)) });
  }
  return errorResponse('Unknown action', 400);
};

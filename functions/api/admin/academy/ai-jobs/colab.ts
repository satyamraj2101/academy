import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../../middleware';
import { COLAB_ACCOUNT, COLAB_JOB_TYPES, MAX_MOVE, colabNote, moveIds, type ColabWaiting } from '../_colab';
import { kickAll } from '../_videoEdit';
import { withWorkspaces } from '../_workspaceVault';

interface Env { DB?: D1Database; [more: string]: unknown }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const TYPES = COLAB_JOB_TYPES.map(() => '?').join(',');

// GET /ai-jobs/colab   -> how many jobs wait for the Colab notebook, and since when. Read when a page opens, never polled.
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  if (!hasPermission(auth.context.admin, 'academy')) return errorResponse('Forbidden', 403);
  const { results } = await auth.context.db.prepare(`
    SELECT type, status, COUNT(*) AS n, MIN(created_at) AS oldest FROM academy_ai_jobs
    WHERE status IN ('queued', 'running') AND type IN (${TYPES}) AND json_extract(payload, '$.account') = ?
    GROUP BY type, status
  `).bind(...COLAB_JOB_TYPES, COLAB_ACCOUNT).all();
  const w: ColabWaiting = { waiting: 0, running: 0, oldest: null, byType: {} };
  for (const r of (results || []) as any[]) {
    if (r.status === 'running') { w.running += r.n; continue; }
    w.waiting += r.n;
    w.byType[r.type] = (w.byType[r.type] || 0) + r.n;
    if (r.oldest && (!w.oldest || r.oldest < w.oldest)) w.oldest = r.oldest;
  }
  return corsResponse({ ...w, note: colabNote(w) });
};

// POST /ai-jobs/colab { action: 'move-to-modal', ids? }  -> queued Colab jobs go back to Modal (any account) and Modal is woken.
// Only queued jobs move: one the notebook is running stays with it.
export const onRequestPost: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  if (body?.action !== 'move-to-modal') return errorResponse("action must be 'move-to-modal'", 400);
  const ids = moveIds(body?.ids);
  if (ids && !ids.length) return errorResponse('ids must be a list of job ids', 400);
  const only = ids ? ` AND id IN (${ids.map(() => '?').join(',')})` : '';
  const res = await db.prepare(`
    UPDATE academy_ai_jobs SET payload = json_remove(payload, '$.account')
    WHERE id IN (SELECT id FROM academy_ai_jobs WHERE status = 'queued' AND type IN (${TYPES}) AND json_extract(payload, '$.account') = ?${only} ORDER BY created_at LIMIT ${MAX_MOVE})
  `).bind(...COLAB_JOB_TYPES, COLAB_ACCOUNT, ...(ids || [])).run();
  const moved = res.meta?.changes || 0;
  if (moved) {
    await logAdminAction(db, admin.email, 'academy.ai_job.colab_to_modal', 'ai_job', ids ? ids.join(',').slice(0, 400) : 'all', { moved }, request);
    kickAll(await withWorkspaces(env as any, db) as any, waitUntil);
  }
  return corsResponse({ moved });
};

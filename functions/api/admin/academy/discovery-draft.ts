import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { cleanAccount, kickAll, withAccount } from './_videoEdit';
import { withWorkspaces } from './_workspaceVault';
import { DISCOVERY_JOB, cleanOptions, targetShape } from './_discoveryDraft';

interface Env { DB?: D1Database; MODAL_JOBS_URL?: string; MODAL_JOBS_TOKEN?: string; [more: string]: unknown }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;
const STALE_MINUTES = 45;
const j = (s: string | null) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

// GET  /discovery-draft?discoveryId=   the latest draft job of a discovery: its state, progress and, when done, the proposal
// POST /discovery-draft { id, options } start drafting the outline (a background job: it reads every document in full, so it takes minutes)
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  if (!hasPermission(auth.context.admin, 'academy')) return errorResponse('Forbidden', 403);
  const { db } = auth.context;
  const id = new URL(request.url).searchParams.get('discoveryId') || '';
  if (!ID.test(id)) return errorResponse('discoveryId is required', 400);
  const row = await db.prepare(`SELECT id, status, progress, result, error, created_at, started_at, finished_at, created_by FROM academy_ai_jobs WHERE type = ? AND json_extract(payload, '$.discoveryId') = ? ORDER BY created_at DESC LIMIT 1`).bind(DISCOVERY_JOB, id).first() as any;
  if (!row) return corsResponse({ job: null });
  return corsResponse({ job: { ...row, progress: j(row.progress), result: j(row.result) } });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  env = await withWorkspaces(env as any, db) as any;   // workspaces stored on the AI Engine page
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const id = typeof body?.id === 'string' && ID.test(body.id) ? body.id : '';
  if (!id) return errorResponse('id is required', 400);
  const d = await db.prepare('SELECT id, status, doc FROM academy_discovery WHERE id = ?').bind(id).first() as any;
  if (!d) return errorResponse('Discovery not found', 404);
  if (d.status === 'converting') return errorResponse('A course is being created from this discovery. Wait for it to finish.', 409);

  let topic = ''; try { topic = String(JSON.parse(d.doc)?.brief?.topic || '').trim(); } catch { /* damaged document */ }
  const count = await db.prepare('SELECT COUNT(*) AS n FROM academy_discovery_resources WHERE discovery_id = ?').bind(id).first() as any;
  if (!topic && !count?.n) return errorResponse('Write a topic or attach a document first, so there is something to draft from.', 409);

  // one draft at a time per discovery; a job that has been stuck for a long time is let go
  const active = await db.prepare(`SELECT id, created_at FROM academy_ai_jobs WHERE type = ? AND status IN ('queued', 'running') AND json_extract(payload, '$.discoveryId') = ?`).bind(DISCOVERY_JOB, id).first() as any;
  if (active) {
    const age = (Date.now() - new Date(active.created_at).getTime()) / 60_000;
    if (age < STALE_MINUTES) return corsResponse({ error: 'An outline is already being drafted for this discovery.', jobId: active.id }, 409);
    await db.prepare("UPDATE academy_ai_jobs SET status = 'failed', error = 'Timed out', finished_at = ? WHERE id = ?").bind(new Date().toISOString(), active.id).run();
  }

  const acct = cleanAccount(env as any, body?.account);
  if ('error' in acct) return errorResponse(acct.error, 400);
  const options = cleanOptions(body?.options);
  const jobId = crypto.randomUUID();
  await db.prepare(`INSERT INTO academy_ai_jobs (id, type, status, payload, progress, created_by, created_at) VALUES (?, ?, 'queued', ?, '{"step":"Waiting for a worker","done":0,"total":0}', ?, ?)`)
    .bind(jobId, DISCOVERY_JOB, JSON.stringify(withAccount({ discoveryId: id, options, ...(body?.analyzeOnly === true ? { analyzeOnly: true } : {}) }, acct.account)), admin.email, new Date().toISOString()).run();
  await logAdminAction(db, admin.email, 'academy.discovery.draft', 'discovery', id, { jobId, ...options, guidance: options.guidance ? 'given' : '' }, request);

  const kicked = kickAll(env as any, waitUntil, acct.account);
  return corsResponse({ jobId, started: kicked > 0, shape: targetShape(options), account: acct.account || null }, 202);
};

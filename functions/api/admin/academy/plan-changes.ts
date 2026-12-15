import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { cleanDoc } from './_discovery';
import { propose, decide, logPlan, parseJson } from './_planChangeDb';
import type { ChangeSource } from './_planChange';

interface Env { DB?: D1Database }
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;
const SOURCES = new Set<ChangeSource>(['sync-pull', 'import', 'ai', 'lesson', 'video', 'mcp']);

// GET  /plan-changes?discoveryId=   waiting changes (with their effects), recent decisions, the change log, and what is out of date
// POST /plan-changes { action: 'propose', discoveryId, source, doc, why? }   a change waits for approval; the plan is not touched
//                    { action: 'approve', id, accept?: itemIds[], reason? }  an admin writes it (or the chosen items) to the plan
//                    { action: 'reject' | 'withdraw', id, reason? }
//                    { action: 'clear-stale', id }                          somebody checked the out-of-date item and it is fine
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  if (!hasPermission(auth.context.admin, 'academy')) return errorResponse('Forbidden', 403);
  const { db } = auth.context;
  const discoveryId = new URL(request.url).searchParams.get('discoveryId') || '';
  if (!ID.test(discoveryId)) return errorResponse('discoveryId is required', 400);
  const d = await db.prepare('SELECT course_id, version FROM academy_discovery WHERE id = ?').bind(discoveryId).first() as any;
  if (!d) return errorResponse('Discovery not found', 404);

  const rows = ((await db.prepare("SELECT * FROM academy_plan_changes WHERE discovery_id = ? ORDER BY proposed_at DESC LIMIT 60").bind(discoveryId).all()).results || []) as any[];
  const shape = (r: any) => ({
    id: r.id, source: r.source, summary: r.summary, why: r.why, status: r.status, baseVersion: r.base_version, proposedBy: r.proposed_by, proposedAt: r.proposed_at,
    decidedBy: r.decided_by, decidedAt: r.decided_at, decisionReason: r.decision_reason, changes: parseJson(r.changes, []), affects: parseJson(r.affects, { lessons: [], quizzes: [], totals: {} }), applied: parseJson(r.applied, null),
  });
  const log = ((await db.prepare('SELECT id, at, actor, kind, source, summary, detail, change_id, reason, version FROM academy_plan_log WHERE discovery_id = ? ORDER BY at DESC LIMIT 100').bind(discoveryId).all()).results || []) as any[];
  const stale = d.course_id
    ? ((await db.prepare('SELECT s.id, s.lesson_id, s.kind, s.reason, s.marked_at, l.title AS lesson_title FROM academy_stale s LEFT JOIN academy_lessons l ON l.id = s.lesson_id WHERE s.course_id = ? AND s.cleared_at IS NULL ORDER BY s.marked_at DESC LIMIT 300').bind(d.course_id).all()).results || [])
    : [];
  return corsResponse({
    version: d.version,
    pending: rows.filter(r => r.status === 'pending').map(shape),
    decided: rows.filter(r => r.status !== 'pending').slice(0, 30).map(shape),
    log: log.map(l => ({ ...l, detail: parseJson(l.detail, null) })),
    stale,
  });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const actor = admin.email;

  if (body?.action === 'propose') {
    const discoveryId = typeof body.discoveryId === 'string' && ID.test(body.discoveryId) ? body.discoveryId : '';
    if (!discoveryId) return errorResponse('discoveryId is required', 400);
    const source = (SOURCES.has(body.source) ? body.source : 'mcp') as ChangeSource;
    const r = await propose(db, { discoveryId, source, after: cleanDoc(body.doc).doc, actor, why: typeof body.why === 'string' ? body.why : '' });
    if ('error' in r) return errorResponse(r.error, r.status);
    if ('nothing' in r) return corsResponse({ nothing: true });
    return corsResponse(r, r.existing ? 200 : 201);
  }

  const id = typeof body?.id === 'string' && ID.test(body.id) ? body.id : '';
  if (!id) return errorResponse('id is required', 400);

  if (body.action === 'approve' || body.action === 'reject') {
    // N2: only a person in the app decides. A service key, or an outside AI acting as a person, may propose but never approve or reject.
    if (admin.role === 'service' || request.headers.get('X-Acting-As')) return errorResponse('Plan changes are approved by a person in the admin panel, not through the connector.', 403);
    const accept = Array.isArray(body.accept) ? body.accept.filter((x: unknown): x is string => typeof x === 'string').slice(0, 500) : undefined;
    const r = await decide(db, id, body.action, actor, { reason: typeof body.reason === 'string' ? body.reason : '', accept });
    if ('error' in r) return corsResponse({ error: r.error, version: r.version }, r.status);
    await logAdminAction(db, actor, `academy.plan.${body.action}`, 'plan_change', id, { applied: r.applied, skipped: r.skipped }, request);
    return corsResponse(r);
  }

  if (body.action === 'withdraw') {
    const row = await db.prepare('SELECT discovery_id, summary, source FROM academy_plan_changes WHERE id = ?').bind(id).first() as any;
    if (!row) return errorResponse('Change not found', 404);
    const done = await db.prepare("UPDATE academy_plan_changes SET status = 'withdrawn', decided_by = ?, decided_at = ?, decision_reason = ? WHERE id = ? AND status = 'pending'").bind(actor, new Date().toISOString(), typeof body.reason === 'string' ? body.reason.slice(0, 600) : null, id).run();
    if (!done.meta?.changes) return corsResponse({ error: 'This change was already decided.' }, 409);
    await logPlan(db, { discoveryId: row.discovery_id, actor, kind: 'withdrawn', source: row.source, summary: `Withdrawn: ${row.summary}`, changeId: id });
    return corsResponse({ ok: true });
  }

  if (body.action === 'clear-stale') {
    const done = await db.prepare('UPDATE academy_stale SET cleared_at = ?, cleared_by = ? WHERE id = ? AND cleared_at IS NULL').bind(new Date().toISOString(), actor, id).run();
    return corsResponse({ ok: !!done.meta?.changes });
  }
  return errorResponse('Unknown action', 400);
};

import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, logAdminAction } from '../middleware';
import { ALLOW_PAID, getSwitches, isOn, PAUSE_ALL } from './_engineSwitches';
import { ACTIONS, ID, PAGE_MAX, cleanFilter, hasAcademy, isSuper, jobCounts, listJobs, pendingProposals, propose, runAction, type Actor, type ActionBody, type ActionName } from './_jobQueue';

interface Env { DB?: D1Database; MODAL_ALLOW_PAID?: string; [more: string]: unknown }
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();
const J = (s: unknown) => { try { return s ? JSON.parse(String(s)) : null; } catch { return null; } };

// The admin queue manager (AI engine > Queue and jobs). Admins act here; an outside AI (a service key, or a connector acting as a person) may only list and OFFER.
// GET  /job-queue?status=&type=&courseId=&q=&from=&to=&mine=1&older=1&sort=newest|next&limit=&offset=
//        the page of jobs (at most 100), the counts per status and per type over the last 30 days, the pause switches, the offers waiting for a person
// POST /job-queue { action: 'retry'|'stop'|'delay'|'next'|'release'|'delete', ids | all + filter, reason, until, olderThanDays, confirm, preview, ack... }
//        one statement per chunk of ids, each naming the status the job must still have; says how many changed and how many were skipped, and why
// POST /job-queue { action: 'propose', proposal: 'retry'|'stop', ids, reason }    an outside AI offers; nothing changes
// POST /job-queue { action: 'dismiss-proposal', id }
const actorOf = (admin: any, request: Request): Actor => ({
  email: String(admin.email), role: String(admin.role), permissions: Array.isArray(admin.permissions) ? admin.permissions : [],
  connector: admin.role === 'service' || !!request.headers.get('X-Acting-As'),
});

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { db, admin } = auth.context;
  const a = actorOf(admin, request);
  if (!hasAcademy(a)) return errorResponse('Forbidden', 403);
  const p = new URL(request.url).searchParams;
  const f = cleanFilter(p);
  const now = new Date();
  const sw = await getSwitches(db);
  const paused = { all: sw.some(s => s.key === PAUSE_ALL), allReason: sw.find(s => s.key === PAUSE_ALL)?.reason || '', courses: sw.filter(s => s.key.startsWith('pause:course:')).map(s => s.key.slice('pause:course:'.length)) };
  const [list, counts, proposals] = await Promise.all([
    listJobs(db, f, { now, email: a.email, limit: Number(p.get('limit')) || 50, offset: Number(p.get('offset')) || 0, paused }),
    jobCounts(db, f, { now, email: a.email }),
    pendingProposals(db),
  ]);
  return corsResponse({ ...list, counts, paused, proposals, now: now.toISOString(), pageMax: PAGE_MAX, me: { email: a.email, bulk: isSuper(a), person: !a.connector } });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { db, admin } = auth.context;
  const a = actorOf(admin, request);
  if (!hasAcademy(a)) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const now = new Date();

  if (body?.action === 'propose') {
    const r = await propose(db, a, { action: body.proposal, ids: body.ids, reason: body.reason }, now);
    if (r.status >= 400) return corsResponse({ error: r.error, refused: r.refused }, r.status);
    if (!r.already) await logAdminAction(db, a.email, 'academy.job_queue.propose', 'ai_jobs', r.proposalId || '', { proposal: body.proposal, ids: r.ids?.length, reason: String(body.reason || '').slice(0, 300) }, request);
    return corsResponse({ proposalId: r.proposalId, offered: r.ids?.length || 0, refused: r.refused || [], already: !!r.already, note: 'Nothing was changed. A person approves it in the AI engine panel (Queue and jobs).' }, r.status);
  }
  if (body?.action === 'dismiss-proposal') {
    if (a.connector) return errorResponse('A person dismisses an offer in the AI engine panel.', 403);
    const id = typeof body.id === 'string' && ID.test(body.id) ? body.id : '';
    const r = id ? await db.prepare("UPDATE academy_job_proposals SET status = 'dismissed', decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'").bind(a.email, now.toISOString(), id).run() : null;
    if (!r?.meta.changes) return errorResponse('That offer is not waiting any more.', 404);
    await logAdminAction(db, a.email, 'academy.job_queue.dismiss_proposal', 'ai_jobs', id, {}, request);
    return corsResponse({ ok: true });
  }
  if (!ACTIONS.includes(body?.action)) return errorResponse(`action must be one of ${[...ACTIONS, 'propose', 'dismiss-proposal'].join(', ')}`, 400);

  // approving an offer: the ids and the action are the offer's own; the person still sees the same warnings and confirms the same costs
  let b: ActionBody = body;
  let proposal: any = null;
  if (body.proposalId) {
    proposal = typeof body.proposalId === 'string' && ID.test(body.proposalId) ? await db.prepare("SELECT id, action, job_ids, reason FROM academy_job_proposals WHERE id = ? AND status = 'pending'").bind(body.proposalId).first() : null;
    if (!proposal) return errorResponse('That offer is not waiting any more.', 404);
    b = { ...body, action: proposal.action as ActionName, ids: J(proposal.job_ids) || [], all: false, reason: body.reason || proposal.reason };
  }
  const allowPaid = (env as any)?.MODAL_ALLOW_PAID === '1' || await isOn(db, ALLOW_PAID);
  const r = await runAction(db, a, b, { now, allowPaid, budgetEnv: env as Record<string, unknown> });
  if (!r.preview && (r.changed > 0 || r.action === 'delete') && r.status === 200) {
    await logAdminAction(db, a.email, `academy.job_queue.${r.action}`, 'ai_jobs', r.changedIds.length === 1 ? r.changedIds[0] : 'bulk',
      { count: r.changed, skipped: r.skipped, ids: r.changedIds.slice(0, 50), filter: r.filter || null, reason: String(b.reason || '').slice(0, 300), proposalId: proposal?.id || null, until: b.until || null, olderThanDays: b.olderThanDays || null }, request);
    if (proposal) await db.prepare("UPDATE academy_job_proposals SET status = 'approved', decided_by = ?, decided_at = ?, result = ? WHERE id = ? AND status = 'pending'").bind(a.email, now.toISOString(), JSON.stringify({ changed: r.changed, skipped: r.skipped }), proposal.id).run();
  }
  const { status, ...rest } = r;
  return corsResponse(rest, status);
};

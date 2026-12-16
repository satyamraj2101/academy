import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse } from '../../middleware';
import { addEvent } from '../_engineSwitches';
import { eventText } from '../_failures';

interface Env { DB?: D1Database }

const LEASE_SECONDS = 300;

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

// PATCH /ai-jobs/:id — runner-only progress/heartbeat/completion.
// Body: { progress?, status?: 'done'|'failed', result?, error? }. Every call extends the lease.
export const onRequestPatch: PagesFunction<Env> = async ({ request, env, params }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (admin.role !== 'service' && admin.role !== 'superadmin') return errorResponse('Forbidden — runner only', 403);

  let body: any;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  if (body.status && !['done', 'failed', 'queued'].includes(body.status)) return errorResponse("status must be 'done', 'failed' or 'queued'", 400);

  // A job that ran out of the free AI limit goes back to the queue, to start again after `runAfter` (when the limit starts again).
  if (body.status === 'queued') {
    const at = typeof body.runAfter === 'string' ? Date.parse(body.runAfter) : NaN;
    if (!Number.isFinite(at) || at < Date.now() - 60_000 || at > Date.now() + 48 * 3600_000) return errorResponse('runAfter must be a time within the next 48 hours', 400);
    // Waiting for a quota is not a failed try: the claim counted one, so give it back. Otherwise a lesson that waits out three daily limits in a big batch would be
    // given up on at its first real hiccup ("Runner lost the job 3 times").
    const back = await db.prepare("UPDATE academy_ai_jobs SET status = 'queued', run_after = ?, locked_until = NULL, error = NULL, attempts = MAX(attempts - 1, 0), progress = COALESCE(?, progress) WHERE id = ? AND status = 'running'")
      .bind(new Date(at).toISOString(), body.progress ? JSON.stringify(body.progress) : null, params.id).run();
    if (!back.meta.changes) return errorResponse('Job not found or not running', 404);
    // The free limit is shared by every job of this kind (a course of 78 lesson scripts is 78 jobs): the others wait for the same reset instead of each being claimed,
    // tried and sent back one by one. Only jobs of the same kind, only ones not already due later. A job that already says where it is (a script half written,
    // a resumed render) keeps its own progress text; only a job with none gets the waiting note.
    await db.prepare("UPDATE academy_ai_jobs SET run_after = ?, progress = COALESCE(progress, ?) WHERE status = 'queued' AND id <> ? AND type = (SELECT type FROM academy_ai_jobs WHERE id = ?) AND (run_after IS NULL OR run_after < ?)")
      .bind(new Date(at).toISOString(), JSON.stringify({ step: `Waiting for the free AI limit to start again (after ${new Date(at).toISOString().slice(0, 16).replace('T', ' ')} UTC)` }), params.id, params.id, new Date(at).toISOString()).run();
    return corsResponse({ success: true, runAfter: new Date(at).toISOString() });
  }

  const now = new Date();
  const res = await db.prepare(`
    UPDATE academy_ai_jobs SET
      progress = COALESCE(?, progress),
      status = COALESCE(?, status),
      result = COALESCE(?, result),
      error = COALESCE(?, error),
      finished_at = COALESCE(?, finished_at),
      locked_until = ?
    WHERE id = ? AND status = 'running'
  `).bind(
    body.progress ? JSON.stringify(body.progress) : null,
    body.status ?? null,
    body.result ? JSON.stringify(body.result) : null,
    body.error ? String(body.error).slice(0, 2000) : null,
    body.status ? now.toISOString() : null,
    new Date(now.getTime() + LEASE_SECONDS * 1000).toISOString(),
    params.id
  ).run();

  if (!res.meta.changes) return errorResponse('Job not found or not running', 404);
  // F9: a finished or failed job goes in the feed that tells people what happened while they were away
  if (body.status === 'done' || body.status === 'failed') {
    try {
      const j = await db.prepare('SELECT type, payload FROM academy_ai_jobs WHERE id = ?').bind(params.id).first() as any;
      const p = j ? JSON.parse(j.payload || '{}') : {};
      if (j && ['lesson_script_write', 'lesson_script_review', 'lesson_video_render'].includes(j.type)) {
        const t = p.lessonId ? ((await db.prepare('SELECT title FROM academy_lessons WHERE id = ?').bind(p.lessonId).first()) as any)?.title || 'a lesson' : 'a lesson';
        const e = eventText(j.type, body.status, t, body.error);
        await addEvent(db, { kind: body.status === 'done' ? 'job_done' : 'job_failed', level: e.level, courseId: p.courseId, lessonId: p.lessonId, jobId: String(params.id), jobType: j.type, text: e.text });
      }
    } catch { /* the feed is best effort */ }
  }
  return corsResponse({ success: true });
};

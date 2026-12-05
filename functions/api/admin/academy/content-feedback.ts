import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';

interface Env { DB?: D1Database }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;
const STATUSES = ['new', 'in_revision', 'done', 'dismissed'];

// GET /content-feedback?courseId=[&lessonId=][&status=]  -> what learners said, newest first, with the lesson and the person; plus counts per status
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  if (!hasPermission(auth.context.admin, 'academy')) return errorResponse('Forbidden', 403);
  const { db } = auth.context;
  const p = new URL(request.url).searchParams, courseId = p.get('courseId') || '', lessonId = p.get('lessonId') || '', status = p.get('status') || '';
  if (!ID.test(courseId)) return errorResponse('courseId is required', 400);
  if (lessonId && !ID.test(lessonId)) return errorResponse('Bad lessonId', 400);
  if (status && !STATUSES.includes(status)) return errorResponse('Bad status', 400);
  const where = ['f.course_id = ?'], vals: unknown[] = [courseId];
  if (lessonId) { where.push('f.lesson_id = ?'); vals.push(lessonId); }
  if (status) { where.push('f.status = ?'); vals.push(status); }
  const { results } = await db.prepare(`
    SELECT f.id, f.lesson_id, l.title AS lesson_title, f.video_id, f.chapter_id, f.video_time, f.category, f.rating, f.message, f.status, f.draft_id, f.created_at,
           COALESCE(u.full_name, 'A learner') AS user_name
    FROM academy_content_feedback f
    JOIN academy_lessons l ON l.id = f.lesson_id
    LEFT JOIN academy_users u ON u.id = f.user_id
    WHERE ${where.join(' AND ')} ORDER BY f.created_at DESC LIMIT 300
  `).bind(...vals).all();
  const { results: counts } = await db.prepare('SELECT status, COUNT(*) AS n FROM academy_content_feedback WHERE course_id = ? GROUP BY status').bind(courseId).all();
  return corsResponse({ items: results || [], counts: Object.fromEntries(((counts || []) as any[]).map(c => [c.status, c.n])) });
};

// PATCH /content-feedback { ids: [...], status }  -> triage: mark as done, dismissed, or back to new
export const onRequestPatch: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let b: any; try { b = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const ids = (Array.isArray(b?.ids) ? b.ids : []).filter((x: unknown) => typeof x === 'string' && ID.test(x)).slice(0, 100) as string[];
  if (!ids.length || !STATUSES.includes(b?.status)) return errorResponse('Send { ids: [...], status: new | in_revision | done | dismissed }', 400);
  const now = new Date().toISOString();
  await db.batch(ids.map(id => db.prepare('UPDATE academy_content_feedback SET status = ?, handled_by = ?, handled_at = ? WHERE id = ?').bind(b.status, admin.email, now, id)));
  await logAdminAction(db, admin.email, 'academy.content_feedback.triage', 'feedback', ids.join(','), { status: b.status, count: ids.length }, request);
  return corsResponse({ updated: ids.length });
};

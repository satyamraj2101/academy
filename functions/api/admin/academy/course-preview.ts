import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';

interface Env { DB?: D1Database }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;

/**
 * Which lessons of a course are free previews (A7 to A11), and which lesson would be the default: the first lesson that has a video.
 * GET  ?courseId=        the course's price, its preview lessons, and the suggested one
 * POST { courseId, lessonId, on }     switch one lesson's free preview on or off (A10)
 * POST { courseId, action: 'default' } for a course with no preview lesson, switch it on for the first lesson that has a video (A7); changes nothing when one is already set
 */
async function state(db: D1Database, courseId: string) {
  const course = await db.prepare('SELECT id, title, price_usd, price_inr FROM academy_courses WHERE id = ?').bind(courseId).first() as any;
  if (!course) return null;
  const { results } = await db.prepare(`
    SELECT l.id, l.title, l.is_preview, l.video_url, m.sort_order AS module_order, l.sort_order AS lesson_order,
      (SELECT COUNT(*) FROM academy_lesson_sections s WHERE s.lesson_id = l.id AND s.section_type IN ('interactive_video', 'video')) AS video_blocks
    FROM academy_lessons l JOIN academy_modules m ON m.id = l.module_id
    WHERE m.course_id = ? ORDER BY m.sort_order, l.sort_order`).bind(courseId).all();
  const lessons = ((results || []) as any[]).map(r => ({ id: r.id as string, title: r.title as string, preview: !!r.is_preview, hasVideo: !!String(r.video_url || '').trim() || r.video_blocks > 0 }));
  return { course: { id: course.id as string, title: course.title as string, paid: Number(course.price_usd) > 0 || Number(course.price_inr) > 0 }, lessons, previews: lessons.filter(l => l.preview), suggested: lessons.find(l => l.hasVideo) || null };
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  const courseId = new URL(request.url).searchParams.get('courseId') || '';
  if (!ID.test(courseId)) return errorResponse('courseId is required', 400);
  const s = await state(db, courseId);
  return s ? corsResponse(s) : errorResponse('Course not found', 404);
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  // Making a lesson free for the whole internet is publishing it: a person does that, never a service key (the same rule as approving a plan change).
  if (admin.role === 'service') return errorResponse('Only a person can switch a free preview on or off.', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const courseId = String(body?.courseId || '');
  if (!ID.test(courseId)) return errorResponse('courseId is required', 400);
  const s = await state(db, courseId);
  if (!s) return errorResponse('Course not found', 404);

  if (body?.action === 'default') {
    if (s.previews.length) return corsResponse({ changed: false, note: 'A free preview lesson is already set.', ...s });
    if (!s.suggested) return errorResponse('No lesson has a video yet, so there is nothing to preview. Make a video first.', 409);
    await db.prepare('UPDATE academy_lessons SET is_preview = 1 WHERE id = ?').bind(s.suggested.id).run();
    await logAdminAction(db, admin.email, 'academy.lesson.preview', 'lesson', s.suggested.id, { on: true, by: 'default' }, request);
    return corsResponse({ changed: true, note: `"${s.suggested.title}" is now the free preview.`, ...(await state(db, courseId)) });
  }

  const lessonId = String(body?.lessonId || '');
  const lesson = s.lessons.find(l => l.id === lessonId);
  if (!ID.test(lessonId) || !lesson) return errorResponse('That lesson is not in this course.', 404);
  if (typeof body?.on !== 'boolean') return errorResponse('on must be true or false', 400);
  await db.prepare('UPDATE academy_lessons SET is_preview = ? WHERE id = ?').bind(body.on ? 1 : 0, lessonId).run();
  await logAdminAction(db, admin.email, 'academy.lesson.preview', 'lesson', lessonId, { on: body.on }, request);
  const next = await state(db, courseId);
  return corsResponse({ changed: true, note: body.on ? (lesson.hasVideo ? 'Anyone can now watch this lesson without an account.' : 'Marked as a free preview, but it has no video yet. Anyone can read its text without an account.') : 'This lesson is no longer a free preview.', ...next });
};

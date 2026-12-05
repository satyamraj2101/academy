import { Env, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from './auth/middleware';
import { validateFeedback, FEEDBACK_PER_HOUR } from '../admin/academy/_videoWorkflow';

// What a learner tells us about a lesson, from the viewer. The creator reads it in the course builder and can turn it into changes.
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

// GET /academy/feedback?lessonId=  -> this learner's own feedback on the lesson (so they can see it was received)
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { db, user } = authResult.context;
  const lessonId = new URL(request.url).searchParams.get('lessonId') || '';
  if (!/^[\w-]{1,80}$/.test(lessonId)) return errorResponse('lessonId is required', 400, request);
  const { results } = await db.prepare('SELECT id, category, rating, message, video_time, chapter_id, status, created_at FROM academy_content_feedback WHERE user_id = ? AND lesson_id = ? ORDER BY created_at DESC LIMIT 20').bind(user.id, lessonId).all();
  return corsResponse({ success: true, feedback: results || [] }, 200, request);
};

// POST /academy/feedback { lessonId, category, message, rating?, videoId?, chapterId?, videoTime? }
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { user, db } = authResult.context;

  let body: unknown;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400, request); }
  const v = validateFeedback(body);
  if ('error' in v) return errorResponse(v.error, 400, request);
  const { fb } = v;

  const lesson = await db.prepare('SELECT l.id, m.course_id FROM academy_lessons l JOIN academy_modules m ON l.module_id = m.id WHERE l.id = ?').bind(fb.lessonId).first() as any;
  if (!lesson) return errorResponse('Lesson not found', 404, request);
  const enrollment = await db.prepare('SELECT id FROM academy_enrollments WHERE user_id = ? AND course_id = ? AND status = "active"').bind(user.id, lesson.course_id).first();
  if (!enrollment) return errorResponse('Not enrolled in this course', 403, request);

  // a few a day is a person helping; a flood is not
  const since = new Date(Date.now() - 3600_000).toISOString();
  const recent = await db.prepare('SELECT COUNT(*) AS n FROM academy_content_feedback WHERE user_id = ? AND created_at > ?').bind(user.id, since).first() as any;
  if ((recent?.n || 0) >= FEEDBACK_PER_HOUR) return errorResponse('Thank you. You have sent a lot of feedback this hour; please try again a little later.', 429, request);

  const id = crypto.randomUUID();
  await db.prepare('INSERT INTO academy_content_feedback (id, course_id, lesson_id, video_id, chapter_id, video_time, category, rating, message, user_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, lesson.course_id, fb.lessonId, fb.videoId || null, fb.chapterId || null, fb.videoTime, fb.category, fb.rating, fb.message, user.id, 'new', new Date().toISOString()).run();
  return corsResponse({ success: true, id }, 201, request);
};

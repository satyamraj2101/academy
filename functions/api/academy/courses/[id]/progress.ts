import { Env, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../../auth/middleware';
import { courseLessonProgress } from '../../_lessonGate';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

// GET /api/academy/courses/:id/progress -> how far along each lesson is, for the rings in the lesson list.
export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  const auth = await verifyAcademyUser(request, env);
  if ('error' in auth) return auth.error;
  const { user, db } = auth.context;
  const courseId = params.id as string;
  if (!courseId) return errorResponse('Course ID required', 400);
  const enrolled = await db.prepare('SELECT id FROM academy_enrollments WHERE user_id = ? AND course_id = ?').bind(user.id, courseId).first();
  if (!enrolled) return corsResponse({ tracking: false, lessons: {} });
  return corsResponse({ tracking: true, lessons: await courseLessonProgress(db, user.id, courseId) });
};

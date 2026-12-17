import { Env, CORS_HEADERS, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../../auth/middleware';
import { PRACTICE_POOL_SQL, isEnrolled, studentQuestion } from '../../_practice';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

/**
 * GET /api/academy/practice/:courseId/questions?ids=a,b,c
 * The questions of a "quick check" placed inside a lesson (1 to 3). Same rules as practice: approved questions of this course only, no answers
 * in the reply. The answer is checked by POST .../answer with source "quick_check".
 */
export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { user, db } = authResult.context;
  const courseId = params.courseId as string;
  if (!(await isEnrolled(db, user.id, courseId))) return errorResponse('Not enrolled in this course', 403);

  const ids = [...new Set((new URL(request.url).searchParams.get('ids') || '').split(',').map(s => s.trim()).filter(Boolean))].slice(0, 3);
  if (!ids.length) return errorResponse('ids required', 400);
  const { results } = await db.prepare(`SELECT q.id, q.question_text, q.question_type, q.options, q.concept ${PRACTICE_POOL_SQL} AND q.id IN (${ids.map(() => '?').join(',')})`).bind(courseId, ...ids).all();
  const byId = new Map((results as any[]).map(r => [r.id, r]));
  const questions = ids.map(id => byId.get(id)).filter(Boolean).map(studentQuestion);
  return new Response(JSON.stringify({ success: true, questions }), { status: 200, headers: CORS_HEADERS });
};

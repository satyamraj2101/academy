import { Env, CORS_HEADERS, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../../auth/middleware';
import { conceptKey, masteryByConcept, pickNextQuestion, PRACTICE_XP_DAILY_CAP } from '../../_mastery';
import { PRACTICE_POOL_SQL, isEnrolled, loadEvents, loadPool, practiceHistory, studentQuestion, xpToday } from '../../_practice';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

/**
 * GET /api/academy/practice/:courseId/next
 * The next practice question for this student: taken from their weakest concept, without repeating the last few. Practice is not a graded exam,
 * so nothing here touches attempts, scores or certificates. The answer is NOT in the reply; it comes back from POST .../answer after the student tries.
 */
export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { user, db } = authResult.context;
  const courseId = params.courseId as string;
  if (!(await isEnrolled(db, user.id, courseId))) return errorResponse('Not enrolled in this course', 403);

  const pool = await loadPool(db, courseId);
  const mastery = masteryByConcept(await loadEvents(db, user.id, courseId));
  const today = await xpToday(db, user.id);
  const base = { success: true, mastery, xp: { today, cap: PRACTICE_XP_DAILY_CAP }, poolSize: pool.length };
  if (!pool.length) return new Response(JSON.stringify({ ...base, question: null, reason: 'There are no practice questions for this course yet.' }), { status: 200, headers: CORS_HEADERS });

  const history = await practiceHistory(db, user.id, courseId);
  const scores = new Map(mastery.filter(m => m.score !== null).map(m => [conceptKey(m.concept), m.score as number]));
  const pick = pickNextQuestion({ pool, scores, recent: history.recent, seen: history.seen });
  const row = await db.prepare(`SELECT q.id, q.question_text, q.question_type, q.options, q.concept ${PRACTICE_POOL_SQL} AND q.id = ?`).bind(courseId, pick!.id).first() as any;
  return new Response(JSON.stringify({ ...base, question: row ? studentQuestion(row) : null }), { status: 200, headers: CORS_HEADERS });
};

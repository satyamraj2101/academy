import { Env, CORS_HEADERS, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../../auth/middleware';
import { masteryByConcept } from '../../_mastery';
import { answerPractice, isEnrolled, loadEvents } from '../../_practice';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

/**
 * POST /api/academy/practice/:courseId/answer  { questionId, answer, source?: 'practice' | 'quick_check' }
 * Instant feedback for one practice answer: right or wrong, the right answer and the explanation (only after the student has answered), the points
 * given (practice only, capped per day) and the concept's new level. No attempt, score, certificate or grade is touched.
 */
export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { user, db } = authResult.context;
  const courseId = params.courseId as string;

  let body: { questionId?: string; answer?: unknown; source?: string };
  try { body = await request.json() as typeof body; } catch { return errorResponse('Invalid JSON body', 400); }
  if (!body.questionId || typeof body.questionId !== 'string') return errorResponse('Question ID required', 400);
  if (!(await isEnrolled(db, user.id, courseId))) return errorResponse('Not enrolled in this course', 403);

  const r = await answerPractice(db, user.id, courseId, body.questionId, body.answer, body.source === 'quick_check' ? 'quick_check' : 'practice');
  if (!r.ok) return errorResponse(r.error, r.status);
  const level = masteryByConcept(await loadEvents(db, user.id, courseId)).find(m => r.concept && m.concept.toLowerCase() === r.concept.toLowerCase()) || null;
  return new Response(JSON.stringify({ success: true, correct: r.correct, correctAnswer: r.correctAnswer, explanation: r.explanation, xp: r.xp, xpToday: r.xpToday, concept: r.concept, mastery: level }), { status: 200, headers: CORS_HEADERS });
};

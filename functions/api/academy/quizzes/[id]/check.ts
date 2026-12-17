import { Env, CORS_HEADERS, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../../auth/middleware';
import { gradeQuestion, allowsInstantFeedback } from '../../_quizGrading';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

/**
 * "Check" on one question while a quiz is running: says whether the answer is right, what the right answer is, and the author's explanation if
 * there is one. Only for quizzes that allow it (not certification exams) and only inside the learner's own live session. It records
 * nothing: the score still comes from the final submit.
 */
export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { user, db } = authResult.context;
  const quizId = params.id as string;

  let body: { questionId?: string; answer?: unknown; sessionId?: string };
  try { body = await request.json() as typeof body; } catch { return errorResponse('Invalid JSON body', 400); }
  if (!body.sessionId || !body.questionId) return errorResponse('Session ID and question ID required', 400);

  const quiz = await db.prepare('SELECT course_id, is_certification_exam FROM academy_quizzes WHERE id = ?').bind(quizId).first() as any;
  if (!quiz) return errorResponse('Quiz not found', 404);
  if (!allowsInstantFeedback(quiz)) return errorResponse('This quiz shows its answers after you submit.', 403);

  const enrollment = await db.prepare("SELECT id FROM academy_enrollments WHERE user_id = ? AND course_id = ? AND status = 'active'").bind(user.id, quiz.course_id).first();
  if (!enrollment) return errorResponse('Not enrolled in this course', 403);

  const session = await db.prepare('SELECT status FROM academy_quiz_sessions WHERE id = ? AND user_id = ? AND quiz_id = ?').bind(body.sessionId, user.id, quizId).first() as any;
  if (!session || session.status !== 'in_progress') return errorResponse('Invalid session', 403);

  const q = await db.prepare('SELECT question_type, correct_answer, explanation FROM academy_quiz_questions WHERE id = ? AND quiz_id = ? AND COALESCE(practice_only, 0) = 0 AND COALESCE(approved, 1) = 1').bind(body.questionId, quizId).first() as any;
  if (!q) return errorResponse('Question not found', 404);

  // Written answers are graded by an instructor, so there is nothing to show yet.
  if (q.question_type === 'short_answer') return new Response(JSON.stringify({ success: true, pendingGrading: true }), { status: 200, headers: CORS_HEADERS });

  const { correct, correctAnswer } = gradeQuestion(q, body.answer);
  return new Response(JSON.stringify({ success: true, correct, correctAnswer, explanation: q.explanation || null }), { status: 200, headers: CORS_HEADERS });
};

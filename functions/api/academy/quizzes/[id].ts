import { Env, CORS_HEADERS, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../auth/middleware';
import { issueCertificateIfEligible, certificateOutcome } from '../../utils/certificates';
import { onQuizPassed, onCertificateIssued } from '../_gamification';
import { POINT_VALUES } from '../_courseCompletion';
import { gradeQuestion, allowsInstantFeedback } from '../_quizGrading';
import { conceptBreakdown, courseMastery, recordQuizConcepts } from '../_practice';

// The graded quiz is only the questions an author wrote and approved: AI-drafted variants (practice_only) and anything waiting for approval never count.
const GRADED_ONLY = 'AND COALESCE(practice_only, 0) = 0 AND COALESCE(approved, 1) = 1';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;

  const { user, db } = authResult.context;
  const quizId = params.id as string;

  if (!quizId) return errorResponse('Quiz ID required', 400);

  // Fetch quiz details
  const quiz = await db.prepare(`
    SELECT q.id, q.title, q.passing_score, q.max_attempts, q.time_limit_minutes, q.course_id, q.is_certification_exam
    FROM academy_quizzes q
    WHERE q.id = ?
  `).bind(quizId).first() as any;

  if (!quiz) return errorResponse('Quiz not found', 404);

  // Verify enrollment
  const enrollment = await db.prepare("SELECT id FROM academy_enrollments WHERE user_id = ? AND course_id = ? AND status = 'active'")
    .bind(user.id, quiz.course_id).first();
    
  if (!enrollment) return errorResponse('Not enrolled in this course', 403);

  // Fetch questions (DO NOT return correct_answer!)
  const { results: questions } = await db.prepare(`
    SELECT id, question_text, question_type, options, points
    FROM academy_quiz_questions
    WHERE quiz_id = ? ${GRADED_ONLY}
    ORDER BY sort_order ASC
  `).bind(quizId).all();

  const formattedQuestions = questions.map((q: any) => ({
    ...q,
    options: q.options ? JSON.parse(q.options) : []
  }));

  // Fetch past attempts
  const { results: attempts } = await db.prepare(`
    SELECT id, score, passed, attempted_at
    FROM academy_quiz_attempts
    WHERE user_id = ? AND quiz_id = ?
    ORDER BY attempted_at DESC
  `).bind(user.id, quizId).all();

  const bestScore = (attempts as any[]).reduce((m, a) => Math.max(m, Number(a.score) || 0), 0);

  const { is_certification_exam: _exam, ...quizOut } = quiz;
  return new Response(JSON.stringify({
    success: true,
    quiz: quizOut,
    // Whether "Check" may show the right answer after each question (never on certification exams).
    instantFeedback: allowsInstantFeedback(quiz),
    questions: formattedQuestions,
    attempts,
    bestScore
  }), { status: 200, headers: CORS_HEADERS });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;

  const { user, db } = authResult.context;
  const quizId = params.id as string;

  let body: { answers: Record<string, string>, sessionId: string };
  try {
    body = await request.json() as { answers: Record<string, string>, sessionId: string };
  } catch {
    return errorResponse('Invalid JSON body', 400);
  }

  if (!body.sessionId) {
    return errorResponse('Session ID required', 400);
  }

  // Fetch quiz details
  const quiz = await db.prepare('SELECT passing_score, course_id, max_attempts, time_limit_minutes, is_certification_exam FROM academy_quizzes WHERE id = ?').bind(quizId).first() as any;
  if (!quiz) return errorResponse('Quiz not found', 404);

  // Verify enrollment
  const enrollment = await db.prepare('SELECT id FROM academy_enrollments WHERE user_id = ? AND course_id = ? AND status = "active"')
    .bind(user.id, quiz.course_id).first();
  if (!enrollment) return errorResponse('Not enrolled in this course', 403);

  // Verify session and time limit
  const session = await db.prepare('SELECT id, started_at, expires_at, status FROM academy_quiz_sessions WHERE id = ? AND user_id = ? AND quiz_id = ?')
    .bind(body.sessionId, user.id, quizId).first() as any;

  if (!session) return errorResponse('Invalid session', 403);
  if (session.status !== 'in_progress') return errorResponse('Session already completed or abandoned', 403);

  const now = new Date();
  if (session.expires_at) {
    const expires = new Date(session.expires_at);
    // 60s grace period for network latency
    if (now.getTime() > expires.getTime() + 60000) {
      await db.prepare('UPDATE academy_quiz_sessions SET status = "expired" WHERE id = ?').bind(body.sessionId).run();
      return errorResponse('Time limit exceeded', 403);
    }
  }

  const timeTakenSeconds = Math.round((now.getTime() - new Date(session.started_at).getTime()) / 1000);

  const { results: questions } = await db.prepare('SELECT id, question_text, question_type, correct_answer, explanation, points, concept FROM academy_quiz_questions WHERE quiz_id = ? ' + GRADED_ONLY).bind(quizId).all();

  // Short-answer questions are instructor-graded, not auto-scored — they're
  // excluded from the auto-graded percentage until a grader awards points,
  // at which point the attempt's score/passed are recomputed (see grading.ts).
  let totalPoints = 0;
  let earnedPoints = 0;
  const attemptId = crypto.randomUUID();
  const nowIso = now.toISOString();
  const shortAnswerInserts: D1PreparedStatement[] = [];
  const review: any[] = [];
  const conceptRows: { questionId: string; concept: string | null; correct: boolean | null }[] = [];

  for (const q of questions as any[]) {
    const userAnswer = body.answers[q.id];

    totalPoints += q.points;

    if (q.question_type === 'short_answer') {
      // Earns 0 points until an instructor grades it (see grading.ts, which
      // recomputes this attempt's score/passed once points are awarded).
      shortAnswerInserts.push(db.prepare(`
        INSERT INTO academy_quiz_short_answer_submissions (id, attempt_id, question_id, user_id, quiz_id, answer_text, status, submitted_at)
        VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
      `).bind(crypto.randomUUID(), attemptId, q.id, user.id, quizId, typeof userAnswer === 'string' ? userAnswer : '', nowIso));
      review.push({ questionId: q.id, questionText: q.question_text, type: q.question_type, userAnswer, correct: null, pendingGrading: true, concept: q.concept || null });
    } else {
      // mcq, true_false and multi_select, graded by the shared rules.
      const { correct: isCorrect, correctAnswer } = gradeQuestion(q, userAnswer);
      if (isCorrect) earnedPoints += q.points;
      review.push({ questionId: q.id, questionText: q.question_text, type: q.question_type, userAnswer, correctAnswer, correct: isCorrect, explanation: q.explanation || null, concept: q.concept || null });
      conceptRows.push({ questionId: q.id, concept: q.concept || null, correct: isCorrect });
    }
  }

  const scorePercentage = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 100) : 0;
  const passed = scorePercentage >= quiz.passing_score ? 1 : 0;

  // Points are for the first pass only, so a retake to improve the score cannot be farmed.
  const earlierPass = !!(await db.prepare('SELECT 1 AS ok FROM academy_quiz_attempts WHERE user_id = ? AND quiz_id = ? AND passed = 1 LIMIT 1').bind(user.id, quizId).first());

  await db.prepare(`
    INSERT INTO academy_quiz_attempts (id, user_id, quiz_id, score, answers, passed, attempted_at, time_taken_seconds, session_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(attemptId, user.id, quizId, scorePercentage, JSON.stringify(body.answers), passed, nowIso, timeTakenSeconds, body.sessionId).run();

  if (shortAnswerInserts.length > 0) {
    await db.batch(shortAnswerInserts);
  }

  const firstPass = !!passed && !earlierPass;
  if (firstPass) {
    await onQuizPassed(db, user.id, scorePercentage);
  }

  await db.prepare('UPDATE academy_quiz_sessions SET status = "completed", completed_at = ? WHERE id = ?')
    .bind(nowIso, body.sessionId).run();

  // A passed certification exam does not grant a certificate on its own: the course's lessons must be complete too.
  // issueCertificateIfEligible re-derives that from the database, and certificateOutcome says why when it is not yet earned.
  let credentialId: string | null = null;
  let certificate: Awaited<ReturnType<typeof certificateOutcome>> | null = null;
  if (passed && quiz.is_certification_exam) {
    credentialId = await issueCertificateIfEligible(db, user.id, quiz.course_id, env.CERTIFICATE_SECRET, { quizAttemptId: attemptId });
    if (credentialId) await onCertificateIssued(db, user.id);
    certificate = await certificateOutcome(db, user.id, quiz.course_id, credentialId);
    credentialId = certificate.credentialId;
  }

  // Each answer that has a concept feeds the student's mastery of it (docs/mastery.md). A failure here must not lose the attempt that is already saved.
  let concepts: ReturnType<typeof conceptBreakdown> = [];
  try {
    await recordQuizConcepts(db, user.id, quiz.course_id, quizId, conceptRows, nowIso);
    concepts = conceptBreakdown(conceptRows, await courseMastery(db, user.id, quiz.course_id, now));
  } catch (e) { console.error('concept mastery update failed:', e); }

  const bestRow = await db.prepare('SELECT MAX(score) AS best FROM academy_quiz_attempts WHERE user_id = ? AND quiz_id = ?').bind(user.id, quizId).first() as any;
  const bestScore = Math.max(scorePercentage, Number(bestRow?.best) || 0);

  return new Response(JSON.stringify({
    success: true,
    score: scorePercentage,
    passed: !!passed,
    attemptId,
    credentialId,
    certificate,
    pointsAwarded: firstPass ? POINT_VALUES.QUIZ_PASS : 0,
    bestScore,
    concepts,
    review
  }), { status: 200, headers: CORS_HEADERS });
};

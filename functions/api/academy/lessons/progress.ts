import { Env, CORS_HEADERS, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../auth/middleware';
import { issueCertificateIfEligible, certificateOutcome } from '../../utils/certificates';
import { onLessonCompleted, onCourseCompleted, onCertificateIssued } from '../_gamification';
import { lessonGate } from '../_lessonGate';
import { courseProgress, loadCourseCounts, POINT_VALUES } from '../_courseCompletion';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;

  const { user, db } = authResult.context;

  let body: Record<string, unknown>;
  try {
    body = await request.json() as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON body', 400);
  }

  const lessonId = body.lessonId as string;
  if (!lessonId) return errorResponse('lessonId is required', 400);

  // Ensure lesson exists and get course ID
  const lessonData = await db.prepare(`
    SELECT m.course_id 
    FROM academy_lessons l
    JOIN academy_modules m ON l.module_id = m.id
    WHERE l.id = ?
  `).bind(lessonId).first() as any;

  if (!lessonData) return errorResponse('Lesson not found', 404);
  const courseId = lessonData.course_id;

  // Ensure enrolled
  const enrollment = await db.prepare('SELECT id FROM academy_enrollments WHERE user_id = ? AND course_id = ?').bind(user.id, courseId).first();
  if (!enrollment) return errorResponse('Not enrolled', 403);

  const progressId = crypto.randomUUID();
  const now = new Date().toISOString();

  // Only award lesson-completion gamification the first time this lesson is
  // completed — the upsert below runs on every call (e.g. re-navigating back
  // to an already-complete lesson), so check prior state first.
  const priorProgress = await db.prepare('SELECT completed FROM academy_lesson_progress WHERE user_id = ? AND lesson_id = ?').bind(user.id, lessonId).first() as any;
  const wasAlreadyCompleted = !!priorProgress?.completed;

  // A lesson is completed only by doing its work: every video question answered, every exercise, quiz and assignment done.
  // The player already keeps "Mark complete" locked, but the server is the one that decides.
  if (!wasAlreadyCompleted) {
    const gate = await lessonGate(db, user.id, lessonId);
    if (gate.blockers.length) {
      return new Response(JSON.stringify({ error: `This lesson is not finished yet. ${gate.blockers.map(b => b.message).join(' ')}`, blockers: gate.blockers }), { status: 409, headers: CORS_HEADERS });
    }
  }

  // Upsert progress
  await db.prepare(`
    INSERT INTO academy_lesson_progress (id, user_id, lesson_id, completed, completed_at)
    VALUES (?, ?, ?, 1, ?)
    ON CONFLICT(user_id, lesson_id) DO UPDATE SET completed = 1, completed_at = ?
  `).bind(progressId, user.id, lessonId, now, now).run();

  // Points come back in the response so the student's screen shows them only once the server has confirmed them.
  let pointsAwarded = 0;
  if (!wasAlreadyCompleted) {
    pointsAwarded += POINT_VALUES.LESSON_COMPLETE;
    await onLessonCompleted(db, user.id);
  }

  // One source of truth for "how far along": published lessons done out of published lessons (see _courseCompletion.ts).
  const progress = courseProgress(await loadCourseCounts(db, user.id, courseId));

  const enrollmentRow = await db.prepare('SELECT progress_percent FROM academy_enrollments WHERE id = ?').bind(enrollment.id).first() as any;
  const wasAlreadyDone = (enrollmentRow?.progress_percent || 0) >= 100;

  await db.prepare('UPDATE academy_enrollments SET progress_percent = ? WHERE id = ?').bind(progress.percent, enrollment.id).run();

  let credentialId: string | null = null;
  let certificate: Awaited<ReturnType<typeof certificateOutcome>> | null = null;
  if (progress.status === 'complete') {
    if (!wasAlreadyDone) {
      pointsAwarded += POINT_VALUES.COURSE_COMPLETE;
      await onCourseCompleted(db, user.id);
    }
    credentialId = await issueCertificateIfEligible(db, user.id, courseId, env.CERTIFICATE_SECRET);
    if (credentialId) {
      await onCertificateIssued(db, user.id);
    }
    certificate = await certificateOutcome(db, user.id, courseId, credentialId);
    credentialId = certificate.credentialId;
  }

  return new Response(JSON.stringify({
    success: true,
    progress_percent: progress.percent,
    lessonsDone: progress.done,
    lessonsTotal: progress.total,
    courseComplete: progress.status === 'complete',
    pointsAwarded,
    credentialId,
    certificate,
  }), { status: 200, headers: CORS_HEADERS });
};

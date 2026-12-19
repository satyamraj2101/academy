import { Env, CORS_HEADERS, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../auth/middleware';
import { getUnmetPrerequisites } from '../_prerequisites';
import { needsCertificateName, CONFIRM_NAME_ERROR } from '../../utils/certificates';
import { courseProgress } from '../_courseCompletion';
import { liveCourseSql } from '../_courseVisibility';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;

  const { user, db } = authResult.context;

  // Get user's active enrollments. Progress is derived from the lessons themselves (see _courseCompletion.ts), not read from the
  // stored percent, so the dashboard, the player and the certificate can never disagree about how far along a course is.
  const { results } = await db.prepare(`
    SELECT e.id as enrollment_id, e.progress_percent, e.enrolled_at,
            c.id as course_id, c.title, c.image_url, c.level, c.duration, c.price_usd, c.category, c.has_certification,
            (SELECT COUNT(*) FROM academy_lessons l JOIN academy_modules m ON l.module_id = m.id
              WHERE m.course_id = c.id AND l.is_published = 1 AND m.is_published = 1) AS lessons_total,
            (SELECT COUNT(*) FROM academy_lessons l JOIN academy_modules m ON l.module_id = m.id
              JOIN academy_lesson_progress p ON p.lesson_id = l.id AND p.user_id = e.user_id AND p.completed = 1
              WHERE m.course_id = c.id AND l.is_published = 1 AND m.is_published = 1) AS lessons_done
    FROM academy_enrollments e
    JOIN academy_courses c ON e.course_id = c.id
    WHERE e.user_id = ? AND e.status = 'active' AND ${liveCourseSql('c')}
    ORDER BY e.enrolled_at DESC
  `).bind(user.id).all();

  const enrollments = ((results || []) as any[]).map(r => {
    const p = courseProgress({ total: Number(r.lessons_total) || 0, done: Number(r.lessons_done) || 0 });
    return { ...r, progress_percent: p.percent, lessons_total: p.total, lessons_done: p.done, course_status: p.status, progress_label: p.label };
  });

  return new Response(JSON.stringify({
    success: true,
    enrollments
  }), { status: 200, headers: CORS_HEADERS });
};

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

  const courseId = body.courseId as string;
  if (!courseId) return errorResponse('courseId is required', 400);

  // This endpoint enrols without payment, so it only accepts published courses that are free in both currencies.
  // Paid courses are enrolled by the payment verify step and the Stripe/Razorpay webhooks after a successful payment.
  const course = await db.prepare(
    `SELECT id, price_usd, price_inr, has_certification FROM academy_courses c WHERE c.id = ? AND ${liveCourseSql('c')}`
  ).bind(courseId).first() as any;
  if (!course) return errorResponse('Course not found', 404);
  if (Number(course.price_usd || 0) > 0 || Number(course.price_inr || 0) > 0) {
    return errorResponse('This course is paid. Enrol through checkout.', 402);
  }

  const existing = await db.prepare('SELECT id FROM academy_enrollments WHERE user_id = ? AND course_id = ?').bind(user.id, courseId).first();
  if (existing) {
    return errorResponse('Already enrolled in this course', 409);
  }

  // The student confirms the name to print on their certificate before they start a course that offers one.
  if (await needsCertificateName(db, user.id, course.has_certification)) {
    return new Response(JSON.stringify({ error: CONFIRM_NAME_ERROR, code: 'confirm_name' }), { status: 409, headers: CORS_HEADERS });
  }

  const unmetHard = (await getUnmetPrerequisites(db, user.id, courseId)).filter(p => p.enforcement === 'hard');
  if (unmetHard.length > 0) {
    return errorResponse(`Complete "${unmetHard[0].title}" first before enrolling in this course.`, 403);
  }

  const enrollmentId = crypto.randomUUID();
  const now = new Date().toISOString();

  await db.prepare(`
    INSERT INTO academy_enrollments (id, user_id, course_id, enrolled_at, progress_percent, status)
    VALUES (?, ?, ?, ?, 0, 'active')
  `).bind(enrollmentId, user.id, courseId, now).run();
  
  // Increment enrollment count
  await db.prepare('UPDATE academy_courses SET enrollment_count = enrollment_count + 1 WHERE id = ?').bind(courseId).run();

  // Referral commission for PAID courses is awarded in payments/verify.ts and
  // the payment webhooks (the actual points where a purchase completes) —
  // see functions/api/academy/_referrals.ts. This endpoint only ever creates
  // enrollments directly (used for free courses, where no commission applies
  // anyway), so there is deliberately no commission logic here.

  return new Response(JSON.stringify({
    success: true,
    enrollmentId
  }), { status: 201, headers: CORS_HEADERS });
};

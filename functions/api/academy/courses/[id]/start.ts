import { Env, CORS_HEADERS, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../../auth/middleware';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;

  const courseId = params.id as string;
  if (!courseId) return errorResponse('Course ID required', 400);

  const { user, db } = authResult.context;

  // Verify enrollment
  const enrollment = await db.prepare('SELECT id FROM academy_enrollments WHERE user_id = ? AND course_id = ?').bind(user.id, courseId).first();
  if (!enrollment) {
    return errorResponse('Not enrolled in this course', 403);
  }

  // "Continue where you left off": lessons open in order, so the lesson to resume is the first published lesson that is not
  // complete yet. Unpublished lessons and modules are skipped (they used to send students to a lesson they could not see).
  const { results: lessons } = await db.prepare(`
    SELECT l.id, l.title, lp.completed
    FROM academy_lessons l
    JOIN academy_modules m ON l.module_id = m.id
    LEFT JOIN academy_lesson_progress lp ON l.id = lp.lesson_id AND lp.user_id = ?
    WHERE m.course_id = ? AND l.is_published = 1 AND m.is_published = 1
    ORDER BY m.sort_order ASC, l.sort_order ASC
  `).bind(user.id, courseId).all();

  if (!lessons || lessons.length === 0) {
    return errorResponse('Course has no lessons yet', 404);
  }

  const rows = lessons as any[];
  const at = rows.findIndex(l => !l.completed);
  const allComplete = at < 0;
  // When everything is done there is nothing to resume: say so and point at the first lesson for review.
  const target = allComplete ? rows[0] : rows[at];

  return new Response(JSON.stringify({
    success: true,
    lessonId: target.id,
    lessonTitle: target.title,
    lessonNumber: (allComplete ? 0 : at) + 1,
    lessonsDone: rows.filter(l => l.completed).length,
    lessonsTotal: rows.length,
    allComplete,
  }), { status: 200, headers: CORS_HEADERS });
};

import { Env, CORS_HEADERS, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../auth/middleware';
import { lessonIsOpenFor } from '../_lessonGate';
import { USER_TTL_SECONDS, signLesson } from '../_media';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;

  const { user, db } = authResult.context;
  const lessonId = params.id as string;

  if (!lessonId) return errorResponse('Lesson ID required', 400);

  // Fetch lesson and verify enrollment
  const lesson = await db.prepare(`
    SELECT l.id, l.module_id, l.title, l.content_type, l.content_body, l.video_url, l.pdf_url, l.is_preview,
           l.drip_days AS lesson_drip_days, l.unlock_date AS lesson_unlock_date,
           m.course_id, m.drip_days AS module_drip_days, m.unlock_date AS module_unlock_date
    FROM academy_lessons l
    JOIN academy_modules m ON l.module_id = m.id
    WHERE l.id = ? AND l.is_published = 1
  `).bind(lessonId).first() as any;

  if (!lesson) {
    return errorResponse('Lesson not found', 404);
  }

  // Check enrollment unless it's a preview lesson
  let enrollment: any = null;
  if (!lesson.is_preview) {
    enrollment = await db.prepare('SELECT id, enrolled_at FROM academy_enrollments WHERE user_id = ? AND course_id = ? AND status = \'active\'')
      .bind(user.id, lesson.course_id).first();

    if (!enrollment) {
      return errorResponse('Not enrolled in this course', 403);
    }

    // Drip scheduling: a lesson/module can be gated behind a fixed unlock date
    // or a delay in days from enrollment — the later of module- and
    // lesson-level rules applies since a lesson can't unlock before its module.
    const unlockDates = [lesson.module_unlock_date, lesson.lesson_unlock_date].filter(Boolean);
    if (unlockDates.some((d: string) => new Date(d) > new Date())) {
      return errorResponse('This lesson is not yet available', 403);
    }
    // Lessons open in order: this one stays closed until every lesson before it is complete.
    if (!(await lessonIsOpenFor(db, user.id, lesson.course_id, lesson.id))) {
      return errorResponse('Finish the earlier lessons first. This one opens when they are complete.', 423);
    }
    const dripDays = Math.max(lesson.module_drip_days || 0, lesson.lesson_drip_days || 0);
    if (dripDays > 0) {
      const unlockAt = new Date(enrollment.enrolled_at);
      unlockAt.setDate(unlockAt.getDate() + dripDays);
      if (unlockAt > new Date()) {
        return errorResponse('This lesson is not yet available', 403);
      }
    }
  }

  // Check if completed
  const progress = await db.prepare('SELECT completed FROM academy_lesson_progress WHERE user_id = ? AND lesson_id = ?')
    .bind(user.id, lesson.id).first() as any;

  // Fetch modular content blocks (markdown, video, image, ppt, quiz, assignment)
  const { results: sections } = await db.prepare(`
    SELECT id, section_type, sort_order, content, is_mandatory
    FROM academy_lesson_sections
    WHERE lesson_id = ?
    ORDER BY sort_order ASC
  `).bind(lessonId).all();

  // the address of a video's script is for editors; a learner's player never reads it
  const forLearner = ((sections || []) as any[]).map(s => {
    if (s.section_type !== 'interactive_video' || typeof s.content !== 'string' || !s.content.includes('scriptSrc')) return s;
    try { const { scriptSrc: _hidden, ...rest } = JSON.parse(s.content); return { ...s, content: JSON.stringify(rest) }; } catch { return s; }
  });

  // The video, voice and caption addresses go out as signed links tied to this learner's login (ISS-025, ISS-026); a copied link does not work for anyone else and soon stops working.
  const secret = env.ACADEMY_JWT_SECRET;
  const signed = secret ? await signLesson(secret, { video_url: lesson.video_url }, forLearner as any[], { kind: 'user', id: user.id }, USER_TTL_SECONDS) : { lesson: { video_url: lesson.video_url }, sections: forLearner as any[] };

  return new Response(JSON.stringify({
    success: true,
    lesson: {
      ...lesson,
      video_url: signed.lesson.video_url,
      completed: progress ? !!progress.completed : false,
      sections: signed.sections
    }
  }), { status: 200, headers: CORS_HEADERS });
};

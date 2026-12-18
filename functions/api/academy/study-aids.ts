import { Env, CORS_HEADERS, corsOptionsResponse, errorResponse, verifyAcademyUser } from './auth/middleware';
import { lessonIsOpenFor } from './_lessonGate';
import { APPROVED, studentView, AI_LABEL } from './_studyAids';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: CORS_HEADERS });
const parse = (s: string) => { try { return JSON.parse(s); } catch { return null; } };
const EVENTS = new Set(['why_open', 'hint_step', 'hint_answer', 'recall_answer']);

// GET /api/academy/study-aids?lessonId=...
// The recap, the two recall questions and the checkpoint hints of a lesson, APPROVED ones only, plus a "Last time" card from the lesson this student
// finished most recently. Quiz explanations are not here: they come with the quiz result, after the student has answered.
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAcademyUser(request, env);
  if ('error' in auth) return auth.error;
  const { user, db } = auth.context;
  const lessonId = new URL(request.url).searchParams.get('lessonId');
  if (!lessonId) return errorResponse('lessonId is required', 400);

  const lesson = await db.prepare('SELECT l.id, m.course_id FROM academy_lessons l JOIN academy_modules m ON m.id = l.module_id WHERE l.id = ? AND l.is_published = 1 AND m.is_published = 1').bind(lessonId).first() as any;
  if (!lesson) return errorResponse('Lesson not found', 404);
  if (!(await lessonIsOpenFor(db, user.id, lesson.course_id, lesson.id))) return errorResponse('Finish the earlier lessons first.', 423);

  const empty = { success: true, label: AI_LABEL, recap: null, recall: [], hints: {}, lastTime: null };
  try {
    const { results } = await db.prepare('SELECT id, lesson_id, kind, ref_id, body, status FROM academy_study_aids WHERE lesson_id = ? AND status = ?').bind(lessonId, APPROVED).all();
    const view = studentView((results || []) as any[]);

    const last = await db.prepare(`
      SELECT l.id, l.title, a.body FROM academy_lesson_progress p
      JOIN academy_lessons l ON l.id = p.lesson_id JOIN academy_modules m ON m.id = l.module_id
      JOIN academy_study_aids a ON a.lesson_id = l.id AND a.kind = 'recap' AND a.status = ?
      WHERE p.user_id = ? AND p.completed = 1 AND m.course_id = ? AND l.id <> ?
      ORDER BY p.completed_at DESC LIMIT 1`).bind(APPROVED, user.id, lesson.course_id, lessonId).first() as any;
    const lastPoints = last ? parse(last.body)?.points : null;
    return json({ success: true, ...view, lastTime: last && Array.isArray(lastPoints) ? { lessonId: last.id, title: last.title, points: lastPoints } : null });
  } catch {
    return json(empty); // the study-aids table is not there yet: the lesson simply has none
  }
};

// POST /api/academy/study-aids { lessonId, aidId, event, detail? }
// Remembers what the student did with an aid (opened a "Why?", took a hint step, answered a recall question). Private to the student. The recall answers
// are what the review queue reads later. Only an approved aid of that lesson can be written about.
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAcademyUser(request, env);
  if ('error' in auth) return auth.error;
  const { user, db } = auth.context;
  let body: any;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON', 400); }
  const { lessonId, aidId, event } = body || {};
  if (typeof lessonId !== 'string' || typeof aidId !== 'string' || !EVENTS.has(event)) return errorResponse('lessonId, aidId and a known event are required', 400);
  const detail = JSON.stringify(body.detail && typeof body.detail === 'object' ? body.detail : {}).slice(0, 300);
  try {
    // why_open is about a quiz question's explanation, which has no lesson id in the request: it is matched on the aid alone
    const aid = await db.prepare('SELECT id, lesson_id FROM academy_study_aids WHERE id = ? AND status = ?').bind(aidId, APPROVED).first() as any;
    if (!aid || (event !== 'why_open' && aid.lesson_id !== lessonId)) return errorResponse('Not found', 404);
    await db.prepare('INSERT INTO academy_study_aid_events (id, user_id, aid_id, lesson_id, event, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), user.id, aidId, aid.lesson_id, event, detail, new Date().toISOString()).run();
    return json({ success: true });
  } catch {
    return json({ success: false }, 200);
  }
};

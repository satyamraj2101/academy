import { Env, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../auth/middleware';
import { parseExercise, gradeExercise, type Exercise } from '../_exercises';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const MAX_ANSWER_CHARS = 8000;

async function lessonExercises(db: D1Database, lessonId: string) {
  const lesson = await db.prepare('SELECT m.course_id FROM academy_lessons l JOIN academy_modules m ON l.module_id = m.id WHERE l.id = ?').bind(lessonId).first() as any;
  if (!lesson) return null;
  const { results } = await db.prepare("SELECT content FROM academy_lesson_sections WHERE lesson_id = ? AND section_type = 'exercise' ORDER BY sort_order ASC").bind(lessonId).all();
  const exercises = ((results || []) as any[]).map(r => parseExercise(r.content)).filter((e): e is Exercise => !!e);
  return { courseId: lesson.course_id as string, exercises };
}

const view = (ex: Exercise, row: any | null) => ({
  exerciseId: ex.exerciseId, required: ex.required,
  attempts: row?.attempts ?? 0, bestScore: row?.best_score ?? 0, total: row?.total ?? 0, completed: !!row?.completed,
  lastAnswer: (() => { try { return row?.last_answer ? JSON.parse(row.last_answer) : null; } catch { return null; } })(),
});

// GET ?lessonId=... -> saved progress for every exercise in the lesson.
// A student who is not enrolled (for example watching a free preview) gets tracking:false and simply is not tracked.
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAcademyUser(request, env);
  if ('error' in auth) return auth.error;
  const { user, db } = auth.context;
  const lessonId = new URL(request.url).searchParams.get('lessonId');
  if (!lessonId) return errorResponse('lessonId is required', 400);
  const info = await lessonExercises(db, lessonId);
  if (!info) return errorResponse('Lesson not found', 404);
  const enrolled = await db.prepare('SELECT id FROM academy_enrollments WHERE user_id = ? AND course_id = ?').bind(user.id, info.courseId).first();
  if (!enrolled) return corsResponse({ tracking: false, exercises: [] });
  const { results } = await db.prepare('SELECT * FROM academy_exercise_progress WHERE user_id = ? AND lesson_id = ?').bind(user.id, lessonId).all();
  const rows = new Map(((results || []) as any[]).map(r => [r.exercise_id, r]));
  return corsResponse({ tracking: true, exercises: info.exercises.map(e => view(e, rows.get(e.exerciseId) || null)) });
};

// POST { lessonId, exerciseId, answer }
// The client reports an answer; the server grades it against the lesson's own exercise and decides whether it is completed.
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAcademyUser(request, env);
  if ('error' in auth) return auth.error;
  const { user, db } = auth.context;
  let body: any;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const { lessonId, exerciseId } = body || {};
  if (!lessonId || !exerciseId) return errorResponse('lessonId and exerciseId are required', 400);
  const answerJson = JSON.stringify(body.answer ?? null);
  if (answerJson.length > MAX_ANSWER_CHARS) return errorResponse('That answer is too large', 413);

  const info = await lessonExercises(db, String(lessonId));
  if (!info) return errorResponse('Lesson not found', 404);
  const ex = info.exercises.find(e => e.exerciseId === exerciseId);
  if (!ex) return errorResponse('Exercise not found in this lesson', 404);
  const enrolled = await db.prepare('SELECT id FROM academy_enrollments WHERE user_id = ? AND course_id = ?').bind(user.id, info.courseId).first();
  if (!enrolled) return errorResponse('Not enrolled', 403);

  const graded = gradeExercise(ex, body.answer);
  if (!graded.ok) return errorResponse(graded.error, 422);
  const g = graded.grade;

  const prior = await db.prepare('SELECT * FROM academy_exercise_progress WHERE user_id = ? AND lesson_id = ? AND exercise_id = ?').bind(user.id, String(lessonId), String(exerciseId)).first() as any;
  const wasCompleted = !!prior?.completed, completed = wasCompleted || g.passed;
  const iso = new Date().toISOString();
  const attempts = (prior?.attempts ?? 0) + 1, best = Math.max(prior?.best_score ?? 0, g.score);

  await db.prepare(`
    INSERT INTO academy_exercise_progress (id, user_id, lesson_id, exercise_id, attempts, best_score, total, completed, completed_at, last_answer, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, lesson_id, exercise_id) DO UPDATE SET attempts = excluded.attempts, best_score = excluded.best_score, total = excluded.total,
      completed = excluded.completed, completed_at = COALESCE(academy_exercise_progress.completed_at, excluded.completed_at),
      last_answer = excluded.last_answer, updated_at = excluded.updated_at
  `).bind(crypto.randomUUID(), user.id, String(lessonId), String(exerciseId), attempts, best, g.total, completed ? 1 : 0, completed ? iso : null, answerJson, iso, iso).run();

  return corsResponse({ success: true, grade: g, progress: view(ex, { attempts, best_score: best, total: g.total, completed, last_answer: answerJson }), newlyCompleted: completed && !wasCompleted });
};

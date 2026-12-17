// M9: learner stats for one course, for its maker.
// GET /learner-stats                  the courses that have learners, to pick from
// GET /learner-stats?courseId=        per lesson: video watching and in-video questions; per quiz: which questions first tries get wrong
// Counts only, never a learner's name. Served by the studio (test learners) and the school (real learners).
import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission } from '../middleware';
import { parseVideoContent } from '../../academy/_interactiveVideo';
import { questionStats, videoStats, MIN_LEARNERS } from './_learnerStats';

interface Env { DB?: D1Database }
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const all = async (db: D1Database, sql: string, ...args: unknown[]) => ((await db.prepare(sql).bind(...args).all()).results || []) as any[];

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  const courseId = new URL(request.url).searchParams.get('courseId');

  if (!courseId) {
    const courses = await all(db, `SELECT c.id, c.title, (SELECT COUNT(*) FROM academy_enrollments e WHERE e.course_id = c.id) AS learners
      FROM academy_courses c ORDER BY learners DESC, c.title LIMIT 500`);
    return corsResponse({ courses: courses.map(c => ({ id: c.id, title: c.title, learners: Number(c.learners) || 0 })), minLearners: MIN_LEARNERS });
  }

  const course = await db.prepare('SELECT id, title FROM academy_courses WHERE id = ?').bind(courseId).first() as any;
  if (!course) return errorResponse('Course not found', 404);
  const learners = Number(((await db.prepare('SELECT COUNT(*) AS n FROM academy_enrollments WHERE course_id = ?').bind(courseId).first()) as any)?.n) || 0;

  const modules = await all(db, 'SELECT id, title FROM academy_modules WHERE course_id = ? ORDER BY sort_order', courseId);
  const lessons = await all(db, `SELECT l.id, l.title, l.module_id FROM academy_lessons l JOIN academy_modules m ON l.module_id = m.id WHERE m.course_id = ? ORDER BY m.sort_order, l.sort_order`, courseId);
  const sections = await all(db, `SELECT s.lesson_id, s.content FROM academy_lesson_sections s JOIN academy_lessons l ON s.lesson_id = l.id JOIN academy_modules m ON l.module_id = m.id
    WHERE m.course_id = ? AND s.section_type = 'interactive_video' ORDER BY s.sort_order`, courseId);
  const progress = await all(db, `SELECT p.lesson_id, p.video_id, p.watched, p.answers, p.completed FROM academy_video_progress p JOIN academy_lessons l ON p.lesson_id = l.id
    JOIN academy_modules m ON l.module_id = m.id WHERE m.course_id = ?`, courseId);
  const byVideo = new Map<string, any[]>();
  for (const p of progress) byVideo.set(p.video_id, [...(byVideo.get(p.video_id) || []), p]);
  const done = await all(db, `SELECT lp.lesson_id, COUNT(*) AS n FROM academy_lesson_progress lp JOIN academy_lessons l ON lp.lesson_id = l.id JOIN academy_modules m ON l.module_id = m.id
    WHERE m.course_id = ? AND lp.completed = 1 GROUP BY lp.lesson_id`, courseId);
  const completed = new Map(done.map(d => [d.lesson_id, Number(d.n) || 0]));

  const lessonRows = lessons.map(l => ({
    id: l.id, title: l.title, moduleId: l.module_id, completed: completed.get(l.id) || 0,
    videos: sections.filter(s => s.lesson_id === l.id).map(s => parseVideoContent(s.content)).filter(Boolean).map(c => videoStats(c!, byVideo.get(c!.videoId) || [])),
  }));

  const quizzes = await all(db, 'SELECT id, title, module_id, is_certification_exam FROM academy_quizzes WHERE course_id = ?', courseId);
  const quizRows = [];
  for (const q of quizzes) {
    const questions = await all(db, 'SELECT id, question_text, question_type, correct_answer FROM academy_quiz_questions WHERE quiz_id = ? AND COALESCE(practice_only, 0) = 0 AND COALESCE(approved, 1) = 1 ORDER BY sort_order', q.id);
    const attempts = await all(db, 'SELECT user_id, answers, attempted_at FROM academy_quiz_attempts WHERE quiz_id = ?', q.id);
    quizRows.push({ id: q.id, title: q.title, moduleId: q.module_id || null, final: !!q.is_certification_exam, ...questionStats(questions, attempts) });
  }

  return corsResponse({
    course: { id: course.id, title: course.title }, learners, minLearners: MIN_LEARNERS,
    modules: modules.map(m => ({ id: m.id, title: m.title, lessons: lessonRows.filter(l => l.moduleId === m.id), quizzes: quizRows.filter(q => q.moduleId === m.id) })),
    finals: quizRows.filter(q => !q.moduleId),
  });
};

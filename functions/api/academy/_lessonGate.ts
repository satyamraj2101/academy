// Reads a student's saved work for one lesson from D1 and applies the rules in _lessonCompletion.ts. Used by the endpoint that
// marks a lesson complete (to refuse it when something is still open) and by the lesson endpoint (to keep later lessons closed).
import { parseVideoContent, evaluate, type GradedAnswers, type Range } from './_interactiveVideo';
import { requirementsOf, lessonBlockers, lessonAvailable, progressParts, lessonPercent, type Blocker, type LessonRequirements, type LessonState } from './_lessonCompletion';

const j = <T,>(s: string | null | undefined, fallback: T): T => { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } };
const inList = (n: number) => Array.from({ length: n }, () => '?').join(',');

export async function lessonGate(db: D1Database, userId: string, lessonId: string): Promise<{ req: LessonRequirements; state: LessonState; blockers: Blocker[] }> {
  const { results: sectionRows } = await db.prepare('SELECT section_type, content, is_mandatory FROM academy_lesson_sections WHERE lesson_id = ? ORDER BY sort_order ASC').bind(lessonId).all();
  const sections = (sectionRows || []) as any[];
  const req = requirementsOf(sections);

  const state: LessonState = { videos: {}, completedExerciseIds: [], passedQuizIds: [], submittedAssignmentIds: [], knowledgeCheck: 'none' };

  if (req.videos.length) {
    const { results } = await db.prepare('SELECT video_id, watched, answers, completed FROM academy_video_progress WHERE user_id = ? AND lesson_id = ?').bind(userId, lessonId).all();
    const rows = new Map(((results || []) as any[]).map(r => [r.video_id as string, r]));
    for (const s of sections) {
      const content = s.section_type === 'interactive_video' ? parseVideoContent(s.content || '') : null;
      if (!content) continue;
      const row = rows.get(content.videoId);
      const answers = j<GradedAnswers>(row?.answers, {});
      const ev = evaluate(content, j<Range[]>(row?.watched, []), answers);
      state.videos[content.videoId] = { completed: !!row?.completed || ev.completed, watchedFraction: ev.watchedFraction, answeredIds: Object.keys(answers) };
    }
  }

  if (req.exercises.length) {
    const { results } = await db.prepare('SELECT exercise_id FROM academy_exercise_progress WHERE user_id = ? AND lesson_id = ? AND completed = 1').bind(userId, lessonId).all();
    state.completedExerciseIds = ((results || []) as any[]).map(r => r.exercise_id);
  }

  if (req.quizIds.length) {
    const { results } = await db.prepare(`SELECT DISTINCT quiz_id FROM academy_quiz_attempts WHERE user_id = ? AND passed = 1 AND quiz_id IN (${inList(req.quizIds.length)})`).bind(userId, ...req.quizIds).all();
    state.passedQuizIds = ((results || []) as any[]).map(r => r.quiz_id);
  }

  if (req.assignmentIds.length) {
    const { results } = await db.prepare(`SELECT DISTINCT assignment_id FROM academy_assignment_submissions WHERE user_id = ? AND assignment_id IN (${inList(req.assignmentIds.length)})`).bind(userId, ...req.assignmentIds).all();
    state.submittedAssignmentIds = ((results || []) as any[]).map(r => r.assignment_id);
  }

  const check = await db.prepare('SELECT id FROM academy_lesson_knowledge_checks WHERE lesson_id = ?').bind(lessonId).first() as any;
  if (check) {
    const answered = await db.prepare('SELECT 1 AS ok FROM academy_lesson_knowledge_check_responses WHERE user_id = ? AND check_id = ?').bind(userId, check.id).first();
    state.knowledgeCheck = answered ? 'answered' : 'open';
  }

  return { req, state, blockers: lessonBlockers(req, state) };
}

/** Whether a student may open this lesson yet: lessons open in order, so every published lesson before it must be complete. */
export async function lessonIsOpenFor(db: D1Database, userId: string, courseId: string, lessonId: string): Promise<boolean> {
  const { results } = await db.prepare(`
    SELECT l.id, l.is_preview, COALESCE(p.completed, 0) AS completed
    FROM academy_lessons l
    JOIN academy_modules m ON l.module_id = m.id
    LEFT JOIN academy_lesson_progress p ON p.lesson_id = l.id AND p.user_id = ?
    WHERE m.course_id = ? AND l.is_published = 1 AND m.is_published = 1
    ORDER BY m.sort_order ASC, l.sort_order ASC
  `).bind(userId, courseId).all();
  const lessons = ((results || []) as any[]).map(r => ({ id: r.id as string, completed: !!r.completed, isPreview: !!r.is_preview }));
  return lessonAvailable(lessons, lessonId);
}

/**
 * How far along every lesson of a course is, for the rings in the lesson list. The same rules as lessonGate, but loaded for the
 * whole course in a handful of queries instead of a handful per lesson.
 */
export async function courseLessonProgress(db: D1Database, userId: string, courseId: string): Promise<Record<string, { percent: number; completed: boolean; remaining: number }>> {
  const all = async (sql: string, ...binds: unknown[]) => ((await db.prepare(sql).bind(...binds).all()).results || []) as any[];
  const lessons = await all(`
    SELECT l.id, COALESCE(p.completed, 0) AS completed
    FROM academy_lessons l JOIN academy_modules m ON l.module_id = m.id
    LEFT JOIN academy_lesson_progress p ON p.lesson_id = l.id AND p.user_id = ?
    WHERE m.course_id = ? AND l.is_published = 1 AND m.is_published = 1`, userId, courseId);
  const inCourse = 'lesson_id IN (SELECT l.id FROM academy_lessons l JOIN academy_modules m ON l.module_id = m.id WHERE m.course_id = ?)';
  const [sections, videoRows, exRows, attempts, subs, checks, responses] = await Promise.all([
    all(`SELECT lesson_id, section_type, content, is_mandatory FROM academy_lesson_sections WHERE ${inCourse} ORDER BY sort_order ASC`, courseId),
    all(`SELECT lesson_id, video_id, watched, answers, completed FROM academy_video_progress WHERE user_id = ? AND ${inCourse}`, userId, courseId),
    all(`SELECT lesson_id, exercise_id FROM academy_exercise_progress WHERE user_id = ? AND completed = 1 AND ${inCourse}`, userId, courseId),
    all('SELECT DISTINCT quiz_id FROM academy_quiz_attempts WHERE user_id = ? AND passed = 1', userId),
    all('SELECT DISTINCT assignment_id FROM academy_assignment_submissions WHERE user_id = ?', userId),
    all(`SELECT id, lesson_id FROM academy_lesson_knowledge_checks WHERE ${inCourse}`, courseId),
    all('SELECT check_id FROM academy_lesson_knowledge_check_responses WHERE user_id = ?', userId),
  ]);
  const passedQuiz = new Set(attempts.map(r => r.quiz_id as string)), submitted = new Set(subs.map(r => r.assignment_id as string));
  const answeredChecks = new Set(responses.map(r => r.check_id as string));
  const checkOf = new Map(checks.map(c => [c.lesson_id as string, c.id as string]));
  const byLesson = (rows: any[]) => { const m = new Map<string, any[]>(); for (const r of rows) { const list = m.get(r.lesson_id) || []; list.push(r); m.set(r.lesson_id, list); } return m; };
  const secs = byLesson(sections), vids = byLesson(videoRows), exs = byLesson(exRows);

  const out: Record<string, { percent: number; completed: boolean; remaining: number }> = {};
  for (const l of lessons) {
    const completed = !!l.completed;
    const req = requirementsOf(secs.get(l.id) || []);
    const state: LessonState = {
      videos: {}, completedExerciseIds: (exs.get(l.id) || []).map(r => r.exercise_id),
      passedQuizIds: req.quizIds.filter(id => passedQuiz.has(id)), submittedAssignmentIds: req.assignmentIds.filter(id => submitted.has(id)), knowledgeCheck: 'none',
    };
    const rows = new Map((vids.get(l.id) || []).map(r => [r.video_id as string, r]));
    for (const s of secs.get(l.id) || []) {
      const content = s.section_type === 'interactive_video' ? parseVideoContent(s.content || '') : null;
      if (!content) continue;
      const row = rows.get(content.videoId), answers = j<GradedAnswers>(row?.answers, {});
      const ev = evaluate(content, j<Range[]>(row?.watched, []), answers);
      state.videos[content.videoId] = { completed: !!row?.completed || ev.completed, watchedFraction: ev.watchedFraction, answeredIds: Object.keys(answers) };
    }
    const cid = checkOf.get(l.id);
    if (cid) state.knowledgeCheck = answeredChecks.has(cid) ? 'answered' : 'open';
    out[l.id] = { percent: lessonPercent(progressParts(req, state), completed), completed, remaining: completed ? 0 : lessonBlockers(req, state).length };
  }
  return out;
}

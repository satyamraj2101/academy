// Collects the facts _goals.ts checks: the plan's goals per lesson, the course's quizzes and which goals their questions test, and the prerequisites.
import { parseDoc } from './_planChangeDb';
import type { GoalFacts, GoalLesson } from './_goals';

const rows = async (db: D1Database, sql: string, ...args: unknown[]) => (((await db.prepare(sql).bind(...args).all()).results) || []) as any[];

async function planLessons(db: D1Database, courseId: string): Promise<GoalLesson[] | null> {
  const d = await db.prepare('SELECT doc FROM academy_discovery WHERE course_id = ? ORDER BY updated_at DESC LIMIT 1').bind(courseId).first() as any;
  if (!d) return null;
  const doc = parseDoc(d.doc);
  return doc.modules.flatMap(m => m.lessons.filter(l => l.lessonId).map(l => ({ lessonId: l.lessonId!, title: l.title, moduleId: m.moduleId || null, goals: l.objectives || [] })));
}

export async function collectGoalFacts(db: D1Database, courseId: string): Promise<(GoalFacts & { quizLessons: Map<string, string[]> }) | null> {
  const course = await db.prepare('SELECT id, has_certification FROM academy_courses WHERE id = ?').bind(courseId).first() as any;
  if (!course) return null;
  const lessons = (await planLessons(db, courseId)) || [];

  const quizRows = await rows(db, 'SELECT id, title, module_id, is_certification_exam FROM academy_quizzes WHERE course_id = ? ORDER BY id', courseId);
  const qRows = await rows(db, 'SELECT q.id, q.quiz_id FROM academy_quiz_questions q JOIN academy_quizzes z ON z.id = q.quiz_id WHERE z.course_id = ?', courseId);
  const quizzes = quizRows.map(q => ({ id: q.id, title: q.title || 'Quiz', moduleId: q.module_id || null, final: !!q.is_certification_exam, questionIds: qRows.filter(r => r.quiz_id === q.id).map(r => r.id) }));

  let links: GoalFacts['links'] = [];
  try {
    links = (await rows(db, 'SELECT g.question_id, g.lesson_id, g.goal FROM academy_question_goals g JOIN academy_quiz_questions q ON q.id = g.question_id JOIN academy_quizzes z ON z.id = q.quiz_id WHERE z.course_id = ?', courseId))
      .map(r => ({ questionId: r.question_id, lessonId: r.lesson_id, goal: r.goal }));
  } catch { /* before migration 0057 */ }

  // a lesson that holds a quiz as a block is tested by that quiz too, even when the quiz belongs to another module or to none
  const quizLessons = new Map<string, string[]>();
  for (const b of await rows(db, "SELECT s.lesson_id, s.content FROM academy_lesson_sections s JOIN academy_lessons l ON l.id = s.lesson_id JOIN academy_modules m ON m.id = l.module_id WHERE m.course_id = ? AND s.section_type = 'quiz'", courseId)) {
    let id = ''; try { id = String(JSON.parse(b.content)?.quizId || ''); } catch { /* not a quiz block */ }
    if (id) quizLessons.set(id, [...(quizLessons.get(id) || []), b.lesson_id]);
  }

  const prerequisites: GoalFacts['prerequisites'] = [];
  for (const p of await rows(db, 'SELECT p.prerequisite_course_id AS id, p.enforcement, c.title, c.status, c.is_published FROM academy_course_prerequisites p JOIN academy_courses c ON c.id = p.prerequisite_course_id WHERE p.course_id = ?', courseId)) {
    let live = p.status === 'published' || Number(p.is_published) === 1;
    if (!live) { try { live = !!(await db.prepare("SELECT 1 FROM academy_publish_packages WHERE course_id = ? AND direction = 'out' AND status IN ('approved', 'live') LIMIT 1").bind(p.id).first()); } catch { /* before migration 0046 */ } }
    prerequisites.push({ courseId: p.id, title: p.title || p.id, status: live ? 'live' : 'not_live', enforcement: p.enforcement || 'hard', goals: ((await planLessons(db, p.id)) || []).flatMap(l => l.goals) });
  }

  return { lessons, quizzes, links, hasCertificate: !!course.has_certification, prerequisites, quizLessons };
}

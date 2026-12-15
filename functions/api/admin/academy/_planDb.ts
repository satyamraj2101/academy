// Reads what a course looks like right now, in the shape _plan.ts compares with the plan. One place, so the plan screens, the sync and the MCP all see the same facts.
import { reviewState } from './_courseChecklist';
import type { PlanFacts, ModuleFact, LessonFact } from './_plan';

export async function collectPlanFacts(db: D1Database, courseId: string): Promise<PlanFacts | null> {
  const course = await db.prepare('SELECT id, title, description, level, duration FROM academy_courses WHERE id = ?').bind(courseId).first() as any;
  if (!course) return null;

  const { results: mods } = await db.prepare('SELECT id, title, description, sort_order FROM academy_modules WHERE course_id = ? ORDER BY sort_order, id').bind(courseId).all();
  const { results: lessons } = await db.prepare(`
    SELECT l.id, l.module_id, l.title, l.sort_order,
      COALESCE(LENGTH(l.content_body), 0) AS body_chars,
      (SELECT COALESCE(SUM(CASE WHEN s.content LIKE '%Expand this lesson with the AI studio tab%' THEN 0 ELSE LENGTH(s.content) END), 0) FROM academy_lesson_sections s WHERE s.lesson_id = l.id AND s.section_type = 'markdown') AS text_chars,
      (SELECT COUNT(*) FROM academy_lesson_sections s WHERE s.lesson_id = l.id AND s.section_type = 'interactive_video') AS videos,
      (SELECT MAX(s.created_at) FROM academy_lesson_sections s WHERE s.lesson_id = l.id AND s.section_type != 'interactive_video') AS content_at,
      (SELECT COUNT(*) FROM academy_lesson_sections s WHERE s.lesson_id = l.id AND s.section_type = 'quiz') AS quiz_blocks,
      (SELECT COUNT(*) FROM academy_assignments a WHERE a.lesson_id = l.id) AS assignments,
      (SELECT d.status FROM academy_video_drafts d WHERE d.lesson_id = l.id ORDER BY d.version DESC LIMIT 1) AS draft,
      r.reviewed_at
    FROM academy_lessons l
    JOIN academy_modules m ON m.id = l.module_id
    LEFT JOIN academy_lesson_reviews r ON r.lesson_id = l.id
    WHERE m.course_id = ? ORDER BY l.sort_order, l.id
  `).bind(courseId).all();
  const { results: quizzes } = await db.prepare('SELECT module_id, COUNT(*) AS n FROM academy_quizzes WHERE course_id = ? AND module_id IS NOT NULL GROUP BY module_id').bind(courseId).all();

  const quizBy = new Map(((quizzes || []) as any[]).map(q => [q.module_id as string, Number(q.n) || 0]));
  const byModule = new Map<string, LessonFact[]>();
  const quizBlocks = new Map<string, number>();            // a quiz also counts when a lesson holds it as a block
  for (const r of (lessons || []) as any[]) {
    const list = byModule.get(r.module_id) || [];
    list.push({
      id: r.id, title: r.title || '', sort: Number(r.sort_order) || 0,
      textChars: Math.max(Number(r.text_chars) || 0, Number(r.body_chars) || 0),
      review: reviewState(r.reviewed_at, r.content_at), hasVideo: Number(r.videos) > 0, draft: r.draft || null, assignments: Number(r.assignments) || 0,
    });
    byModule.set(r.module_id, list);
    quizBlocks.set(r.module_id, (quizBlocks.get(r.module_id) || 0) + (Number(r.quiz_blocks) || 0));
  }
  const modules: ModuleFact[] = ((mods || []) as any[]).map(m => ({
    id: m.id, title: m.title || '', description: m.description || '', sort: Number(m.sort_order) || 0,
    quizzes: (quizBy.get(m.id) || 0) + (quizBlocks.get(m.id) || 0), lessons: byModule.get(m.id) || [],
  }));
  return { course: { id: course.id, title: course.title || '', description: course.description || '', level: course.level || '', duration: course.duration || '' }, modules };
}

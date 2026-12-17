// The adapter for Phase 3's recap recall questions ("two quick recall questions" per lesson, generated at publish time and stored).
//
// The recap feature is built in its own branch and its table is not here yet. This file is the one place that knows about it, so the review
// queue works over quiz questions today and picks the recap questions up the moment the table exists, without touching anything else.
//
// CONTRACT (what Phase 3 has to provide, or what this adapter has to be pointed at when the real table lands):
//   table  academy_recap_questions
//     id             TEXT PRIMARY KEY
//     lesson_id      TEXT        the lesson the recap belongs to
//     question_text  TEXT
//     options        TEXT        JSON array of choices (a recall question is multiple choice)
//     correct_answer TEXT        exactly one of the options
//     explanation    TEXT NULL
//     status         TEXT        only 'approved' (or 'published') rows are ever shown: an author has reviewed them
// If the table is missing, or has a different shape, every function here returns "nothing" instead of failing the dashboard.
// To adapt: change RECAP_TABLE and the column names in the two queries below. The rest of the queue is source-agnostic.

export const RECAP_TABLE = 'academy_recap_questions';
export const RECAP_APPROVED = ['approved', 'published'];

export interface ReviewQuestion {
  id: string;
  source: 'quiz' | 'recap';
  courseId: string | null;
  text: string;
  type: 'mcq' | 'true_false' | 'multi_select';
  options: string[];
  correctAnswer: string | null;
  explanation: string | null;
}

function parseOptions(raw: unknown): string[] {
  try { const v = typeof raw === 'string' ? JSON.parse(raw) : raw; return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
}

/** Recap questions for the lessons of the courses a learner is in. Empty when the Phase 3 table is not there. */
export async function recapQuestionsForCourses(db: D1Database, courseIds: string[]): Promise<ReviewQuestion[]> {
  if (!courseIds.length) return [];
  try {
    const marks = courseIds.map(() => '?').join(',');
    const ok = RECAP_APPROVED.map(() => '?').join(',');
    const { results } = await db.prepare(`
      SELECT r.id, r.question_text, r.options, r.correct_answer, r.explanation, m.course_id
      FROM ${RECAP_TABLE} r
      JOIN academy_lessons l ON l.id = r.lesson_id
      JOIN academy_modules m ON m.id = l.module_id
      WHERE m.course_id IN (${marks}) AND r.status IN (${ok})
    `).bind(...courseIds, ...RECAP_APPROVED).all();
    return ((results || []) as any[]).map(r => ({ id: r.id, source: 'recap' as const, courseId: r.course_id, text: r.question_text, type: 'mcq' as const, options: parseOptions(r.options), correctAnswer: r.correct_answer ?? null, explanation: r.explanation ?? null }));
  } catch { return []; }
}

export async function recapQuestionById(db: D1Database, id: string): Promise<ReviewQuestion | null> {
  try {
    const ok = RECAP_APPROVED.map(() => '?').join(',');
    const r = await db.prepare(`
      SELECT r.id, r.question_text, r.options, r.correct_answer, r.explanation, m.course_id
      FROM ${RECAP_TABLE} r
      JOIN academy_lessons l ON l.id = r.lesson_id
      JOIN academy_modules m ON m.id = l.module_id
      WHERE r.id = ? AND r.status IN (${ok})
    `).bind(id, ...RECAP_APPROVED).first() as any;
    return r ? { id: r.id, source: 'recap', courseId: r.course_id, text: r.question_text, type: 'mcq', options: parseOptions(r.options), correctAnswer: r.correct_answer ?? null, explanation: r.explanation ?? null } : null;
  } catch { return null; }
}

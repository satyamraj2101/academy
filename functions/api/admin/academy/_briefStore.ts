// Shared by the course brief and the course discovery: the standard brief questions every course gets, and chunked batches for D1.
import { COURSE_QUESTIONS, LESSON_QUESTIONS } from './_videoWorkflow';

const CHUNK = 90;                                   // D1 takes at most 100 statements in one batch

export async function batched(db: D1Database, stmts: D1PreparedStatement[]) {
  for (let i = 0; i < stmts.length; i += CHUNK) await db.batch(stmts.slice(i, i + CHUNK));
}

/** Makes sure every standard question exists for the course and for each of its lessons (never overwrites an answer). */
export async function seed(db: D1Database, courseId: string, lessonIds: string[]) {
  const now = new Date().toISOString();
  const ins = (lessonId: string, q: { key: string; question: string; required: boolean }) =>
    db.prepare('INSERT OR IGNORE INTO academy_course_briefs (id, course_id, lesson_id, qkey, question, required, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), courseId, lessonId, q.key, q.question, q.required ? 1 : 0, 'standard', now);
  const stmts = [...COURSE_QUESTIONS.map(q => ins('', q)), ...lessonIds.flatMap(id => LESSON_QUESTIONS.map(q => ins(id, q)))];
  await batched(db, stmts);
}


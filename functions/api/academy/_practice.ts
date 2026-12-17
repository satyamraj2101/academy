// Database side of practice mode and concept mastery. The rules live in _mastery.ts (pure); this file reads and writes the rows.
// Nothing here calls a model: students never trigger one.
import { cleanConcept, conceptKey, masteryByConcept, practiceXp, PRACTICE_XP_DAILY_CAP, type ConceptEvent, type ConceptMastery } from './_mastery';
import { gradeQuestion } from './_quizGrading';

/** Question types a student can be graded on automatically; written answers need an instructor. */
export const AUTO_GRADED = "('mcq','true_false','multi_select')";

/**
 * Questions a student may practise: approved, auto-graded, in a quiz of this course that is NOT a certification exam (practice shows the
 * right answer after every try, so exam questions are never in the pool). AI-drafted variants are in the pool only once approved.
 */
export const PRACTICE_POOL_SQL = `
  FROM academy_quiz_questions q JOIN academy_quizzes z ON z.id = q.quiz_id
  WHERE z.course_id = ? AND COALESCE(z.is_certification_exam, 0) = 0 AND COALESCE(q.approved, 1) = 1
    AND COALESCE(q.question_type, 'mcq') IN ${AUTO_GRADED}`;

export async function loadPool(db: D1Database, courseId: string): Promise<{ id: string; concept: string | null }[]> {
  const { results } = await db.prepare(`SELECT q.id, q.concept ${PRACTICE_POOL_SQL}`).bind(courseId).all();
  return (results as any[]).map(r => ({ id: r.id, concept: cleanConcept(r.concept) || null }));
}

export async function loadEvents(db: D1Database, userId: string, courseId?: string): Promise<ConceptEvent[]> {
  const sql = `SELECT concept, correct, created_at FROM academy_concept_events WHERE user_id = ?${courseId ? ' AND course_id = ?' : ''}`;
  const stmt = courseId ? db.prepare(sql).bind(userId, courseId) : db.prepare(sql).bind(userId);
  const { results } = await stmt.all();
  return (results as any[]).map(r => ({ concept: r.concept, correct: !!r.correct, at: r.created_at }));
}

export async function courseMastery(db: D1Database, userId: string, courseId: string, now: Date | number = Date.now()): Promise<ConceptMastery[]> {
  return masteryByConcept(await loadEvents(db, userId, courseId), now);
}

export async function xpToday(db: D1Database, userId: string, now: Date = new Date()): Promise<number> {
  const day = now.toISOString().slice(0, 10);
  const row = await db.prepare("SELECT COALESCE(SUM(xp), 0) AS xp FROM academy_concept_events WHERE user_id = ? AND source = 'practice' AND created_at >= ?").bind(userId, `${day}T00:00:00.000Z`).first() as any;
  return Number(row?.xp) || 0;
}

/** Records the answers of a graded quiz that have a concept (called from the quiz submit). Short answers have no right/wrong yet, so they are skipped. */
export async function recordQuizConcepts(db: D1Database, userId: string, courseId: string, quizId: string, rows: { questionId: string; concept: string | null; correct: boolean | null }[], at: string) {
  const stmts = rows.filter(r => cleanConcept(r.concept) && r.correct !== null).map(r =>
    db.prepare('INSERT INTO academy_concept_events (id, user_id, course_id, quiz_id, question_id, concept, correct, source, xp, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)')
      .bind(crypto.randomUUID(), userId, courseId, quizId, r.questionId, cleanConcept(r.concept), r.correct ? 1 : 0, 'quiz', at));
  if (stmts.length) await db.batch(stmts);
}

/** The breakdown shown on the quiz results screen: right and total per concept in this attempt, with the student's current level. */
export function conceptBreakdown(rows: { concept: string | null; correct: boolean | null }[], mastery: ConceptMastery[]) {
  const out = new Map<string, { concept: string; correct: number; total: number }>();
  for (const r of rows) {
    const k = conceptKey(r.concept);
    if (!k || r.correct === null) continue;
    const e = out.get(k) || { concept: cleanConcept(r.concept), correct: 0, total: 0 };
    e.total++; if (r.correct) e.correct++;
    out.set(k, e);
  }
  const level = new Map(mastery.map(m => [conceptKey(m.concept), m.level]));
  return [...out.entries()].map(([k, v]) => ({ ...v, level: level.get(k) || 'learning' })).sort((a, b) => a.correct / a.total - b.correct / b.total || a.concept.localeCompare(b.concept));
}

export interface PracticeAnswerResult { ok: true; correct: boolean; correctAnswer: string | string[]; explanation: string | null; xp: number; xpToday: number; concept: string | null }
export type PracticeAnswerError = { ok: false; status: number; error: string };

/**
 * One answer in practice or a quick check. Checks the question belongs to this course and is allowed, grades it with the shared rules, records
 * the answer against its concept. Practice gives a small capped XP; a quick check gives none. It never touches attempts, scores or certificates.
 */
export async function answerPractice(db: D1Database, userId: string, courseId: string, questionId: string, answer: unknown, source: 'practice' | 'quick_check', now: Date = new Date()): Promise<PracticeAnswerResult | PracticeAnswerError> {
  const q = await db.prepare(`SELECT q.id, q.quiz_id, q.question_type, q.correct_answer, q.explanation, q.concept ${PRACTICE_POOL_SQL} AND q.id = ?`).bind(courseId, questionId).first() as any;
  if (!q) return { ok: false, status: 404, error: 'That question is not part of practice for this course.' };
  const { correct, correctAnswer } = gradeQuestion(q, answer);
  const today = await xpToday(db, userId, now);
  const xp = source === 'practice' ? practiceXp(correct, today) : 0;
  const concept = cleanConcept(q.concept) || null;
  // Answers without a concept still earn practice XP, so they are recorded under a neutral name that mastery ignores.
  await db.prepare('INSERT INTO academy_concept_events (id, user_id, course_id, quiz_id, question_id, concept, correct, source, xp, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), userId, courseId, q.quiz_id, q.id, concept ?? '', correct ? 1 : 0, source, xp, now.toISOString()).run();
  if (xp > 0) await db.prepare('UPDATE academy_users SET points = COALESCE(points, 0) + ? WHERE id = ?').bind(xp, userId).run();
  return { ok: true, correct, correctAnswer, explanation: q.explanation || null, xp, xpToday: today + xp, concept };
}

export const DAILY_CAP = PRACTICE_XP_DAILY_CAP;

export async function isEnrolled(db: D1Database, userId: string, courseId: string): Promise<boolean> {
  return !!(await db.prepare("SELECT id FROM academy_enrollments WHERE user_id = ? AND course_id = ? AND status = 'active'").bind(userId, courseId).first());
}

/** The questions this student practised lately (newest first) and how often each, so the next pick does not repeat. */
export async function practiceHistory(db: D1Database, userId: string, courseId: string) {
  const { results } = await db.prepare("SELECT question_id FROM academy_concept_events WHERE user_id = ? AND course_id = ? AND source = 'practice' AND question_id IS NOT NULL ORDER BY created_at DESC, rowid DESC LIMIT 200").bind(userId, courseId).all();
  const recent: string[] = [], seen = new Map<string, number>();
  for (const r of results as any[]) { recent.push(r.question_id); seen.set(r.question_id, (seen.get(r.question_id) || 0) + 1); }
  return { recent: recent.slice(0, 10), seen };
}

/** A question as a student may see it: never the right answer or the explanation. */
export function studentQuestion(q: any) {
  let options: string[] = [];
  try { const o = JSON.parse(q.options || '[]'); if (Array.isArray(o)) options = o.map(String); } catch { /* none */ }
  return { id: q.id as string, question_text: q.question_text as string, question_type: (q.question_type || 'mcq') as string, options, concept: cleanConcept(q.concept) || null };
}

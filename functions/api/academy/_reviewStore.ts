// The review queue's database side: building a learner's items from the quizzes they took, picking the next session, and applying an answer.
// The rules (what is due, how the next date is worked out) are in _reviewRules.ts; this file only reads and writes.

import { gradeQuestion } from './_quizGrading';
import { seedState, lapseInQuiz, scheduleAnswer, selectQueue, queueSummary, SESSION_SIZE, type ReviewItemRow, type ReviewState } from './_reviewRules';
import { recapQuestionsForCourses, recapQuestionById, type ReviewQuestion } from './_reviewRecap';

export const todayUtc = () => new Date().toISOString().slice(0, 10);

interface ItemRow { id: string; source: 'quiz' | 'recap'; question_id: string; course_id: string | null; ease: number; interval_days: number; reps: number; lapses: number; due_on: string }
const toState = (r: ItemRow): ReviewState => ({ ease: r.ease, intervalDays: r.interval_days, reps: r.reps, lapses: r.lapses, dueOn: r.due_on });
const toRow = (r: ItemRow): ReviewItemRow & { source: string; questionId: string; courseId: string | null } => ({ id: r.id, ...toState(r), source: r.source, questionId: r.question_id, courseId: r.course_id });

function parseOptions(raw: unknown, type: string): string[] {
  try { const v = typeof raw === 'string' ? JSON.parse(raw) : raw; if (Array.isArray(v) && v.length) return v.map(String); } catch { /* fall through */ }
  return type === 'true_false' ? ['True', 'False'] : [];
}

/** A quiz question a learner can be reviewed on: auto-graded, and not from a certification exam (those stay a one-off, so a pass means something). */
const QUIZ_QUESTIONS_SQL = `
  SELECT q.id, q.quiz_id, q.question_text, q.question_type, q.options, q.correct_answer, q.explanation, z.course_id
  FROM academy_quiz_questions q JOIN academy_quizzes z ON z.id = q.quiz_id
  WHERE q.quiz_id = ? AND q.question_type != 'short_answer' AND COALESCE(z.is_certification_exam, 0) = 0`;

/** Records the questions of one finished quiz attempt: new ones are seeded (wrong = due now, right = back in 3 days), repeats get a lapse if wrong. */
export async function seedFromAttempt(db: D1Database, userId: string, quizId: string, answers: Record<string, unknown>, attemptDay: string): Promise<number> {
  const { results: qs } = await db.prepare(QUIZ_QUESTIONS_SQL).bind(quizId).all();
  let touched = 0;
  for (const q of (qs || []) as any[]) {
    if (!(q.id in answers)) continue; // an unanswered question teaches nothing
    const correct = gradeQuestion(q, answers[q.id]).correct;
    const existing = await db.prepare("SELECT id, ease, interval_days, reps, lapses, due_on FROM academy_review_items WHERE user_id = ? AND source = 'quiz' AND question_id = ?").bind(userId, q.id).first() as any;
    if (!existing) {
      const s = seedState(correct, attemptDay);
      await db.prepare("INSERT OR IGNORE INTO academy_review_items (id, user_id, source, question_id, course_id, ease, interval_days, reps, lapses, due_on, created_at) VALUES (?, ?, 'quiz', ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(crypto.randomUUID(), userId, q.id, q.course_id, s.ease, s.intervalDays, s.reps, s.lapses, s.dueOn, new Date().toISOString()).run();
      touched++;
    } else if (!correct) {
      const s = lapseInQuiz({ ease: existing.ease, intervalDays: existing.interval_days, reps: existing.reps, lapses: existing.lapses, dueOn: existing.due_on }, attemptDay);
      await db.prepare('UPDATE academy_review_items SET interval_days = ?, reps = ?, lapses = ?, due_on = ? WHERE id = ?').bind(s.intervalDays, s.reps, s.lapses, s.dueOn, existing.id).run();
      touched++;
    }
  }
  return touched;
}

/** Quizzes taken before the queue existed: when a learner has no items yet, build them from their past attempts, oldest first. */
export async function backfillIfEmpty(db: D1Database, userId: string): Promise<void> {
  const any = await db.prepare('SELECT 1 AS ok FROM academy_review_items WHERE user_id = ? LIMIT 1').bind(userId).first();
  if (any) return;
  const { results } = await db.prepare('SELECT quiz_id, answers, attempted_at FROM academy_quiz_attempts WHERE user_id = ? ORDER BY attempted_at ASC LIMIT 200').bind(userId).all();
  for (const a of (results || []) as any[]) {
    let answers: Record<string, unknown> = {};
    try { answers = JSON.parse(a.answers) || {}; } catch { continue; }
    await seedFromAttempt(db, userId, a.quiz_id, answers, String(a.attempted_at).slice(0, 10));
  }
}

/** Adds recap questions (Phase 3) the learner has not met yet: due today, since the learner has not seen them. No-op until that table exists. */
export async function addRecapItems(db: D1Database, userId: string, today: string): Promise<void> {
  const { results: courses } = await db.prepare("SELECT course_id FROM academy_enrollments WHERE user_id = ? AND status = 'active'").bind(userId).all();
  const recap = await recapQuestionsForCourses(db, ((courses || []) as any[]).map(c => c.course_id));
  for (const q of recap) {
    await db.prepare("INSERT OR IGNORE INTO academy_review_items (id, user_id, source, question_id, course_id, ease, interval_days, reps, lapses, due_on, created_at) VALUES (?, ?, 'recap', ?, ?, 2.5, 0, 0, 0, ?, ?)")
      .bind(crypto.randomUUID(), userId, q.id, q.courseId, today, new Date().toISOString()).run();
  }
}

/** Items for courses the learner is still in. A question from a course they are no longer enrolled in is not asked. */
async function liveItems(db: D1Database, userId: string): Promise<ItemRow[]> {
  const { results } = await db.prepare(`
    SELECT i.id, i.source, i.question_id, i.course_id, i.ease, i.interval_days, i.reps, i.lapses, i.due_on
    FROM academy_review_items i
    WHERE i.user_id = ? AND (i.course_id IS NULL OR EXISTS (SELECT 1 FROM academy_enrollments e WHERE e.user_id = i.user_id AND e.course_id = i.course_id AND e.status = 'active'))
  `).bind(userId).all();
  return (results || []) as ItemRow[];
}

async function questionFor(db: D1Database, row: ItemRow): Promise<ReviewQuestion | null> {
  if (row.source === 'recap') return recapQuestionById(db, row.question_id);
  const q = await db.prepare(`SELECT q.id, q.question_text, q.question_type, q.options, q.correct_answer, q.explanation, z.course_id
    FROM academy_quiz_questions q JOIN academy_quizzes z ON z.id = q.quiz_id WHERE q.id = ? AND q.question_type != 'short_answer' AND COALESCE(z.is_certification_exam, 0) = 0`).bind(row.question_id).first() as any;
  if (!q) return null;
  const type = q.question_type === 'multi_select' ? 'multi_select' : q.question_type === 'true_false' ? 'true_false' : 'mcq';
  return { id: q.id, source: 'quiz', courseId: q.course_id, text: q.question_text, type, options: parseOptions(q.options, type), correctAnswer: q.correct_answer, explanation: q.explanation || null };
}

/** The dashboard card and the next session. The questions never include the right answer: that comes back from `answerReview`. */
export async function reviewOverview(db: D1Database, userId: string, today = todayUtc(), limit = SESSION_SIZE, withQuestions = true) {
  await backfillIfEmpty(db, userId);
  await addRecapItems(db, userId, today);
  const rows = await liveItems(db, userId);
  const items = rows.map(toRow);
  const dueTotal = items.filter(i => i.dueOn <= today).length;
  const upcoming = items.filter(i => i.dueOn > today).map(i => i.dueOn).sort()[0] ?? null;
  const picked = withQuestions ? selectQueue(items, today, limit) : [];
  const byId = new Map(rows.map(r => [r.id, r]));
  const questions: any[] = [];
  for (const p of picked) {
    const q = await questionFor(db, byId.get(p.id)!);
    if (!q) continue; // the question was removed by its author
    let courseTitle: string | null = null;
    if (q.courseId) courseTitle = ((await db.prepare('SELECT title FROM academy_courses WHERE id = ?').bind(q.courseId).first()) as any)?.title ?? null;
    questions.push({ itemId: p.id, source: q.source, text: q.text, type: q.type, options: q.options, courseTitle, isRepeat: p.lapses > 0 });
  }
  return { ...queueSummary(dueTotal, upcoming, today, limit), totalItems: items.length, questions };
}

export type AnswerOutcome = { ok: true; correct: boolean; correctAnswer: string | string[]; explanation: string | null; nextDueOn: string; nextInDays: number } | { ok: false; status: number; error: string };

/** Grades one review answer on the server, moves the item's schedule, and counts it for today's log. Only an item that is due can be answered. */
export async function answerReview(db: D1Database, userId: string, itemId: string, answer: unknown, today = todayUtc()): Promise<AnswerOutcome> {
  const row = await db.prepare('SELECT id, source, question_id, course_id, ease, interval_days, reps, lapses, due_on FROM academy_review_items WHERE id = ? AND user_id = ?').bind(itemId, userId).first() as ItemRow | null;
  if (!row) return { ok: false, status: 404, error: 'That review question was not found.' };
  if (row.due_on > today) return { ok: false, status: 409, error: 'This question is not due yet.' };
  const q = await questionFor(db, row);
  if (!q) return { ok: false, status: 404, error: 'That question is no longer available.' };

  const grade = gradeQuestion({ question_type: q.type, correct_answer: q.correctAnswer }, answer);
  const next = scheduleAnswer(toState(row), grade.correct, today);
  await db.prepare('UPDATE academy_review_items SET ease = ?, interval_days = ?, reps = ?, lapses = ?, due_on = ?, last_reviewed_on = ? WHERE id = ?')
    .bind(next.ease, next.intervalDays, next.reps, next.lapses, next.dueOn, today, row.id).run();
  await db.prepare(`INSERT INTO academy_review_log (user_id, day, answered, correct) VALUES (?, ?, 1, ?)
    ON CONFLICT(user_id, day) DO UPDATE SET answered = answered + 1, correct = correct + excluded.correct`).bind(userId, today, grade.correct ? 1 : 0).run();
  return { ok: true, correct: grade.correct, correctAnswer: grade.correctAnswer, explanation: q.explanation, nextDueOn: next.dueOn, nextInDays: next.intervalDays };
}

// Grading rules for one quiz question, shared by the final submit and the "Check" step, so the two can never disagree.

export interface GradableQuestion { question_type?: string | null; correct_answer: string | null }
export interface QuestionGrade { correct: boolean; correctAnswer: string | string[] }

/** A multi-select answer is stored as a JSON list; compare as sorted sets of strings. */
export function normalizeSet(v: unknown): string[] {
  try {
    const arr = typeof v === 'string' ? JSON.parse(v) : v;
    return Array.isArray(arr) ? [...arr].map(String).sort() : [];
  } catch { return []; }
}

/** Grades an auto-graded question (not short answer). */
export function gradeQuestion(q: GradableQuestion, userAnswer: unknown): QuestionGrade {
  if (q.question_type === 'multi_select') {
    const correct = normalizeSet(q.correct_answer);
    const given = normalizeSet(userAnswer);
    return { correct: correct.length > 0 && correct.length === given.length && correct.every((c, i) => c === given[i]), correctAnswer: correct };
  }
  // 'mcq' and 'true_false' are an exact match against one stored answer.
  return { correct: userAnswer === q.correct_answer, correctAnswer: q.correct_answer || '' };
}

/**
 * A quiz may show the right answer after each question unless it is a certification exam, where the pass has to mean something. For every other
 * quiz the review after submitting shows the answers anyway, and the attempts allowed (3 by default) are for learning, not for gatekeeping.
 */
export function allowsInstantFeedback(quiz: { is_certification_exam?: number | null }): boolean {
  return !quiz.is_certification_exam;
}

// Small rules for taking a quiz one question at a time. Pure, so they are unit-tested.

export type QuizAnswer = string | string[];
interface Q { id: string; question_type?: string }

/** Whether a question has an answer worth moving on with: a choice, at least one box ticked, or some text. */
export function isAnswered(q: Q | undefined, a: QuizAnswer | undefined): boolean {
  if (!q || a === undefined || a === null) return false;
  if (q.question_type === 'multi_select') return Array.isArray(a) && a.length > 0;
  if (Array.isArray(a)) return a.length > 0;
  return a.trim().length > 0;
}

export function answeredCount(questions: Q[], answers: Record<string, QuizAnswer>): number {
  return questions.filter(q => isAnswered(q, answers[q.id])).length;
}

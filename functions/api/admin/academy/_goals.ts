// Q13, X5: learning goals. Each lesson has 2 or 3 goals in the course plan, its quizzes test those goals, the final assessment covers every goal
// (so the certificate means what it says), and no goal repeats one that a prerequisite course already teaches. Pure functions; _goalsDb.ts collects the facts.

import type { Finding } from './_publishCheck';

export const MIN_GOALS = 2;
export const MAX_GOALS = 3;

/** The form a goal is compared in: case, spacing and end punctuation do not matter. */
export const normGoal = (s: string) => String(s || '').toLowerCase().replace(/\s+/g, ' ').replace(/[.;:!?,\s]+$/, '').trim();

export interface GoalLesson { lessonId: string; title: string; moduleId: string | null; goals: string[] }
export interface GoalQuiz { id: string; title: string; moduleId: string | null; final: boolean; questionIds: string[] }
export interface GoalLink { questionId: string; lessonId: string; goal: string }
export interface PrereqFact { courseId: string; title: string; status: 'live' | 'not_live'; enforcement: string; goals: string[] }
export interface GoalFacts {
  lessons: GoalLesson[];
  quizzes: GoalQuiz[];
  links: GoalLink[];
  hasCertificate: boolean;
  prerequisites: PrereqFact[];
}

export interface GoalState { goal: string; tested: number; inFinal: boolean; taughtBy: string | null }
export interface LessonGoals { lessonId: string; title: string; count: number; goals: GoalState[] }
export interface Coverage { lessons: LessonGoals[]; hasFinal: boolean; findings: Finding[] }

const WORD = /[a-z0-9]+/g;
const STOP = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with', 'how', 'what', 'when', 'why', 'is', 'are', 'be', 'their', 'its', 'it', 'your', 'you', 'that', 'this', 'from', 'by', 'as', 'at']);
const wordsOf = (s: string) => new Set((normGoal(s).match(WORD) || []).filter(w => !STOP.has(w)));

/** Whether two goals say the same thing: the same words once small words are left out, or nearly so (4 in 5 shared). */
export function sameGoal(a: string, b: string): boolean {
  if (normGoal(a) === normGoal(b)) return true;
  const x = wordsOf(a), y = wordsOf(b);
  if (x.size < 2 || y.size < 2) return false;
  let both = 0; for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both) >= 0.8;
}

/** The final assessment: the quizzes marked as the certification exam. */
export function finalQuizzes(quizzes: GoalQuiz[]): GoalQuiz[] { return quizzes.filter(q => q.final); }

const names = (ls: { title: string }[]) => [...new Set(ls.map(l => l.title))].slice(0, 6);
const n = (c: number, one: string, many = one + 's') => `${c} ${c === 1 ? one : many}`;

export function goalCoverage(f: GoalFacts): Coverage {
  const questionQuiz = new Map<string, GoalQuiz>();
  for (const q of f.quizzes) for (const id of q.questionIds) questionQuiz.set(id, q);
  const finals = finalQuizzes(f.quizzes);
  const hasFinal = finals.some(q => q.questionIds.length > 0);

  const lessons: LessonGoals[] = f.lessons.map(l => {
    const goals = l.goals.filter(g => normGoal(g));
    return {
      lessonId: l.lessonId, title: l.title, count: goals.length,
      goals: goals.map(g => {
        const mine = f.links.filter(k => k.lessonId === l.lessonId && normGoal(k.goal) === normGoal(g) && questionQuiz.has(k.questionId));
        const prereq = f.prerequisites.find(p => p.goals.some(pg => sameGoal(pg, g)));
        return {
          goal: g,
          tested: mine.filter(k => !questionQuiz.get(k.questionId)!.final).length,
          inFinal: mine.some(k => questionQuiz.get(k.questionId)!.final),
          taughtBy: prereq ? prereq.title : null,
        };
      }),
    };
  });

  const out: Finding[] = [];
  const add = (x: Finding) => out.push(x);
  const noGoals = lessons.filter(l => l.count === 0);
  if (noGoals.length) add({ id: 'goals-none', level: 'warn', area: 'course', text: `${n(noGoals.length, 'lesson')} with no learning goal in the plan. Each lesson needs ${MIN_GOALS} or ${MAX_GOALS}.`, lessons: names(noGoals) });
  const few = lessons.filter(l => l.count > 0 && l.count < MIN_GOALS), many = lessons.filter(l => l.count > MAX_GOALS);
  if (few.length) add({ id: 'goals-few', level: 'warn', area: 'course', text: `${n(few.length, 'lesson')} with only one learning goal. Each lesson needs ${MIN_GOALS} or ${MAX_GOALS}.`, lessons: names(few) });
  if (many.length) add({ id: 'goals-many', level: 'warn', area: 'course', text: `${n(many.length, 'lesson')} with more than ${MAX_GOALS} learning goals. Split the lesson, or keep the ${MAX_GOALS} that matter most.`, lessons: names(many) });

  const untested = lessons.flatMap(l => l.goals.filter(g => !g.tested).map(g => ({ title: l.title, goal: g.goal })));
  if (untested.length) add({ id: 'goals-untested', level: 'warn', area: 'quiz', text: `${n(untested.length, 'learning goal')} no quiz question tests yet, for example "${untested[0].goal}" (${untested[0].title}). Link a question to it in the quiz editor.`, lessons: names(untested) });

  if (f.hasCertificate) {
    if (!hasFinal) add({ id: 'goals-no-final', level: 'warn', area: 'quiz', text: 'The course gives a certificate but has no final assessment, so nothing checks that a learner reached every goal. Mark a quiz as the certification exam.', lessons: [] });
    else {
      const missing = lessons.flatMap(l => l.goals.filter(g => !g.inFinal).map(g => ({ title: l.title, goal: g.goal })));
      if (missing.length) add({ id: 'goals-final', level: 'warn', area: 'quiz', text: `The final assessment leaves out ${n(missing.length, 'learning goal')}, for example "${missing[0].goal}" (${missing[0].title}). The certificate should cover every goal.`, lessons: names(missing) });
    }
  }

  // X5: prerequisites
  const gone = f.prerequisites.filter(p => p.status !== 'live');
  if (gone.length) add({ id: 'prereq-not-live', level: 'warn', area: 'course', text: `${n(gone.length, 'prerequisite course')} ${gone.length === 1 ? 'is' : 'are'} not live on the school site yet${gone.some(p => p.enforcement === 'hard') ? ', and learners cannot enroll here until a required one is' : ''}: ${gone.map(p => p.title).slice(0, 3).join(', ')}.`, lessons: [] });
  const repeats = lessons.flatMap(l => l.goals.filter(g => g.taughtBy).map(g => ({ title: l.title, goal: g.goal, by: g.taughtBy! })));
  if (repeats.length) add({ id: 'prereq-repeat', level: 'warn', area: 'course', text: `${n(repeats.length, 'learning goal')} ${repeats.length === 1 ? 'repeats' : 'repeat'} what a prerequisite course already teaches, for example "${repeats[0].goal}" (${repeats[0].by}). Drop it, or make it build on that course.`, lessons: names(repeats) });

  return { lessons, hasFinal, findings: out };
}

/** The goals a quiz question can be linked to: for a module quiz, the lessons of that module; for the final assessment or a course quiz, every lesson. */
export function goalsInScope(f: Pick<GoalFacts, 'lessons'>, quiz: Pick<GoalQuiz, 'moduleId' | 'final'>, lessonIds: string[] = []): GoalLesson[] {
  const forQuiz = quiz.final || !quiz.moduleId ? f.lessons : f.lessons.filter(l => l.moduleId === quiz.moduleId || lessonIds.includes(l.lessonId));
  return forQuiz.filter(l => l.goals.some(g => normGoal(g)));
}

/** A question's new links, cleaned against the goals in scope: unknown lessons and goals are dropped, and each goal is kept once. */
export function cleanLinks(scope: GoalLesson[], links: { lessonId: string; goal: string }[]): { lessonId: string; goal: string }[] {
  const out: { lessonId: string; goal: string }[] = [];
  for (const k of links || []) {
    const l = scope.find(x => x.lessonId === k?.lessonId);
    const g = l?.goals.find(x => normGoal(x) === normGoal(String(k?.goal || '')));
    if (l && g && !out.some(o => o.lessonId === l.lessonId && normGoal(o.goal) === normGoal(g))) out.push({ lessonId: l.lessonId, goal: g });
  }
  return out.slice(0, 12);
}

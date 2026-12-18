// Q13, X5: which learning goals the course's quizzes test.
// GET  ?courseId=                 every lesson's goals, whether a quiz tests each one and whether the final assessment covers it, with the findings
// GET  ?courseId=&quizId=         the goals that quiz's questions can be linked to, and each question's current links
// POST { courseId, questionId, links: [{ lessonId, goal }] }   replaces the goals one question tests
import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { collectGoalFacts } from './_goalsDb';
import { cleanLinks, goalCoverage, goalsInScope } from './_goals';

interface Env { DB?: D1Database }
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  const q = new URL(request.url).searchParams;
  const courseId = q.get('courseId') || '', quizId = q.get('quizId') || '';
  if (!ID.test(courseId)) return errorResponse('courseId is required', 400);
  const f = await collectGoalFacts(db, courseId);
  if (!f) return errorResponse('Course not found', 404);
  if (quizId) {
    const quiz = f.quizzes.find(x => x.id === quizId);
    if (!quiz) return errorResponse('Quiz not found in this course', 404);
    const scope = goalsInScope(f, quiz, f.quizLessons.get(quiz.id) || []);
    const links: Record<string, { lessonId: string; goal: string }[]> = {};
    for (const k of f.links) if (quiz.questionIds.includes(k.questionId)) (links[k.questionId] ||= []).push({ lessonId: k.lessonId, goal: k.goal });
    return corsResponse({ final: quiz.final, lessons: scope.map(l => ({ lessonId: l.lessonId, title: l.title, goals: l.goals })), links });
  }
  const c = goalCoverage(f);
  return corsResponse({ lessons: c.lessons, hasFinal: c.hasFinal, hasCertificate: f.hasCertificate, findings: c.findings });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const courseId = String(body?.courseId || ''), questionId = String(body?.questionId || '');
  if (!ID.test(courseId) || !ID.test(questionId)) return errorResponse('courseId and questionId are required', 400);
  if (!Array.isArray(body?.links)) return errorResponse('links must be a list', 400);
  const f = await collectGoalFacts(db, courseId);
  if (!f) return errorResponse('Course not found', 404);
  const quiz = f.quizzes.find(x => x.questionIds.includes(questionId));
  if (!quiz) return errorResponse('Question not found in this course', 404);
  const links = cleanLinks(goalsInScope(f, quiz, f.quizLessons.get(quiz.id) || []), body.links);
  const now = new Date().toISOString();
  await db.batch([
    db.prepare('DELETE FROM academy_question_goals WHERE question_id = ?').bind(questionId),
    ...links.map(k => db.prepare('INSERT INTO academy_question_goals (question_id, lesson_id, goal, created_by, created_at) VALUES (?, ?, ?, ?, ?)').bind(questionId, k.lessonId, k.goal, admin.email, now)),
  ]);
  await logAdminAction(db, admin.email, 'academy.quiz.goals', 'quiz_question', questionId, { goals: links.length }, request);
  return corsResponse({ ok: true, links });
};

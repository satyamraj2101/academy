import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { toQuizQ } from './_quizEdit';
import { buildTagMessages, buildVariantMessages, clampVariantCount, parseTagSuggestions, parseVariants, questionsToTag } from './_quizConcepts';
import { cleanConcept } from '../../academy/_mastery';
import { runAi, type AiEnv } from './_aiText';

interface Env extends AiEnv { DB?: D1Database }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const WORKERS_DAILY_CAP = 15;

// POST { action: 'tags', quizId, all? }          -> { suggestions: [{ id, concept }], skipped, model }   or { unavailable }
// POST { action: 'variants', questionId, count } -> { variants: QuizQ[], model }                          or { unavailable }
// Both read the question(s) from the database (never trust the browser) and only SUGGEST. Nothing is written here: tags are applied by an author
// after review through the normal question endpoint, and a variant is saved by the browser as an unapproved AI draft that students cannot see.
// The free provider chain only (Gemini free keys, then Workers AI allowance); no paid model is reachable from here.
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden — insufficient permissions', 403);

  let body: any;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }

  if (body?.action === 'tags') {
    const quizId = typeof body.quizId === 'string' ? body.quizId : '';
    if (!quizId) return errorResponse('quizId is required', 400);
    const quiz = await db.prepare('SELECT course_id FROM academy_quizzes WHERE id = ?').bind(quizId).first() as any;
    if (!quiz) return errorResponse('Quiz not found', 404);
    const { results } = await db.prepare('SELECT * FROM academy_quiz_questions WHERE quiz_id = ? ORDER BY sort_order ASC').bind(quizId).all();
    const { questions, skipped } = questionsToTag(results as any[], body.all !== true);
    if (!questions.length) return errorResponse('Every question in this quiz already has a concept.', 400);
    const { results: known } = await db.prepare("SELECT DISTINCT q.concept FROM academy_quiz_questions q JOIN academy_quizzes z ON z.id = q.quiz_id WHERE z.course_id = ? AND q.concept IS NOT NULL AND TRIM(q.concept) <> ''").bind(quiz.course_id).all();
    const out = await runAi(env, db, buildTagMessages(questions, (known as any[]).map(k => cleanConcept(k.concept))), raw => parseTagSuggestions(raw, questions),
      { kind: 'quiz_concepts', workersDailyCap: WORKERS_DAILY_CAP, json: true });
    if ('unavailable' in out) return corsResponse({ unavailable: out.unavailable });
    await logAdminAction(db, admin.email, 'academy.quiz_concepts.suggest', 'quiz', quizId, { model: out.model, questions: questions.length }, request);
    return corsResponse({ suggestions: out.result.tags, dropped: out.result.dropped, skipped, model: out.model });
  }

  if (body?.action === 'variants') {
    const questionId = typeof body.questionId === 'string' ? body.questionId : '';
    if (!questionId) return errorResponse('questionId is required', 400);
    const row = await db.prepare('SELECT * FROM academy_quiz_questions WHERE id = ?').bind(questionId).first() as any;
    if (!row) return errorResponse('Question not found', 404);
    if ((row.question_type || 'mcq') === 'short_answer') return errorResponse('Variants are drafted for questions with a right answer, not written answers.', 400);
    if (row.origin === 'ai_variant') return errorResponse('Draft variants from a question an author wrote, not from another AI draft.', 400);
    const original = toQuizQ(row);
    const count = clampVariantCount(body.count);
    const out = await runAi(env, db, buildVariantMessages(original, cleanConcept(row.concept), count), raw => parseVariants(raw, original, count),
      { kind: 'quiz_variants', workersDailyCap: WORKERS_DAILY_CAP, json: true });
    if ('unavailable' in out) return corsResponse({ unavailable: out.unavailable });
    await logAdminAction(db, admin.email, 'academy.quiz_variants.draft', 'quiz_question', questionId, { model: out.model, count: out.result.variants.length }, request);
    return corsResponse({ variants: out.result.variants, dropped: out.result.dropped, model: out.model });
  }

  return errorResponse('Unknown action', 400);
};

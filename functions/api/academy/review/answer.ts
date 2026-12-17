import { Env, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../../auth/middleware';
import { answerReview } from '../_reviewStore';
import { touchStreak } from '../_gamification';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

// POST /api/academy/review/answer { itemId, answer }: graded here, so the schedule can only move on a real answer. Counts as activity for the streak.
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { db, user } = authResult.context;

  let body: { itemId?: string; answer?: unknown };
  try { body = await request.json() as typeof body; } catch { return errorResponse('Invalid JSON body', 400); }
  if (!body.itemId || body.answer === undefined || body.answer === null || body.answer === '') return errorResponse('Choose an answer first.', 400);

  const out = await answerReview(db, user.id, body.itemId, body.answer);
  if (!out.ok) return errorResponse(out.error, out.status);
  try { await touchStreak(db, user.id); } catch (e) { console.error('streak update failed', e); }
  const { ok: _ok, ...rest } = out;
  return corsResponse({ success: true, ...rest }, 200, request);
};

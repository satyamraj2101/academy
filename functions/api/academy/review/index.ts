import { Env, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../../auth/middleware';
import { reviewOverview } from '../_reviewStore';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

// GET /api/academy/review: the next review session (up to 5 questions, without their answers) and the numbers for the dashboard card.
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { db, user } = authResult.context;
  try {
    return corsResponse({ success: true, ...(await reviewOverview(db, user.id)) }, 200, request);
  } catch (e) {
    console.error('review overview failed', e);
    return errorResponse('Could not load your review questions.', 500);
  }
};

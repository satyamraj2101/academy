// GET  /api/academy/onboarding  -> where the student is in the first-sign-in questions, and whether they should open by themselves.
// POST /api/academy/onboarding  -> one action: { action: 'answer', role?, goal?, experience? } | { action: 'finish', diagnostic? }
//                                  | { action: 'update', role, goal, experience, diagnostic? } (settings) | { action: 'skip' } | { action: 'reopen' }
import { Env, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from './auth/middleware';
import { applyOnboarding, emptyOnboarding, shouldAutoShow, type OnboardingAction } from './_onboardingState';
import { countEnrollments, loadOnboarding, saveOnboarding } from './_pathService';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { user, db } = authResult.context;
  // Only students are asked; staff accounts are never interrupted.
  const isStudent = user.role === 'student';
  const state = await loadOnboarding(db, user.id);
  const show = isStudent && shouldAutoShow(state, state ? 0 : await countEnrollments(db, user.id));
  return corsResponse({ success: true, state: state ?? emptyOnboarding(), saved: !!state, show }, 200, request);
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { user, db } = authResult.context;

  let body: any;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400, request); }

  let state = (await loadOnboarding(db, user.id)) ?? emptyOnboarding();
  const steps: OnboardingAction[] = [];
  switch (body?.action) {
    case 'answer': steps.push({ type: 'answer', role: body.role, goal: body.goal, experience: body.experience }); break;
    case 'finish': steps.push({ type: 'finish', diagnostic: body.diagnostic ?? null }); break;
    case 'update': steps.push(
      { type: 'answer', role: body.role, goal: body.goal, experience: body.experience },
      { type: 'finish', diagnostic: body.diagnostic === undefined ? state.diagnostic : body.diagnostic });
      break;
    case 'skip': steps.push({ type: 'skip' }); break;
    case 'reopen': steps.push({ type: 'reopen' }); break;
    default: return errorResponse('Unknown action', 400, request);
  }
  for (const a of steps) {
    const r = applyOnboarding(state, a);
    if (r.error) return errorResponse(r.error, 400, request);
    state = r.state;
  }
  await saveOnboarding(db, user.id, state);
  return corsResponse({ success: true, state, saved: true, show: false }, 200, request);
};

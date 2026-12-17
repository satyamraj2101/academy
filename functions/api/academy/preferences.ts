import { Env, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from './auth/middleware';
import { loadPrefs, mergePrefs, savePrefs, EMAIL_KINDS } from './_prefs';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

// GET /api/academy/preferences: the learner's daily goal, leaderboard opt-in and email settings.
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { db, user } = authResult.context;
  return corsResponse({ success: true, preferences: await loadPrefs(db, user.id), emailKinds: EMAIL_KINDS }, 200, request);
};

// PUT /api/academy/preferences { dailyGoal?, leaderboardOptIn?, email?: { courses?, certificates?, reminders?, announcements? } }
export const onRequestPut: PagesFunction<Env> = async ({ request, env }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { db, user } = authResult.context;
  let body: unknown;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const next = mergePrefs(await loadPrefs(db, user.id), body);
  await savePrefs(db, user.id, next);
  return corsResponse({ success: true, preferences: next }, 200, request);
};

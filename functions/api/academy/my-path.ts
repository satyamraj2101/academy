// GET /api/academy/my-path -> the student's recommended course order, what is done, the next step and a one-line reason for each.
import { Env, corsResponse, corsOptionsResponse, verifyAcademyUser } from './auth/middleware';
import { geminiReasonWriter, reasonQuota } from './_pathModel';
import { getYourPath } from './_pathService';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { user, db } = authResult.context;
  const path = await getYourPath(db, user.id, { writeReasons: geminiReasonWriter(env), quota: reasonQuota(env, user.id) });
  return corsResponse({ success: true, ...path }, 200, request);
};

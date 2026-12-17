// POST /api/academy/certifications/notify { certificationId, on } -> remember (or forget) that the student wants to hear when registration opens.
import { Env, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../auth/middleware';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { user, db } = authResult.context;
  const { results } = await db.prepare('SELECT certification_id FROM academy_certification_interest WHERE user_id = ?').bind(user.id).all() as any;
  return corsResponse({ success: true, ids: (results as any[]).map(r => r.certification_id) }, 200, request);
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { user, db } = authResult.context;
  let body: any;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400, request); }
  const id = String(body?.certificationId || '').slice(0, 80);
  if (!/^[a-z0-9-]+$/i.test(id)) return errorResponse('Unknown certification', 400, request);
  if (body.on === false) await db.prepare('DELETE FROM academy_certification_interest WHERE user_id = ? AND certification_id = ?').bind(user.id, id).run();
  else await db.prepare('INSERT OR IGNORE INTO academy_certification_interest (user_id, certification_id, created_at) VALUES (?, ?, ?)').bind(user.id, id, new Date().toISOString()).run();
  return corsResponse({ success: true, on: body.on !== false }, 200, request);
};

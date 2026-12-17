// A student's private thumbs up or down on one Soomy answer. Only the student's own rating is stored against their id and read back to them.
import { Env, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../auth/middleware';

export const onRequestOptions: PagesFunction = async ({ request }) => corsOptionsResponse(request);

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAcademyUser(request, env);
  if ('error' in auth) return auth.error;
  const { user, db } = auth.context;
  let body: { messageId?: string; rating?: number };
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400, request); }
  const rating = Number(body.rating);
  if (!body.messageId || ![1, -1, 0].includes(rating)) return errorResponse('messageId and a rating of 1, -1 or 0 are required', 400, request);
  const m = await db.prepare(`SELECT id FROM academy_tutor_messages WHERE id = ? AND user_id = ? AND role = 'assistant'`).bind(body.messageId, user.id).first();
  if (!m) return errorResponse('Answer not found', 404, request);
  if (rating === 0) await db.prepare('DELETE FROM academy_tutor_feedback WHERE message_id = ? AND user_id = ?').bind(body.messageId, user.id).run();
  else await db.prepare('INSERT OR REPLACE INTO academy_tutor_feedback (message_id, user_id, rating, created_at) VALUES (?, ?, ?, ?)').bind(body.messageId, user.id, rating, new Date().toISOString()).run();
  return corsResponse({ ok: true, rating }, 200, request);
};

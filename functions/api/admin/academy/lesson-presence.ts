// R9: "someone else is editing this lesson". The lesson editor says it is open every 30 seconds; anyone else seen in the last 90 seconds is shown.
// POST   { lessonId }        I have it open: answers with the others who have it open
// DELETE ?lessonId=          I closed it
import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission } from '../middleware';

interface Env { DB?: D1Database }
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;
export const FRESH_SECONDS = 90;

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const lessonId = String(body?.lessonId || '');
  if (!ID.test(lessonId)) return errorResponse('lessonId is required', 400);
  const now = new Date();
  const since = new Date(now.getTime() - FRESH_SECONDS * 1000).toISOString();
  await db.batch([
    db.prepare('INSERT INTO academy_edit_presence (lesson_id, admin_email, seen_at) VALUES (?, ?, ?) ON CONFLICT(lesson_id, admin_email) DO UPDATE SET seen_at = excluded.seen_at').bind(lessonId, admin.email, now.toISOString()),
    db.prepare('DELETE FROM academy_edit_presence WHERE seen_at < ?').bind(new Date(now.getTime() - 3600_000).toISOString()),
  ]);
  const { results } = await db.prepare('SELECT p.admin_email AS email, p.seen_at, u.name AS name FROM academy_edit_presence p LEFT JOIN admin_users u ON lower(u.email) = lower(p.admin_email) WHERE p.lesson_id = ? AND p.admin_email != ? AND p.seen_at >= ? ORDER BY p.seen_at DESC')
    .bind(lessonId, admin.email, since).all();
  return corsResponse({ others: ((results || []) as any[]).map(r => ({ email: r.email, name: r.name || String(r.email).split('@')[0], seenAt: r.seen_at })) });
};

export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  const lessonId = new URL(request.url).searchParams.get('lessonId') || '';
  if (!ID.test(lessonId)) return errorResponse('lessonId is required', 400);
  await db.prepare('DELETE FROM academy_edit_presence WHERE lesson_id = ? AND admin_email = ?').bind(lessonId, admin.email).run();
  return corsResponse({ ok: true });
};

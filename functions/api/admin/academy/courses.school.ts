// The school build's version of /api/admin/academy/courses (see deploy/targets.json). The school lists courses and runs them:
// price, whether they are live, and the certificate switch. It cannot create a course or change what a course says. Course
// content is made and fixed in the studio and arrives through "Publish to production", so there is never a second copy to edit.
import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';

interface Env {
  DB?: D1Database;
  ADMIN_JWT_AUDIENCE?: string;
  ENV?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
}

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const result = await verifyAdminRequest(request, env);
  if ('error' in result) return result.error;
  const { context } = result;

  if (!hasPermission(context.admin, 'academy')) {
    return errorResponse('Forbidden — insufficient permissions', 403);
  }

  const { db } = context;
  const url = new URL(request.url);
  const id = url.searchParams.get('id');
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(url.searchParams.get('pageSize') || '25', 10) || 25));
  const offset = (page - 1) * pageSize;

  if (id) {
    const course = await db.prepare(`
      SELECT c.*, u.full_name as instructor_name, u.email as instructor_email
      FROM academy_courses c LEFT JOIN academy_users u ON c.instructor_id = u.id
      WHERE c.id = ?
    `).bind(id).first();
    if (!course) return errorResponse('Course not found', 404);
    return corsResponse(course);
  }

  const { results } = await db
    .prepare(`
      SELECT c.*, u.full_name as instructor_name, u.email as instructor_email,
        (SELECT COUNT(*) FROM academy_enrollments e WHERE e.course_id = c.id AND e.status = 'active') as students
      FROM academy_courses c LEFT JOIN academy_users u ON c.instructor_id = u.id
      ORDER BY c.created_at DESC LIMIT ? OFFSET ?
    `)
    .bind(pageSize, offset)
    .all();

  const countRow = await db.prepare('SELECT COUNT(*) as total FROM academy_courses').first() as any;
  return corsResponse({ courses: results, total: countRow?.total ?? 0, page, pageSize });
};

/** The only fields the school may change, and how each is checked. */
export function cleanSettings(body: any): { ok: true; id: string; set: Record<string, string | number | null> } | { ok: false; error: string } {
  const id = typeof body?.id === 'string' ? body.id : '';
  if (!id) return { ok: false, error: 'Missing course id' };
  const set: Record<string, string | number | null> = {};
  for (const key of ['price_usd', 'price_inr'] as const) {
    if (body[key] === undefined) continue;
    const n = Number(body[key]);
    if (!Number.isInteger(n) || n < 0 || n > 100_000_000) return { ok: false, error: `${key} must be a whole number of cents (or paise), zero or more` };
    set[key] = n;
  }
  if (body.status !== undefined) {
    if (body.status !== 'published' && body.status !== 'draft') return { ok: false, error: 'status must be published or draft' };
    set.status = body.status;
  }
  if (body.has_certification !== undefined) set.has_certification = body.has_certification ? 1 : 0;
  if (body.certification_name !== undefined) {
    const name = typeof body.certification_name === 'string' ? body.certification_name.trim() : '';
    if (name.length > 160) return { ok: false, error: 'certification_name is too long' };
    set.certification_name = name || null;
  }
  if (Object.keys(set).length === 0) return { ok: false, error: 'Nothing to change' };
  return { ok: true, id, set };
}

export const onRequestPut: PagesFunction<Env> = async ({ request, env }) => {
  const result = await verifyAdminRequest(request, env);
  if ('error' in result) return result.error;
  const { context } = result;

  if (!hasPermission(context.admin, 'academy')) {
    return errorResponse('Forbidden — insufficient permissions', 403);
  }

  const { db, admin } = context;

  let body: any;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const clean = cleanSettings(body);
  if ('error' in clean) return errorResponse(clean.error, 400);

  try {
    const existing = await db.prepare('SELECT status, title FROM academy_courses WHERE id = ?').bind(clean.id).first() as any;
    if (!existing) return errorResponse('Course not found', 404);

    const cols = Object.keys(clean.set);
    await db.prepare(`UPDATE academy_courses SET ${cols.map(c => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
      .bind(...cols.map(c => clean.set[c]), new Date().toISOString(), clean.id)
      .run();

    await logAdminAction(db, admin.email, 'academy.course.settings', 'course', clean.id, clean.set, request);

    // Newly published (wasn't published before): let every active student know.
    if (clean.set.status === 'published' && existing.status !== 'published') {
      // One set-based statement (a per-user loop blew the free plan's ~50 queries/request cap).
      await db.prepare(`
        INSERT INTO academy_notifications (id, user_id, title, message, action_url, is_read, created_at)
        SELECT lower(hex(randomblob(16))), id, ?, ?, ?, 0, ? FROM academy_users WHERE is_active = 1
          AND NOT EXISTS (SELECT 1 FROM academy_notifications n WHERE n.user_id = academy_users.id AND n.title = ? AND n.action_url = ?)
      `).bind('New course available', `"${existing.title}" just went live — check it out.`, `/courses/${clean.id}`, new Date().toISOString(), 'New course available', `/courses/${clean.id}`).run();
    }

    return corsResponse({ success: true });
  } catch {
    return errorResponse('Failed to update course', 500);
  }
};

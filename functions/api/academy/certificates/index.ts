import { loadCertificateStatus } from '../_courseCompletion';
import { Env, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../auth/middleware';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { user, db } = authResult.context;

  const { results } = await db.prepare(`
    SELECT c.credential_id, c.issued_at, crs.id as course_id, crs.title as course_title, crs.thumbnail_url
    FROM academy_user_certificates c
    JOIN academy_courses crs ON c.course_id = crs.id
    WHERE c.user_id = ? AND COALESCE(c.status, 'valid') = 'valid'
    ORDER BY c.issued_at DESC
  `).bind(user.id).all();

  // A certificate is derived from completion: it is listed only while the student's course is really complete.
  // A stray row for a course shown at 0% (an old exam path) is kept in the database but never shown as earned.
  const earned: any[] = [];
  for (const row of (results || []) as any[]) {
    const { status } = await loadCertificateStatus(db, user.id, row.course_id);
    if (status.eligible) earned.push(row);
  }

  return corsResponse({ success: true, certificates: earned }, 200, request);
};

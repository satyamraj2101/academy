// Admin: the certificate ledger. Lists every certificate with its status, and lets an academy admin
//   - revoke a certificate (with an internal reason),
//   - reissue one after a verified name correction (the old one is revoked and points to the new one),
//   - issue a missing one (backfill) when the student has earned it under the current rule.
// Issuing always goes through the same eligibility rule as the student path (utils/certificates.ts); an admin cannot
// create a certificate for someone who has not finished the course. Every change is written to the admin audit log and
// to academy_certificate_events. Service keys (MCP, job runner) can read the ledger but cannot change it.
import { verifyAdminRequest, hasPermission, logAdminAction, corsResponse, corsOptionsResponse, errorResponse } from '../middleware';
import { checkCertificateEligibility, issueCertificate, normalizeCredentialId, revokeCertificate, type CertificateEnv } from '../../utils/certificates';

interface Env extends CertificateEnv {
  DB?: D1Database;
  ADMIN_JWT_AUDIENCE?: string;
  ENV?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
}

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const result = await verifyAdminRequest(request, env);
  if ('error' in result) return result.error;
  const { db, admin } = result.context;
  if (!hasPermission(admin, 'academy') && admin.role !== 'service') return errorResponse('Forbidden', 403);

  const { results } = await db.prepare(`
    SELECT c.credential_id, c.issued_at, c.metadata_json, COALESCE(c.status, 'valid') AS status, c.revoked_at, c.revoked_reason,
           c.replaced_by_credential_id, c.basis, c.user_id, c.course_id,
           u.email AS user_email, u.full_name AS user_name, crs.title AS course_title,
           crs.status AS course_status, crs.is_published AS course_published, crs.has_certification,
           (SELECT COUNT(l.id) FROM academy_lessons l JOIN academy_modules m ON l.module_id = m.id
              WHERE m.course_id = c.course_id AND l.is_published = 1) AS lessons_total,
           (SELECT COUNT(DISTINCT p.lesson_id) FROM academy_lesson_progress p JOIN academy_lessons l ON p.lesson_id = l.id
              JOIN academy_modules m ON l.module_id = m.id
              WHERE m.course_id = c.course_id AND l.is_published = 1 AND p.user_id = c.user_id AND p.completed = 1) AS lessons_done
    FROM academy_user_certificates c
    JOIN academy_users u ON c.user_id = u.id
    JOIN academy_courses crs ON c.course_id = crs.id
    ORDER BY c.issued_at DESC
  `).all();

  const certificates = (results as any[]).map(r => {
    let printedName: string | null = null;
    try { const m = JSON.parse(r.metadata_json || '{}'); printedName = m.holderName ?? m.studentName ?? null; } catch { /* ignore */ }
    const published = r.course_status === 'published' || r.course_published === 1;
    const total = Number(r.lessons_total || 0);
    const done = Number(r.lessons_done || 0);
    // A quick check of each certificate against today's rule, so wrongly issued ones (e.g. at 0% progress, or from a
    // draft course) can be found and revoked. Certification exams are checked only when issuing, not here.
    const problems: string[] = [];
    if (!published) problems.push('course is not published');
    if (!r.has_certification) problems.push('course does not offer a certificate');
    if (total === 0 || done < total) problems.push(`student completed ${done} of ${total} lessons`);
    return {
      id: r.credential_id,
      student: r.user_name,
      studentEmail: r.user_email,
      printedName,
      course: r.course_title,
      dateIssued: r.issued_at,
      status: r.status,
      basis: r.basis || 'v1',
      revokedAt: r.revoked_at,
      revokedReason: r.revoked_reason,
      replacedBy: r.replaced_by_credential_id,
      meetsRuleNow: problems.length === 0,
      problems,
    };
  });

  // Students who show as finished but hold no valid certificate: candidates for a backfill (action 'issue', which
  // re-checks the rule first, so a stale progress number cannot produce a certificate).
  const { results: missingRows } = await db.prepare(`
    SELECT e.user_id, e.course_id, u.full_name AS user_name, u.email AS user_email, crs.title AS course_title
    FROM academy_enrollments e
    JOIN academy_users u ON e.user_id = u.id
    JOIN academy_courses crs ON e.course_id = crs.id
    WHERE e.status = 'active' AND e.progress_percent >= 100 AND crs.has_certification = 1
      AND (crs.status = 'published' OR crs.is_published = 1)
      AND NOT EXISTS (SELECT 1 FROM academy_user_certificates c
                      WHERE c.user_id = e.user_id AND c.course_id = e.course_id AND COALESCE(c.status, 'valid') = 'valid')
    LIMIT 200
  `).all();
  const missing = (missingRows as any[]).map(r => ({ userId: r.user_id, courseId: r.course_id, student: r.user_name, studentEmail: r.user_email, course: r.course_title }));

  return corsResponse({ certificates, missing });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const result = await verifyAdminRequest(request, env);
  if ('error' in result) return result.error;
  const { db, admin } = result.context;
  if (admin.role === 'service' || !hasPermission(admin, 'academy')) return errorResponse('Forbidden: only an academy admin can change certificates', 403);

  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return errorResponse('Invalid JSON body', 400); }
  const action = body.action;
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';

  if (action === 'revoke') {
    const credentialId = normalizeCredentialId(body.credentialId);
    if (!credentialId) return errorResponse('credentialId is required', 400);
    if (reason.length < 5) return errorResponse('Give a reason (at least 5 characters). It is kept internally and never shown publicly.', 400);
    const done = await revokeCertificate(db, credentialId, reason, admin.email);
    if (!done) return errorResponse('No valid certificate with that code', 404);
    await logAdminAction(db, admin.email, 'certificate_revoked', 'certificate', credentialId, { reason }, request);
    return corsResponse({ success: true, revoked: credentialId });
  }

  if (action === 'reissue') {
    // For a verified name correction: the old certificate is revoked and a new one is issued under the same rule.
    const credentialId = normalizeCredentialId(body.credentialId);
    const holderName = typeof body.holderName === 'string' ? body.holderName.trim().replace(/\s+/g, ' ') : '';
    if (!credentialId) return errorResponse('credentialId is required', 400);
    if (holderName.length < 2 || holderName.length > 120) return errorResponse('holderName must be 2 to 120 characters', 400);
    if (reason.length < 5) return errorResponse('Give a reason (at least 5 characters), e.g. how the name was verified', 400);

    const old = await db.prepare("SELECT user_id, course_id FROM academy_user_certificates WHERE credential_id = ? AND COALESCE(status, 'valid') = 'valid'")
      .bind(credentialId).first() as any;
    if (!old) return errorResponse('No valid certificate with that code', 404);
    const eligibility = await checkCertificateEligibility(db, old.user_id, old.course_id);
    if (!eligibility.eligible) return errorResponse(`Cannot reissue: ${eligibility.reason}. Revoke it instead if it was issued wrongly.`, 409);

    await revokeCertificate(db, credentialId, `Reissued: ${reason}`, admin.email);
    const issued = await issueCertificate(db, old.user_id, old.course_id, env, { basis: 'admin_backfill', holderName, actor: admin.email });
    if (!issued.credentialId) {
      // put the old one back rather than leave the student with nothing
      await db.prepare("UPDATE academy_user_certificates SET status = 'valid', revoked_at = NULL, revoked_reason = NULL, revoked_by = NULL WHERE credential_id = ?").bind(credentialId).run();
      await db.prepare("UPDATE certificates SET status = 'valid' WHERE id = (SELECT certificate_id FROM academy_user_certificates WHERE credential_id = ?)").bind(credentialId).run();
      return errorResponse(`Could not reissue: ${issued.reason}`, 409);
    }
    await db.prepare('UPDATE academy_user_certificates SET replaced_by_credential_id = ? WHERE credential_id = ?').bind(issued.credentialId, credentialId).run();
    await logAdminAction(db, admin.email, 'certificate_reissued', 'certificate', credentialId, { reason, newCredentialId: issued.credentialId }, request);
    return corsResponse({ success: true, revoked: credentialId, issued: issued.credentialId });
  }

  if (action === 'issue') {
    // Backfill: a student who finished before certificates were switched on, or whose certificate failed to issue.
    const userId = typeof body.userId === 'string' ? body.userId : '';
    const courseId = typeof body.courseId === 'string' ? body.courseId : '';
    if (!userId || !courseId) return errorResponse('userId and courseId are required', 400);
    const issued = await issueCertificate(db, userId, courseId, env, { basis: 'admin_backfill', actor: admin.email });
    if (!issued.credentialId) return errorResponse(`Not issued: ${issued.reason}`, 409);
    await logAdminAction(db, admin.email, 'certificate_issued', 'certificate', issued.credentialId, { userId, courseId }, request);
    return corsResponse({ success: true, issued: issued.credentialId });
  }

  return errorResponse('Unknown action. Use revoke, reissue or issue.', 400);
};

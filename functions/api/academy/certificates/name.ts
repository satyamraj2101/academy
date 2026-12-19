// The name a student wants printed on their certificates. They confirm it at enrolment, before the course starts,
// so a later profile edit never changes a certificate. Once a valid certificate carries the name, the student can no
// longer change it here: a correction goes through an admin reissue, which revokes the old certificate.
import { Env, CORS_HEADERS, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../auth/middleware';
import { normalizeCertificateName } from '../../utils/certificates';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

async function hasValidCertificate(db: D1Database, userId: string): Promise<boolean> {
  const row = await db.prepare(
    "SELECT 1 AS x FROM academy_user_certificates WHERE user_id = ? AND COALESCE(status, 'valid') = 'valid' LIMIT 1"
  ).bind(userId).first();
  return !!row;
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { user, db } = authResult.context;

  const row = await db.prepare('SELECT full_name, certificate_name, certificate_name_confirmed_at FROM academy_users WHERE id = ?')
    .bind(user.id).first() as any;
  const confirmed = !!(row?.certificate_name && row?.certificate_name_confirmed_at);
  return new Response(JSON.stringify({
    success: true,
    certificateName: confirmed ? row.certificate_name : null,
    suggestedName: confirmed ? row.certificate_name : (row?.full_name ?? ''),
    confirmedAt: confirmed ? row.certificate_name_confirmed_at : null,
    locked: confirmed && await hasValidCertificate(db, user.id),
  }), { status: 200, headers: CORS_HEADERS });
};

export const onRequestPut: PagesFunction<Env> = async ({ request, env }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { user, db } = authResult.context;

  let body: any;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const name = normalizeCertificateName(body?.name);
  if (!name) return errorResponse('Enter your full name as you want it on your certificate, using letters only.', 400);

  const row = await db.prepare('SELECT certificate_name, certificate_name_confirmed_at FROM academy_users WHERE id = ?').bind(user.id).first() as any;
  if (row?.certificate_name_confirmed_at && row.certificate_name === name) {
    return new Response(JSON.stringify({ success: true, certificateName: name, confirmedAt: row.certificate_name_confirmed_at }), { status: 200, headers: CORS_HEADERS });
  }
  if (row?.certificate_name_confirmed_at && await hasValidCertificate(db, user.id)) {
    return errorResponse('Your name is already on an issued certificate. Contact support to correct it.', 409);
  }

  const now = new Date().toISOString();
  await db.prepare('UPDATE academy_users SET certificate_name = ?, certificate_name_confirmed_at = ?, updated_at = ? WHERE id = ?')
    .bind(name, now, now, user.id).run();
  return new Response(JSON.stringify({ success: true, certificateName: name, confirmedAt: now }), { status: 200, headers: CORS_HEADERS });
};

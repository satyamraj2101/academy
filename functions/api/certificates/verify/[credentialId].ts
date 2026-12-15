import { Env, corsOptionsResponse, errorResponse } from '../../academy/auth/middleware';
import { checkStoredCertificate, keyringFrom, normalizeCredentialId } from '../../utils/certificates';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

// Public, so anyone (an employer, a client) can check a certificate code. It shows only what the certificate itself
// says, read from the signed record frozen at issue time: never the student's current profile, email or internal ids.
const PUBLIC_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: PUBLIC_HEADERS });

export const onRequestGet: PagesFunction<Env> = async ({ env, params }) => {
  const credentialId = normalizeCredentialId(params.credentialId);
  if (!credentialId) return reply({ error: 'Certificate not found' }, 404);
  if (!env.DB) return errorResponse('Database not configured', 500);

  const cert = await env.DB.prepare(`
    SELECT credential_id, signature, metadata_json, key_id, issued_at,
           COALESCE(status, 'valid') AS status, revoked_at, replaced_by_credential_id
    FROM academy_user_certificates
    WHERE credential_id = ?
  `).bind(credentialId).first() as any;
  if (!cert) return reply({ error: 'Certificate not found' }, 404);

  const checked = await checkStoredCertificate(cert, keyringFrom(env));
  if (!checked.signatureValid) {
    // a record whose seal does not check out: say so, and show nothing it claims
    return reply({ valid: false, status: 'unverifiable', credentialId });
  }

  const base = {
    credentialId,
    holderName: checked.holderName,
    studentName: checked.holderName, // older front ends read this name
    courseTitle: checked.courseTitle,
    issuedAt: checked.issuedAt,
    issuer: checked.issuer,
    issuerCin: checked.issuerCin,
  };
  if (cert.status === 'revoked') {
    return reply({ ...base, valid: false, status: 'revoked', revokedAt: cert.revoked_at, replacedBy: cert.replaced_by_credential_id || null });
  }
  return reply({ ...base, valid: true, status: 'valid' });
};

import { Env, errorResponse } from '../../academy/auth/middleware';
import { generateCertificateHtml } from '../../utils/pdf';
import { checkStoredCertificate, keyringFrom, normalizeCredentialId } from '../../utils/certificates';

const html = (body: string, status: number) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } });

export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  const credentialId = normalizeCredentialId(params.credentialId);
  if (!credentialId) return html('Certificate not found', 404);
  if (!env.DB) return errorResponse('Database not configured', 500);

  const cert = await env.DB.prepare(`
    SELECT credential_id, signature, metadata_json, key_id, issued_at, COALESCE(status, 'valid') AS status
    FROM academy_user_certificates
    WHERE credential_id = ?
  `).bind(credentialId).first() as any;
  if (!cert) return html('Certificate not found', 404);

  // Only a valid, sealed certificate can be printed, and it prints exactly what was signed at issue time.
  const checked = await checkStoredCertificate(cert, keyringFrom(env));
  if (cert.status === 'revoked') return html('This certificate has been revoked and can no longer be downloaded.', 410);
  if (!checked.signatureValid) return html('This certificate could not be verified, so it cannot be downloaded.', 409);

  // the verify link points at the site that served this page (dev or prod), not a hard-coded host
  const origin = new URL(request.url).origin;
  return html(generateCertificateHtml({
    credentialId,
    studentName: checked.holderName || '',
    courseTitle: checked.courseTitle || '',
    issuedAt: checked.issuedAt,
    verifyUrl: `${origin}/certifications?verify=${credentialId}`,
    issuerName: checked.issuer,
    issuerCin: checked.issuerCin,
    signatoryName: checked.signatoryName,
    signatoryTitle: checked.signatoryTitle,
    footnote: env.CERTIFICATE_FOOTNOTE,
  }), 200);
};

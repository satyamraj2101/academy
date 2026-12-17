// functions/api/utils/certificates.ts
// Uses HMAC-SHA256 for v1 certificate verification.
//
// UPGRADE PATH TO ASYMMETRIC (v2): 
// In the future, replace this HMAC implementation with RSASSA-PKCS1-v1_5 or ECDSA. 
// Generate a key pair, store the private key securely (e.g., in a secure vault), 
// and publish the public key at a well-known endpoint (e.g., /.well-known/jwks.json).
// The signature would then be verifiable by any third party without needing the backend secret.

import { loadCertificateStatus, type CertificateReason } from '../academy/_courseCompletion';

export async function generateCredentialId(): Promise<string> {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const array = new Uint8Array(10);
  crypto.getRandomValues(array);
  let result = 'CERT-';
  for (const byte of array) {
    result += chars[byte % chars.length];
  }
  return result;
}

export async function signCertificate(data: Record<string, any>, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  
  // Sort keys to ensure consistent JSON stringification
  const sortedKeys = Object.keys(data).sort();
  const sortedData: Record<string, any> = {};
  for (const k of sortedKeys) {
    sortedData[k] = data[k];
  }
  
  const dataString = JSON.stringify(sortedData);
  const signatureBuffer = await crypto.subtle.sign(
    'HMAC',
    keyMaterial,
    encoder.encode(dataString)
  );
  
  const hashArray = Array.from(new Uint8Array(signatureBuffer));
  const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  return hashHex;
}

export async function verifyCertificate(data: Record<string, any>, signature: string, secret: string): Promise<boolean> {
  const expectedSignature = await signCertificate(data, secret);
  return expectedSignature === signature;
}

// Issues a signed certificate the first time a student has really finished a course: every published lesson complete
// (watch time, exercises, quizzes) and, when the course has a final assessment, that assessment passed. The rule lives in
// _courseCompletion.ts and is re-derived here from the database on every call, so no caller can issue a certificate for a
// course the student has not completed (a passed exam alone, or a stale stored percent, is not enough).
// Idempotent: returns null when one already exists, when the course offers none, when it is not yet earned, or when
// CERTIFICATE_SECRET is not configured. Use certificateOutcome() for the reason.
export async function issueCertificateIfEligible(
  db: D1Database,
  userId: string,
  courseId: string,
  certificateSecret: string | undefined,
  opts: { quizAttemptId?: string } = {}
): Promise<string | null> {
  if (!certificateSecret) return null;

  const course = await db.prepare('SELECT title, certification_name FROM academy_courses WHERE id = ?').bind(courseId).first() as any;
  if (!course) return null;

  const { status } = await loadCertificateStatus(db, userId, courseId);
  if (!status.eligible) return null;

  const existing = await db.prepare('SELECT id FROM academy_user_certificates WHERE user_id = ? AND course_id = ?').bind(userId, courseId).first();
  if (existing) return null;

  const user = await db.prepare('SELECT full_name FROM academy_users WHERE id = ?').bind(userId).first() as any;
  if (!user) return null;

  const credentialId = await generateCredentialId();
  const issuedAt = new Date().toISOString();
  const metadata: Record<string, any> = { studentName: user.full_name, courseTitle: course.certification_name || course.title, issuedAt };
  if (opts.quizAttemptId) metadata.quizAttemptId = opts.quizAttemptId;
  const signature = await signCertificate(metadata, certificateSecret);

  const legacyCertId = crypto.randomUUID();
  await db.prepare(`
    INSERT INTO certificates (id, student_name, course_name, issue_date, status)
    VALUES (?, ?, ?, ?, 'valid')
  `).bind(legacyCertId, user.full_name, course.title, issuedAt).run();

  await db.prepare(`
    INSERT INTO academy_user_certificates (id, user_id, certificate_id, course_id, quiz_attempt_id, issued_at, credential_id, signature, metadata_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(crypto.randomUUID(), userId, legacyCertId, courseId, opts.quizAttemptId || null, issuedAt, credentialId, signature, JSON.stringify(metadata)).run();

  return credentialId;
}

/** What to tell the student about the certificate right after a lesson or quiz: issued, already had it, or why not. */
export async function certificateOutcome(db: D1Database, userId: string, courseId: string, justIssued: string | null): Promise<{ state: 'issued' | 'have' | CertificateReason | 'unavailable'; message: string; credentialId: string | null }> {
  if (justIssued) return { state: 'issued', message: 'Your certificate is ready.', credentialId: justIssued };
  const { status } = await loadCertificateStatus(db, userId, courseId);
  if (!status.eligible) return { state: status.reason, message: status.message, credentialId: null };
  const row = await db.prepare('SELECT credential_id FROM academy_user_certificates WHERE user_id = ? AND course_id = ?').bind(userId, courseId).first() as any;
  if (row) return { state: 'have', message: 'You already have this certificate.', credentialId: row.credential_id };
  return { state: 'unavailable', message: 'Your certificate is being prepared. It will appear on the Certificates tab.', credentialId: null };
}

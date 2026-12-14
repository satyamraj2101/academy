// functions/api/utils/certificates.ts
//
// Issuing, signing and checking SpotCLM Academy certificates.
//
// What makes a certificate authentic here:
//   1. It is issued only by the server, only when the student has earned it (see checkCertificateEligibility).
//   2. What it says (holder name, course title, date, credential code, student, course, basis, issuer) is frozen at issue
//      time and signed with HMAC-SHA256 using a secret only the server holds. Verification shows that frozen, signed
//      record, never the student's current profile name, so a later name change cannot alter a certificate.
//   3. It can be revoked (and reissued for a name correction) by an admin, with a reason and an audit trail.
//   4. Every certificate records which signing key signed it (key_id), so the secret can be rotated without breaking
//      certificates already issued.
//
// HMAC is a server-side seal: only SpotCLM's server can check it. It is not a "digital signature" in the sense of the
// IT Act 2000 (that needs an asymmetric key pair and a certifying authority). Third-party verifiable signatures
// (Ed25519 / Open Badges 3.0) are a later step; the signed payload below already has the fields that will need.

export const CREDENTIAL_PREFIX = 'CERT-';
// Crockford base32: no I, L, O or U, so codes are easy to read aloud and type. 32 symbols = no modulo bias from a byte.
export const CREDENTIAL_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CREDENTIAL_LENGTH = 10; // 32^10 ≈ 1.1e15 possible codes

export type CertificateBasis = 'course_completion' | 'certification_exam' | 'admin_backfill';

export interface CertificateEnv {
  CERTIFICATE_SECRET?: string;
  /** Label of the current key, stored with each certificate. Defaults to 'k1'. Change it whenever CERTIFICATE_SECRET changes. */
  CERTIFICATE_KEY_ID?: string;
  /** Retired keys that still verify old certificates: "k1:oldsecret,k2:oldersecret". */
  CERTIFICATE_PREVIOUS_SECRETS?: string;
  /** Who issues the certificate, as printed on it, e.g. the company's registered name. */
  CERTIFICATE_ISSUER_NAME?: string;
}

export const DEFAULT_ISSUER = 'SpotCLM Academy';

/** The signed record (version 2). Field names are part of the signature; do not rename. */
export interface CertificateClaims {
  v: 2;
  credentialId: string;
  userId: string;
  courseId: string;
  holderName: string;
  courseTitle: string;
  issuedAt: string;
  basis: CertificateBasis;
  quizAttemptId: string | null;
  issuer: string;
  keyId: string;
}

// ---------------------------------------------------------------- codes

export function generateCredentialId(): string {
  const bytes = new Uint8Array(CREDENTIAL_LENGTH);
  crypto.getRandomValues(bytes);
  let out = CREDENTIAL_PREFIX;
  for (const b of bytes) out += CREDENTIAL_ALPHABET[b & 31];
  return out;
}

/** Tidies what a person typed into the verify box. Returns null for anything that cannot be a credential code. */
export function normalizeCredentialId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const id = raw.trim().toUpperCase();
  return /^CERT-[A-Z0-9]{6,24}$/.test(id) ? id : null;
}

// ---------------------------------------------------------------- signing

/** JSON with keys sorted at every level, so the same record always gives the same bytes. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const obj = value as Record<string, unknown>;
  return '{' + Object.keys(obj).filter(k => obj[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + canonicalJson(obj[k])).join(',') + '}';
}

async function hmacHex(secret: string, text: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(text));
  return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time comparison of two hex strings. */
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** v1 signing, kept only to verify certificates issued before version 2 (top-level keys sorted). */
export async function signCertificate(data: Record<string, any>, secret: string): Promise<string> {
  const sorted: Record<string, any> = {};
  for (const k of Object.keys(data).sort()) sorted[k] = data[k];
  return hmacHex(secret, JSON.stringify(sorted));
}

export async function verifyCertificate(data: Record<string, any>, signature: string, secret: string): Promise<boolean> {
  return timingSafeEqualHex(await signCertificate(data, secret), signature);
}

export async function signClaims(claims: CertificateClaims, secret: string): Promise<string> {
  return hmacHex(secret, 'spotclm-certificate:v2\n' + canonicalJson(claims));
}

export interface Keyring { current: { id: string; secret: string } | null; byId: Map<string, string> }

export function keyringFrom(env: CertificateEnv): Keyring {
  const byId = new Map<string, string>();
  for (const part of (env.CERTIFICATE_PREVIOUS_SECRETS || '').split(',')) {
    const i = part.indexOf(':');
    if (i > 0) byId.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
  }
  const current = env.CERTIFICATE_SECRET ? { id: (env.CERTIFICATE_KEY_ID || 'k1').trim(), secret: env.CERTIFICATE_SECRET } : null;
  if (current) byId.set(current.id, current.secret);
  return { current, byId };
}

export interface StoredCertificate {
  credential_id: string;
  signature: string | null;
  metadata_json: string | null;
  key_id?: string | null;
  issued_at: string;
}

export interface CheckedCertificate {
  signatureValid: boolean;
  holderName: string | null;
  courseTitle: string | null;
  issuedAt: string;
  issuer: string;
}

/**
 * Checks a stored certificate's seal and returns what the certificate says, read from the signed record.
 * v2 records are checked with the key named in key_id. v1 records (no credential id inside) are tried against every key.
 */
export async function checkStoredCertificate(row: StoredCertificate, keyring: Keyring): Promise<CheckedCertificate> {
  const fail: CheckedCertificate = { signatureValid: false, holderName: null, courseTitle: null, issuedAt: row.issued_at, issuer: DEFAULT_ISSUER };
  if (!row.signature || !row.metadata_json) return fail;
  let meta: any;
  try { meta = JSON.parse(row.metadata_json); } catch { return fail; }
  if (!meta || typeof meta !== 'object') return fail;

  if (meta.v === 2) {
    const keyId = row.key_id || meta.keyId;
    const secret = keyring.byId.get(keyId);
    // the signed record must be about this very credential and key: a signature copied from another row does not verify
    if (!secret || meta.credentialId !== row.credential_id || meta.keyId !== keyId) return fail;
    const ok = timingSafeEqualHex(await signClaims(meta as CertificateClaims, secret), row.signature);
    return ok ? { signatureValid: true, holderName: meta.holderName, courseTitle: meta.courseTitle, issuedAt: meta.issuedAt, issuer: meta.issuer || DEFAULT_ISSUER } : fail;
  }

  // v1: { studentName, courseTitle, issuedAt[, quizAttemptId] }
  for (const secret of keyring.byId.values()) {
    if (await verifyCertificate(meta, row.signature, secret)) {
      return { signatureValid: true, holderName: meta.studentName ?? null, courseTitle: meta.courseTitle ?? null, issuedAt: meta.issuedAt || row.issued_at, issuer: DEFAULT_ISSUER };
    }
  }
  return fail;
}

// ---------------------------------------------------------------- eligibility

export interface Eligibility { eligible: boolean; reason?: string; title?: string }

/**
 * The one rule for who gets a certificate. Every issue path (finishing the last lesson, passing a certification exam,
 * an admin backfill or reissue) goes through it:
 *   - the course exists, offers a certificate and is published (draft and test courses never issue)
 *   - the student has an active enrolment
 *   - the course has at least one published lesson and the student has completed every published lesson
 *   - if the course has certification exams, the student has passed each of them
 */
export async function checkCertificateEligibility(db: D1Database, userId: string, courseId: string): Promise<Eligibility> {
  const course = await db.prepare(
    'SELECT title, has_certification, certification_name, status, is_published FROM academy_courses WHERE id = ?'
  ).bind(courseId).first() as any;
  if (!course) return { eligible: false, reason: 'course not found' };
  if (!course.has_certification) return { eligible: false, reason: 'course does not offer a certificate' };
  if (!(course.status === 'published' || course.is_published === 1)) return { eligible: false, reason: 'course is not published' };

  const enrolment = await db.prepare(
    "SELECT id FROM academy_enrollments WHERE user_id = ? AND course_id = ? AND status = 'active'"
  ).bind(userId, courseId).first();
  if (!enrolment) return { eligible: false, reason: 'no active enrolment' };

  const counts = await db.prepare(`
    SELECT
      (SELECT COUNT(l.id) FROM academy_lessons l JOIN academy_modules m ON l.module_id = m.id
        WHERE m.course_id = ?1 AND l.is_published = 1) AS total,
      (SELECT COUNT(DISTINCT p.lesson_id) FROM academy_lesson_progress p
        JOIN academy_lessons l ON p.lesson_id = l.id JOIN academy_modules m ON l.module_id = m.id
        WHERE m.course_id = ?1 AND l.is_published = 1 AND p.user_id = ?2 AND p.completed = 1) AS done,
      (SELECT COUNT(q.id) FROM academy_quizzes q WHERE q.course_id = ?1 AND q.is_certification_exam = 1
        AND NOT EXISTS (SELECT 1 FROM academy_quiz_attempts a WHERE a.quiz_id = q.id AND a.user_id = ?2 AND a.passed = 1)) AS exams_open
  `).bind(courseId, userId).first() as any;
  const total = Number(counts?.total || 0);
  const done = Number(counts?.done || 0);
  if (total === 0) return { eligible: false, reason: 'course has no published lessons' };
  if (done < total) return { eligible: false, reason: `completed ${done} of ${total} lessons` };
  if (Number(counts?.exams_open || 0) > 0) return { eligible: false, reason: 'certification exam not passed' };

  return { eligible: true, title: course.certification_name || course.title };
}

// ---------------------------------------------------------------- issuing

export interface IssueOptions {
  basis: CertificateBasis;
  quizAttemptId?: string | null;
  /** Name to print, for an admin reissue after a verified name correction. Defaults to the profile name. */
  holderName?: string;
  actor?: string;
}

export interface IssueResult { credentialId: string | null; reason?: string }

/**
 * Issues a signed certificate when the student has earned it. Safe to call every time progress changes: it does
 * nothing when a valid certificate already exists or the student is not eligible. Refuses (and logs) when no signing
 * key is configured, so a missing secret can never produce an unsigned certificate.
 */
export async function issueCertificate(db: D1Database, userId: string, courseId: string, env: CertificateEnv, opts: IssueOptions): Promise<IssueResult> {
  const keyring = keyringFrom(env);
  if (!keyring.current) {
    console.error('certificate not issued: CERTIFICATE_SECRET is not set');
    return { credentialId: null, reason: 'signing key not configured' };
  }

  const existing = await db.prepare(
    "SELECT credential_id FROM academy_user_certificates WHERE user_id = ? AND course_id = ? AND COALESCE(status, 'valid') = 'valid'"
  ).bind(userId, courseId).first();
  if (existing) return { credentialId: null, reason: 'already has a valid certificate' };

  const eligibility = await checkCertificateEligibility(db, userId, courseId);
  if (!eligibility.eligible) return { credentialId: null, reason: eligibility.reason };

  const user = await db.prepare('SELECT full_name FROM academy_users WHERE id = ?').bind(userId).first() as any;
  const holderName = (opts.holderName ?? user?.full_name ?? '').trim();
  if (!holderName) return { credentialId: null, reason: 'student has no name' };

  const credentialId = generateCredentialId();
  const issuedAt = new Date().toISOString();
  const claims: CertificateClaims = {
    v: 2, credentialId, userId, courseId, holderName, courseTitle: eligibility.title!, issuedAt,
    basis: opts.basis, quizAttemptId: opts.quizAttemptId ?? null,
    issuer: (env.CERTIFICATE_ISSUER_NAME || DEFAULT_ISSUER).trim(), keyId: keyring.current.id,
  };
  const signature = await signClaims(claims, keyring.current.secret);
  const legacyCertId = crypto.randomUUID();

  try {
    await db.batch([
      db.prepare("INSERT INTO certificates (id, student_name, course_name, issue_date, status) VALUES (?, ?, ?, ?, 'valid')")
        .bind(legacyCertId, holderName, claims.courseTitle, issuedAt),
      db.prepare(`
        INSERT INTO academy_user_certificates
          (id, user_id, certificate_id, course_id, quiz_attempt_id, issued_at, credential_id, signature, metadata_json, status, key_id, basis)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'valid', ?, ?)
      `).bind(crypto.randomUUID(), userId, legacyCertId, courseId, claims.quizAttemptId, issuedAt, credentialId, signature,
        JSON.stringify(claims), claims.keyId, claims.basis),
      db.prepare('INSERT INTO academy_certificate_events (id, credential_id, event, actor, details, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), credentialId, 'issued', opts.actor || 'system', JSON.stringify({ basis: claims.basis, courseId }), issuedAt),
    ]);
  } catch (err) {
    // the unique index on (user_id, course_id) for valid certificates: another request issued one a moment ago
    if (/UNIQUE/i.test(String((err as Error)?.message))) return { credentialId: null, reason: 'already has a valid certificate' };
    throw err;
  }
  return { credentialId };
}

/** Kept for existing callers: issues on course completion and returns the new code, or null. */
export async function issueCertificateIfEligible(db: D1Database, userId: string, courseId: string, env: CertificateEnv): Promise<string | null> {
  return (await issueCertificate(db, userId, courseId, env, { basis: 'course_completion' })).credentialId;
}

/** Revokes a valid certificate. The reason stays internal. Returns false when there was nothing valid to revoke. */
export async function revokeCertificate(db: D1Database, credentialId: string, reason: string, actor: string, replacedBy: string | null = null): Promise<boolean> {
  const now = new Date().toISOString();
  const res = await db.prepare(`
    UPDATE academy_user_certificates
    SET status = 'revoked', revoked_at = ?, revoked_reason = ?, revoked_by = ?, replaced_by_credential_id = ?
    WHERE credential_id = ? AND COALESCE(status, 'valid') = 'valid'
  `).bind(now, reason, actor, replacedBy, credentialId).run();
  const changed = Number((res as any)?.meta?.changes ?? 0) > 0;
  if (changed) {
    await db.batch([
      db.prepare("UPDATE certificates SET status = 'revoked' WHERE id = (SELECT certificate_id FROM academy_user_certificates WHERE credential_id = ?)").bind(credentialId),
      db.prepare('INSERT INTO academy_certificate_events (id, credential_id, event, actor, details, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), credentialId, replacedBy ? 'reissued' : 'revoked', actor, JSON.stringify({ reason, replacedBy }), now),
    ]);
  }
  return changed;
}

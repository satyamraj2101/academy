// @vitest-environment node
// Certificate issuing, signing, verifying and revoking, run against a real SQLite database built from every migration
// in migrations/ (node:sqlite behind a small D1-shaped adapter), so the SQL itself is tested, not a mock of it.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const state = vi.hoisted(() => ({ userId: 'u1', role: 'student' }));
vi.mock('../../functions/api/academy/auth/middleware', async importOriginal => ({
  ...(await importOriginal<any>()),
  verifyAcademyUser: async (_req: Request, env: any) => ({ context: { user: { id: state.userId, email: 'x@y.z', role: state.role, partnerStatus: 'none' }, db: env.DB } }),
}));
vi.mock('../../functions/api/admin/middleware', () => ({
  verifyAdminRequest: async (_req: Request, env: any) => ({ context: { admin: { email: 'admin@spotclm.test', role: 'admin', permissions: ['academy'] }, db: env.DB } }),
  hasPermission: (a: any, p: string) => a.role === 'superadmin' || a.permissions.includes(p),
  logAdminAction: async () => {},
  corsOptionsResponse: () => new Response(),
  corsResponse: (b: unknown, status = 200) => new Response(JSON.stringify(b), { status }),
  errorResponse: (error: string, status = 400) => new Response(JSON.stringify({ error }), { status }),
}));

import {
  generateCredentialId, normalizeCredentialId, CREDENTIAL_ALPHABET, issueCertificate, issueCertificateIfEligible,
  checkStoredCertificate, keyringFrom, signCertificate, revokeCertificate, canonicalJson, normalizeCertificateName,
} from '../../functions/api/utils/certificates';
import { onRequestGet as verifyGet } from '../../functions/api/certificates/verify/[credentialId]';
import { onRequestGet as downloadGet } from '../../functions/api/certificates/download/[credentialId]';
import { onRequestPost as enrolPost } from '../../functions/api/academy/enrollments/index';
import { onRequestGet as adminGet, onRequestPost as adminPost } from '../../functions/api/admin/academy/certificates';
import { onRequestGet as nameGet, onRequestPut as namePut } from '../../functions/api/academy/certificates/name';
import { onRequestPost as createOrderPost } from '../../functions/api/academy/payments/create-order';
import { onRequestDelete as adminUserDelete } from '../../functions/api/academy/admin/users/[id]';

// ---------------------------------------------------------------- a D1-shaped wrapper around node:sqlite

function d1(sqlite: DatabaseSync): D1Database {
  const stmt = (sql: string, args: unknown[] = []) => {
    const params = args.map(a => (a === undefined ? null : typeof a === 'boolean' ? (a ? 1 : 0) : a)) as any[];
    return {
      bind: (...a: unknown[]) => stmt(sql, a),
      first: async () => (sqlite.prepare(sql).get(...params) as any) ?? null,
      all: async () => ({ results: sqlite.prepare(sql).all(...params) }),
      run: async () => { const r = sqlite.prepare(sql).run(...params); return { meta: { changes: Number(r.changes) } }; },
    };
  };
  const api = {
    prepare: (sql: string) => stmt(sql),
    batch: async (stmts: any[]) => {
      sqlite.exec('BEGIN');
      try { const out = []; for (const s of stmts) out.push(await s.run()); sqlite.exec('COMMIT'); return out; }
      catch (e) { sqlite.exec('ROLLBACK'); throw e; }
    },
    withSession: () => api,
  };
  return api as unknown as D1Database;
}

const MIGRATIONS = join(__dirname, '../../migrations');
let sqlite: DatabaseSync;
let db: D1Database;
const ENV = { CERTIFICATE_SECRET: 'test-secret-one', CERTIFICATE_KEY_ID: 'k1', CERTIFICATE_ISSUER_NAME: 'SpotCLM Test Pvt Ltd' };
const now = '2026-12-01T00:00:00.000Z';

function seed({ published = true, cert = true, lessons = 2, exam = false, priceUsd = 0 } = {}) {
  sqlite.exec(`INSERT INTO academy_users (id, email, password_hash, full_name, created_at, updated_at) VALUES
    ('u1', 'asha@example.com', 'x', 'Asha Verma', '${now}', '${now}'), ('u2', 'ravi@example.com', 'x', 'Ravi Kumar', '${now}', '${now}')`);
  sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, category, has_certification, certification_name, status, is_published, price_usd, price_inr, created_at, updated_at)
    VALUES ('c1', 'CLM Foundations', 'd', 'Beginner', '2h', 'clm', ${cert ? 1 : 0}, NULL, '${published ? 'published' : 'draft'}', ${published ? 1 : 0}, ${priceUsd}, ${priceUsd * 80}, '${now}', '${now}')`);
  sqlite.exec(`INSERT INTO academy_modules (id, course_id, title, sort_order) VALUES ('m1', 'c1', 'M', 1)`);
  for (let i = 1; i <= lessons; i++) sqlite.exec(`INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_published) VALUES ('l${i}', 'm1', 'L${i}', 'text', ${i}, 1)`);
  // an unpublished lesson must never count towards completion
  sqlite.exec(`INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_published) VALUES ('hidden', 'm1', 'Hidden', 'text', 99, 0)`);
  if (exam) sqlite.exec(`INSERT INTO academy_quizzes (id, course_id, title, is_certification_exam) VALUES ('q1', 'c1', 'Final exam', 1)`);
  sqlite.exec(`INSERT INTO academy_enrollments (id, user_id, course_id, enrolled_at, status) VALUES ('e1', 'u1', 'c1', '${now}', 'active')`);
}
const complete = (...ids: string[]) => ids.forEach(id => sqlite.exec(`INSERT INTO academy_lesson_progress (id, user_id, lesson_id, completed, completed_at) VALUES ('p-${id}', 'u1', '${id}', 1, '${now}')`));
const passExam = () => sqlite.exec(`INSERT INTO academy_quiz_attempts (id, user_id, quiz_id, score, answers, passed, attempted_at) VALUES ('a1', 'u1', 'q1', 90, '{}', 1, '${now}')`);
const row = (code: string) => sqlite.prepare('SELECT * FROM academy_user_certificates WHERE credential_id = ?').get(code) as any;
const verify = async (code: string, env: any = ENV) => {
  const r = await verifyGet({ env: { ...env, DB: db }, params: { credentialId: code }, request: new Request('https://academy.test/x') } as any);
  return { status: r.status, body: await r.json() as any };
};

beforeEach(() => {
  sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  for (const f of readdirSync(MIGRATIONS).filter(f => f.endsWith('.sql')).sort()) sqlite.exec(readFileSync(join(MIGRATIONS, f), 'utf8'));
  db = d1(sqlite);
  state.userId = 'u1';
  state.role = 'student';
});

describe('credential codes', () => {
  it('are CERT- plus 10 unambiguous characters, and differ every time', () => {
    const codes = new Set(Array.from({ length: 500 }, generateCredentialId));
    expect(codes.size).toBe(500);
    for (const c of codes) {
      expect(c).toMatch(/^CERT-[0-9A-Z]{10}$/);
      for (const ch of c.slice(5)) expect(CREDENTIAL_ALPHABET).toContain(ch);
      expect(c.slice(5)).not.toMatch(/[ILOU]/);
    }
  });
  it('accept what people type in the verify box, and refuse anything else', () => {
    expect(normalizeCredentialId('  cert-7k2q9xwm4b ')).toBe('CERT-7K2Q9XWM4B');
    expect(normalizeCredentialId("CERT-1' OR 1=1")).toBeNull();
    expect(normalizeCredentialId('SPC-2026-123')).toBeNull();
    expect(normalizeCredentialId(undefined)).toBeNull();
  });
  it('sign a canonical form that does not depend on key order', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [3, { f: 1, e: 0 }] } })).toBe('{"a":{"c":[3,{"e":0,"f":1}],"d":2},"b":1}');
  });
});

describe('who gets a certificate', () => {
  it('nobody, while lessons are unfinished: passing the certification exam alone is not enough (the 0% certificate seen on dev)', async () => {
    seed({ exam: true });
    passExam();
    const r = await issueCertificate(db, 'u1', 'c1', ENV, { basis: 'certification_exam', quizAttemptId: 'a1' });
    expect(r).toEqual({ credentialId: null, reason: 'completed 0 of 2 lessons' });
  });
  it('nobody, when the exam is not passed even though every lesson is done', async () => {
    seed({ exam: true });
    complete('l1', 'l2');
    expect((await issueCertificate(db, 'u1', 'c1', ENV, { basis: 'course_completion' })).reason).toBe('certification exam not passed');
  });
  it('nobody, on a draft course or a course with certificates switched off', async () => {
    seed({ published: false });
    complete('l1', 'l2');
    expect((await issueCertificate(db, 'u1', 'c1', ENV, { basis: 'course_completion' })).reason).toBe('course is not published');
    sqlite.exec("UPDATE academy_courses SET status = 'published', is_published = 1, has_certification = 0");
    expect((await issueCertificate(db, 'u1', 'c1', ENV, { basis: 'course_completion' })).reason).toBe('course does not offer a certificate');
  });
  it('nobody, without an active enrolment, or when the course has no published lessons', async () => {
    seed({ lessons: 0 });
    expect((await issueCertificate(db, 'u1', 'c1', ENV, { basis: 'course_completion' })).reason).toBe('course has no published lessons');
    expect((await issueCertificate(db, 'u2', 'c1', ENV, { basis: 'course_completion' })).reason).toBe('no active enrolment');
  });
  it('nobody, when the signing key is missing: no unsigned certificate is ever written', async () => {
    seed();
    complete('l1', 'l2');
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await issueCertificateIfEligible(db, 'u1', 'c1', {})).toBeNull();
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM academy_user_certificates').get()).toEqual({ n: 0 });
    spy.mockRestore();
  });
  it('the student who finished every published lesson and passed every exam, exactly once', async () => {
    seed({ exam: true });
    complete('l1', 'l2');
    passExam();
    const code = await issueCertificateIfEligible(db, 'u1', 'c1', ENV);
    expect(code).toMatch(/^CERT-/);
    expect(await issueCertificateIfEligible(db, 'u1', 'c1', ENV)).toBeNull();
    const r = row(code!);
    expect(r).toMatchObject({ status: 'valid', key_id: 'k1', basis: 'course_completion', user_id: 'u1', course_id: 'c1' });
    expect(JSON.parse(r.metadata_json)).toMatchObject({ v: 2, credentialId: code, holderName: 'Asha Verma', courseTitle: 'CLM Foundations', issuer: 'SpotCLM Test Pvt Ltd', keyId: 'k1' });
    const events = sqlite.prepare('SELECT event, actor FROM academy_certificate_events WHERE credential_id = ?').all(code!);
    expect(events).toEqual([{ event: 'issued', actor: 'system' }]);
  });
  it('the database refuses a second valid certificate for the same student and course', () => {
    seed();
    const ins = (id: string, code: string) => sqlite.exec(`INSERT INTO certificates (id) VALUES ('${id}');
      INSERT INTO academy_user_certificates (id, user_id, certificate_id, course_id, issued_at, credential_id) VALUES ('${id}', 'u1', '${id}', 'c1', '${now}', '${code}')`);
    ins('x1', 'CERT-AAAAAAAAAA');
    expect(() => ins('x2', 'CERT-BBBBBBBBBB')).toThrow(/UNIQUE/);
    sqlite.exec("UPDATE academy_user_certificates SET status = 'revoked' WHERE id = 'x1'");
    expect(() => ins('x3', 'CERT-CCCCCCCCCC')).not.toThrow();
  });
});

describe('the public verify page', () => {
  const issued = async () => { seed(); complete('l1', 'l2'); return (await issueCertificateIfEligible(db, 'u1', 'c1', ENV))!; };

  it('shows the signed record and nothing private', async () => {
    const code = await issued();
    const { status, body } = await verify(code.toLowerCase());
    expect(status).toBe(200);
    expect(body).toEqual({ valid: true, status: 'valid', credentialId: code, holderName: 'Asha Verma', studentName: 'Asha Verma', courseTitle: 'CLM Foundations', issuedAt: expect.any(String), issuer: 'SpotCLM Test Pvt Ltd', issuerCin: 'U62099OD2026PTC054995' });
    expect(JSON.stringify(body)).not.toMatch(/u1|asha@example|c1"|signature/);
  });
  it('keeps the name the certificate was issued in when the student later renames their profile', async () => {
    const code = await issued();
    sqlite.exec("UPDATE academy_users SET full_name = 'Someone Else' WHERE id = 'u1'");
    expect((await verify(code)).body.holderName).toBe('Asha Verma');
  });
  it('rejects an edited record, and a signature copied onto another certificate', async () => {
    const code = await issued();
    const meta = JSON.parse(row(code).metadata_json);
    sqlite.prepare('UPDATE academy_user_certificates SET metadata_json = ? WHERE credential_id = ?').run(JSON.stringify({ ...meta, holderName: 'Mallory' }), code);
    expect((await verify(code)).body).toEqual({ valid: false, status: 'unverifiable', credentialId: code });

    sqlite.prepare('UPDATE academy_user_certificates SET metadata_json = ? WHERE credential_id = ?').run(JSON.stringify(meta), code);
    expect((await verify(code)).body.valid).toBe(true);
    const stolen = row(code);
    sqlite.exec(`INSERT INTO certificates (id) VALUES ('fake'); INSERT INTO academy_user_certificates (id, user_id, certificate_id, course_id, issued_at, credential_id, signature, metadata_json, key_id, status)
      VALUES ('fake', 'u2', 'fake', 'c1', '${now}', 'CERT-FAKEFAKEFA', '${stolen.signature}', '${stolen.metadata_json.replace(/'/g, "''")}', 'k1', 'valid')`);
    expect((await verify('CERT-FAKEFAKEFA')).body.status).toBe('unverifiable');
  });
  it('fails safe when the server has no key: nothing is shown as valid', async () => {
    const code = await issued();
    expect((await verify(code, {})).body).toEqual({ valid: false, status: 'unverifiable', credentialId: code });
  });
  it('says not found for unknown or malformed codes', async () => {
    seed();
    expect((await verify('CERT-0000000000')).status).toBe(404);
    expect((await verify('not a code')).status).toBe(404);
  });
  it('still verifies certificates after the key is rotated, if the old key is kept as a previous key', async () => {
    const code = await issued();
    const rotated = { CERTIFICATE_SECRET: 'test-secret-two', CERTIFICATE_KEY_ID: 'k2', CERTIFICATE_PREVIOUS_SECRETS: 'k1:test-secret-one' };
    expect((await verify(code, rotated)).body.valid).toBe(true);
    expect((await verify(code, { CERTIFICATE_SECRET: 'test-secret-two', CERTIFICATE_KEY_ID: 'k2' })).body.valid).toBe(false);
  });
  it('still verifies certificates issued in the old v1 format', async () => {
    seed();
    const meta = { studentName: 'Old Student', courseTitle: 'CLM Foundations', issuedAt: now };
    const sig = await signCertificate(meta, ENV.CERTIFICATE_SECRET);
    sqlite.exec(`INSERT INTO certificates (id) VALUES ('old'); INSERT INTO academy_user_certificates (id, user_id, certificate_id, course_id, issued_at, credential_id, signature, metadata_json)
      VALUES ('old', 'u1', 'old', 'c1', '${now}', 'CERT-OLDV1OLDV1', '${sig}', '${JSON.stringify(meta)}')`);
    const checked = await checkStoredCertificate(row('CERT-OLDV1OLDV1'), keyringFrom(ENV));
    expect(checked).toMatchObject({ signatureValid: true, holderName: 'Old Student' });
    expect((await verify('CERT-OLDV1OLDV1')).body).toMatchObject({ valid: true, holderName: 'Old Student' });
  });
  it('shows a revoked certificate as revoked, and it can no longer be downloaded', async () => {
    const code = await issued();
    expect(await revokeCertificate(db, code, 'Issued by mistake', 'admin@spotclm.test')).toBe(true);
    expect(await revokeCertificate(db, code, 'again', 'admin@spotclm.test')).toBe(false);
    const { body } = await verify(code);
    expect(body).toMatchObject({ valid: false, status: 'revoked', revokedAt: expect.any(String) });
    expect(JSON.stringify(body)).not.toContain('Issued by mistake');
    const dl = await downloadGet({ env: { ...ENV, DB: db }, params: { credentialId: code }, request: new Request('https://academy.test/api/certificates/download/' + code) } as any);
    expect(dl.status).toBe(410);
  });
  it('prints the signed name, the issuer and a verify link on the site that served it', async () => {
    const code = await issued();
    sqlite.exec("UPDATE academy_users SET full_name = '<script>x</script>' WHERE id = 'u1'");
    const dl = await downloadGet({ env: { ...ENV, DB: db }, params: { credentialId: code }, request: new Request('https://academy.spotclm.com/api/certificates/download/' + code) } as any);
    const page = await dl.text();
    expect(dl.status).toBe(200);
    expect(page).toContain('Asha Verma');
    expect(page).not.toContain('<script>x</script>');
    expect(page).toContain(`https://academy.spotclm.com/certifications?verify=${code}`);
    expect(page).toContain('Issued by SpotCLM Test Pvt Ltd · CIN U62099OD2026PTC054995');
    expect(page).toContain('Rosalin Pani');
    expect(page).toContain('Director, SpotCLM Test Pvt Ltd');
    // no footnote unless one is configured, and no course hours
    expect(page).not.toContain('not a degree');
    expect(page).not.toMatch(/\bhours?\b/i);
  });
  it('prints the company name and CIN by default, and a footnote only when one is set', async () => {
    seed(); complete('l1', 'l2');
    const env = { CERTIFICATE_SECRET: 'test-secret-one', CERTIFICATE_KEY_ID: 'k1', CERTIFICATE_FOOTNOTE: 'Test footnote.' };
    const code = (await issueCertificateIfEligible(db, 'u1', 'c1', env))!;
    expect((await verify(code, env)).body).toMatchObject({ issuer: 'SpotCLM Technologies and Solutions Private Limited', issuerCin: 'U62099OD2026PTC054995' });
    const dl = await downloadGet({ env: { ...env, DB: db }, params: { credentialId: code }, request: new Request('https://academy.spotclm.com/x') } as any);
    const page = await dl.text();
    expect(page).toContain('Issued by SpotCLM Technologies and Solutions Private Limited · CIN U62099OD2026PTC054995');
    expect(page).toContain('Test footnote.');
  });
});

describe('admin ledger', () => {
  const post = async (body: unknown) => {
    const r = await adminPost({ request: new Request('https://x/api/admin/academy/certificates', { method: 'POST', body: JSON.stringify(body) }), env: { ...ENV, DB: db } } as any);
    return { status: r.status, body: await r.json() as any };
  };

  it('flags certificates that would not be issued today, and lists finished students with none', async () => {
    seed();
    sqlite.exec(`INSERT INTO certificates (id) VALUES ('bad'); INSERT INTO academy_user_certificates (id, user_id, certificate_id, course_id, issued_at, credential_id) VALUES ('bad', 'u1', 'bad', 'c1', '${now}', 'CERT-ZEROPCT000')`);
    sqlite.exec(`INSERT INTO academy_enrollments (id, user_id, course_id, enrolled_at, status, progress_percent) VALUES ('e2', 'u2', 'c1', '${now}', 'active', 100)`);
    const r = await adminGet({ request: new Request('https://x/api/admin/academy/certificates'), env: { ...ENV, DB: db } } as any);
    const body = await r.json() as any;
    expect(body.certificates[0]).toMatchObject({ id: 'CERT-ZEROPCT000', status: 'valid', meetsRuleNow: false, problems: ['student completed 0 of 2 lessons'] });
    expect(body.missing).toEqual([expect.objectContaining({ userId: 'u2', courseId: 'c1' })]);
  });
  it('revokes only with a reason', async () => {
    seed(); complete('l1', 'l2');
    const code = (await issueCertificateIfEligible(db, 'u1', 'c1', ENV))!;
    expect((await post({ action: 'revoke', credentialId: code })).status).toBe(400);
    expect((await post({ action: 'revoke', credentialId: code, reason: 'Refund given' })).status).toBe(200);
    expect(row(code).revoked_by).toBe('admin@spotclm.test');
  });
  it('reissues with a corrected name: the old code is revoked and points to the new one', async () => {
    seed(); complete('l1', 'l2');
    const code = (await issueCertificateIfEligible(db, 'u1', 'c1', ENV))!;
    const r = await post({ action: 'reissue', credentialId: code, holderName: 'Asha  Verma Singh', reason: 'Checked against PAN card copy' });
    expect(r.status).toBe(200);
    expect(row(code)).toMatchObject({ status: 'revoked', replaced_by_credential_id: r.body.issued });
    expect((await verify(r.body.issued)).body).toMatchObject({ valid: true, holderName: 'Asha Verma Singh' });
    expect((await verify(code)).body).toMatchObject({ status: 'revoked', replacedBy: r.body.issued });
  });
  it('will not issue or reissue for someone who has not earned it', async () => {
    seed();
    expect((await post({ action: 'issue', userId: 'u1', courseId: 'c1' })).body.error).toMatch(/completed 0 of 2 lessons/);
    sqlite.exec(`INSERT INTO certificates (id) VALUES ('bad'); INSERT INTO academy_user_certificates (id, user_id, certificate_id, course_id, issued_at, credential_id) VALUES ('bad', 'u1', 'bad', 'c1', '${now}', 'CERT-ZEROPCT000')`);
    const r = await post({ action: 'reissue', credentialId: 'CERT-ZEROPCT000', holderName: 'Asha', reason: 'name fix' });
    expect(r.status).toBe(409);
    expect(row('CERT-ZEROPCT000').status).toBe('valid');
  });
});

const confirmName = async (name: string, userId = 'u2') => {
  state.userId = userId;
  const r = await namePut({ request: new Request('https://x', { method: 'PUT', body: JSON.stringify({ name }) }), env: { DB: db } } as any);
  return { status: r.status, body: await r.json() as any };
};

describe('free enrolment', () => {
  const enrol = async (courseId: string) => {
    state.userId = 'u2';
    const r = await enrolPost({ request: new Request('https://x', { method: 'POST', body: JSON.stringify({ courseId }) }), env: { DB: db } } as any);
    return r.status;
  };
  it('is refused for a paid course, so a paid course (and its certificate) cannot be had without paying', async () => {
    seed({ priceUsd: 49 });
    expect(await enrol('c1')).toBe(402);
  });
  it('is refused for a draft course and allowed for a published free one', async () => {
    seed({ published: false });
    expect(await enrol('c1')).toBe(404);
    sqlite.exec("UPDATE academy_courses SET status = 'published', is_published = 1");
    expect(await enrol('c1')).toBe(409);
    expect((await confirmName('Ravi Kumar')).status).toBe(200);
    expect(await enrol('c1')).toBe(201);
  });
  it('needs no name for a course without a certificate', async () => {
    seed({ cert: false });
    expect(await enrol('c1')).toBe(201);
  });
});

describe('the name printed on a certificate', () => {
  it('is tidied, and must be a real name', () => {
    expect(normalizeCertificateName('  Asha   Verma ')).toBe('Asha Verma');
    expect(normalizeCertificateName("Seán O'Brien-Nair")).toBe("Seán O'Brien-Nair");
    expect(normalizeCertificateName('आशा वर्मा')).toBe('आशा वर्मा');
    expect(normalizeCertificateName('A')).toBeNull();
    expect(normalizeCertificateName('<b>Asha</b>')).toBeNull();
    expect(normalizeCertificateName('Asha 2')).toBeNull();
    expect(normalizeCertificateName('x'.repeat(101))).toBeNull();
    expect(normalizeCertificateName(42)).toBeNull();
  });
  it('is confirmed before paying for a course that offers a certificate', async () => {
    seed({ priceUsd: 49 });
    state.userId = 'u2';
    const order = () => createOrderPost({ request: new Request('https://x', { method: 'POST', body: JSON.stringify({ courseId: 'c1', provider: 'razorpay', currency: 'INR' }) }), env: { DB: db } } as any);
    const r = await order();
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ code: 'confirm_name' });
    await confirmName('Ravi Kumar');
    expect((await order()).status).not.toBe(409);
  });
  it('is the confirmed one, not a later profile name', async () => {
    seed();
    await confirmName('Asha Verma Singh', 'u1');
    sqlite.exec("UPDATE academy_users SET full_name = 'Nickname' WHERE id = 'u1'");
    complete('l1', 'l2');
    const code = (await issueCertificateIfEligible(db, 'u1', 'c1', ENV))!;
    expect((await verify(code)).body.holderName).toBe('Asha Verma Singh');
  });
  it('falls back to the profile name for students who enrolled before names were confirmed', async () => {
    seed(); complete('l1', 'l2');
    const code = (await issueCertificateIfEligible(db, 'u1', 'c1', ENV))!;
    expect((await verify(code)).body.holderName).toBe('Asha Verma');
  });
  it('can be changed by the student until a valid certificate carries it', async () => {
    seed();
    state.userId = 'u1';
    let g = await (await nameGet({ request: new Request('https://x'), env: { DB: db } } as any)).json() as any;
    expect(g).toMatchObject({ certificateName: null, suggestedName: 'Asha Verma', locked: false });
    expect((await confirmName('<script>', 'u1')).status).toBe(400);
    expect((await confirmName('Asha Verma', 'u1')).status).toBe(200);
    expect((await confirmName('Asha V', 'u1')).status).toBe(200);
    complete('l1', 'l2');
    await issueCertificateIfEligible(db, 'u1', 'c1', ENV);
    g = await (await nameGet({ request: new Request('https://x'), env: { DB: db } } as any)).json() as any;
    expect(g).toMatchObject({ certificateName: 'Asha V', locked: true });
    expect((await confirmName('Asha V', 'u1')).status).toBe(200);
    expect((await confirmName('Someone Else', 'u1')).status).toBe(409);
  });
});

describe('deleting an account', () => {
  const del = async (id: string) => {
    state.userId = 'admin1'; state.role = 'admin';
    const r = await adminUserDelete({ request: new Request('https://x', { method: 'DELETE' }), env: { DB: db }, params: { id } } as any);
    return { status: r.status, body: await r.json() as any };
  };
  it('keeps its certificates verifiable and closes the account instead', async () => {
    seed(); complete('l1', 'l2');
    const code = (await issueCertificateIfEligible(db, 'u1', 'c1', ENV))!;
    const r = await del('u1');
    expect(r.status).toBe(200);
    expect(r.body.certificatesKept).toBe(true);
    const u = sqlite.prepare('SELECT email, full_name, password_hash, is_active FROM academy_users WHERE id = ?').get('u1') as any;
    expect(u).toEqual({ email: 'deleted-u1@deleted.invalid', full_name: 'Deleted account', password_hash: '', is_active: 0 });
    expect((await verify(code)).body).toMatchObject({ valid: true, holderName: 'Asha Verma' });
  });
  it('removes an account with no certificates as before', async () => {
    seed();
    const r = await del('u2');
    expect(r.status).toBe(200);
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM academy_users WHERE id = ?').get('u2')).toEqual({ n: 0 });
  });
});

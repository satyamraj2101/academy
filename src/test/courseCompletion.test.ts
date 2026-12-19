// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { freshDb } from './helpers/sqliteDb';
import { courseProgress, certificateStatus, completionRuleText, statusFromPercent, loadCourseCounts, loadCertificateStatus } from '../../functions/api/academy/_courseCompletion';
import { issueCertificate, issueCertificateIfEligible, certificateOutcome } from '../../functions/api/utils/certificates';
import { publicName } from '../../functions/api/academy/_displayName';

describe('courseProgress: one source for status, ring and label', () => {
  it('is not started with nothing done', () => {
    const p = courseProgress({ total: 9, done: 0 });
    expect(p).toMatchObject({ percent: 0, status: 'not_started', left: 9 });
    expect(p.label).toBe('9 lessons, not started');
  });
  it('says plainly how many lessons are done', () => {
    expect(courseProgress({ total: 9, done: 3 }).label).toBe('3 of 9 lessons done');
    expect(courseProgress({ total: 1, done: 0 }).label).toBe('1 lesson, not started');
  });
  it('never rounds up to 100 before the last lesson is done', () => {
    const p = courseProgress({ total: 300, done: 299 });
    expect(p.percent).toBe(99);
    expect(p.status).toBe('in_progress');
  });
  it('never rounds down to 0 once something is done', () => {
    expect(courseProgress({ total: 500, done: 1 }).percent).toBe(1);
  });
  it('is complete at exactly all lessons, and only then 100', () => {
    const p = courseProgress({ total: 9, done: 9 });
    expect(p).toMatchObject({ percent: 100, status: 'complete', left: 0 });
  });
  it('clamps done above total (an unpublished lesson that was once completed)', () => {
    expect(courseProgress({ total: 5, done: 8 })).toMatchObject({ done: 5, percent: 100, status: 'complete' });
  });
  it('a course with no lessons is never complete', () => {
    expect(courseProgress({ total: 0, done: 0 })).toMatchObject({ percent: 0, status: 'not_started' });
  });
  it('maps a stored percent to the same statuses', () => {
    expect([0, 40, 100].map(statusFromPercent)).toEqual(['not_started', 'in_progress', 'complete']);
  });
});

describe('certificateStatus: derived from completion', () => {
  const base = { offersCertificate: true, counts: { total: 4, done: 4 }, assessmentRequired: false, assessmentPassed: false };
  it('is eligible when every lesson is done', () => expect(certificateStatus(base)).toMatchObject({ eligible: true, reason: 'ok' }));
  it('is not eligible at 0%', () => expect(certificateStatus({ ...base, counts: { total: 4, done: 0 } })).toMatchObject({ eligible: false, reason: 'lessons_open' }));
  it('says how many lessons are left', () => expect(certificateStatus({ ...base, counts: { total: 4, done: 3 } }).message).toContain('1 more lesson'));
  it('needs the final assessment when the course has one', () => {
    expect(certificateStatus({ ...base, assessmentRequired: true })).toMatchObject({ eligible: false, reason: 'assessment_open' });
    expect(certificateStatus({ ...base, assessmentRequired: true, assessmentPassed: true }).eligible).toBe(true);
  });
  it('a passed exam alone is not enough', () => {
    expect(certificateStatus({ ...base, counts: { total: 4, done: 0 }, assessmentRequired: true, assessmentPassed: true }).eligible).toBe(false);
  });
  it('is honest when the course offers no certificate', () => {
    const s = certificateStatus({ ...base, offersCertificate: false });
    expect(s).toMatchObject({ eligible: false, reason: 'not_offered' });
  });
});

describe('completionRuleText', () => {
  it('states lessons, assessment and certificate', () => {
    const t = completionRuleText({ lessonCount: 9, offersCertificate: true, assessmentTitle: 'Final Assessment', passingScore: 70 });
    expect(t).toContain('all 9 lessons');
    expect(t).toContain('"Final Assessment" (70% or more)');
    expect(t).toContain('certificate');
  });
  it('says so when there is no certificate', () => {
    expect(completionRuleText({ lessonCount: 1, offersCertificate: false })).toContain('does not include a certificate');
  });
});

describe('publicName', () => {
  it('shows first name and last initial only', () => {
    expect(publicName('Satyam Kumar Raj')).toBe('Satyam R.');
    expect(publicName('Asha')).toBe('Asha');
    expect(publicName('')).toBe('Learner');
  });
});

// ---- Against a real database -------------------------------------------------------------------------------------------------
function seed(opts: { lessons: number; hasCert?: number; exam?: boolean; done: number; examPassed?: boolean }) {
  const { sqlite, db } = freshDb();
  sqlite.exec(`INSERT INTO academy_users (id, email, password_hash, full_name, referral_code, created_at, updated_at) VALUES ('u1','a@b.c','x','Asha Kumar','REF1','2026-12-01','2026-12-01')`);
  sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, category, created_at, updated_at, has_certification, status) VALUES ('c1','Course','d','Beginner','1h','CLM','2026-12-01','2026-12-01',${opts.hasCert ?? 1},'published')`);
  sqlite.exec(`INSERT INTO academy_enrollments (id, user_id, course_id, enrolled_at, progress_percent, status) VALUES ('e1','u1','c1','2026-12-01',0,'active')`);
  sqlite.exec(`INSERT INTO academy_modules (id, course_id, title, sort_order, is_published) VALUES ('m1','c1','M',1,1)`);
  sqlite.exec(`INSERT INTO academy_modules (id, course_id, title, sort_order, is_published) VALUES ('m2','c1','Hidden',2,0)`);
  for (let i = 1; i <= opts.lessons; i++) sqlite.exec(`INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_published) VALUES ('l${i}','m1','L${i}','text',${i},1)`);
  sqlite.exec(`INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_published) VALUES ('hid','m2','Hidden','text',1,1)`);
  for (let i = 1; i <= opts.done; i++) sqlite.exec(`INSERT INTO academy_lesson_progress (id, user_id, lesson_id, completed, completed_at) VALUES ('p${i}','u1','l${i}',1,'2026-12-01')`);
  // a completed lesson in an unpublished module must not count
  sqlite.exec(`INSERT INTO academy_lesson_progress (id, user_id, lesson_id, completed, completed_at) VALUES ('ph','u1','hid',1,'2026-12-01')`);
  if (opts.exam) {
    sqlite.exec(`INSERT INTO academy_quizzes (id, course_id, title, passing_score, is_certification_exam) VALUES ('q1','c1','Final',70,1)`);
    if (opts.examPassed) sqlite.exec(`INSERT INTO academy_quiz_attempts (id, user_id, quiz_id, score, answers, passed, attempted_at) VALUES ('a1','u1','q1',90,'{}',1,'2026-12-02')`);
  }
  return db;
}

const ENV = { CERTIFICATE_SECRET: 'secret' };

describe('course counts and certificates from the database', () => {
  it('counts only published lessons in published modules', async () => {
    const db = seed({ lessons: 4, done: 2 });
    expect(await loadCourseCounts(db, 'u1', 'c1')).toEqual({ total: 4, done: 2 });
  });
  it('issues nothing for a course at 0%, even when the exam was passed', async () => {
    const db = seed({ lessons: 4, done: 0, exam: true, examPassed: true });
    expect(await (await issueCertificate(db, 'u1', 'c1', ENV, { basis: 'certification_exam', quizAttemptId: 'a1' })).credentialId).toBeNull();
    const out = await certificateOutcome(db, 'u1', 'c1', null);
    expect(out.state).toBe('lessons_open');
  });
  it('issues once when every lesson is done, and is idempotent', async () => {
    const db = seed({ lessons: 3, done: 3 });
    const id = await issueCertificateIfEligible(db, 'u1', 'c1', ENV);
    expect(id).toMatch(/^CERT-/);
    expect(await issueCertificateIfEligible(db, 'u1', 'c1', ENV)).toBeNull();
    expect((await certificateOutcome(db, 'u1', 'c1', null)).state).toBe('have');
  });
  it('waits for the final assessment', async () => {
    const db = seed({ lessons: 2, done: 2, exam: true });
    expect(await issueCertificateIfEligible(db, 'u1', 'c1', ENV)).toBeNull();
    expect((await loadCertificateStatus(db, 'u1', 'c1')).status.reason).toBe('assessment_open');
  });
  it('issues after lessons and assessment are both done', async () => {
    const db = seed({ lessons: 2, done: 2, exam: true, examPassed: true });
    expect(await (await issueCertificate(db, 'u1', 'c1', ENV, { basis: 'certification_exam', quizAttemptId: 'a1' })).credentialId).toMatch(/^CERT-/);
  });
  it('issues nothing for a course without a certificate', async () => {
    const db = seed({ lessons: 2, done: 2, hasCert: 0 });
    expect(await issueCertificateIfEligible(db, 'u1', 'c1', ENV)).toBeNull();
    expect((await certificateOutcome(db, 'u1', 'c1', null)).state).toBe('not_offered');
  });
});

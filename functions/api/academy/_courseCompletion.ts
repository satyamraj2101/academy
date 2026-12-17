// The one place that decides how far along a COURSE is, whether it is finished, and whether it earns a certificate.
// Pure functions first (no I/O, shared with the student pages and unit-tested), then the database reader the server uses.
//
// Rules (the course page shows the same sentence, see completionRuleText):
//   - A course is complete when every published lesson in it is complete. Each lesson is itself only completable by
//     doing its work (watch time, exercises, quizzes, assignments: see _lessonCompletion.ts).
//   - If the course has a final assessment (a quiz flagged as the certification exam) it must also be passed.
//   - A certificate exists only for a complete course that offers one. It is derived from completion, never granted alone.
// Everything the student sees (status, ring, "3 of 9 lessons done", the certificate) comes from courseProgress() below, so
// the dashboard, the player, the course page and the certificates tab cannot disagree.

export interface CourseCounts { total: number; done: number }
export type CourseStatus = 'not_started' | 'in_progress' | 'complete';

export interface CourseProgress {
  total: number;
  done: number;
  left: number;
  /** A whole number 0 to 100. 100 only when every lesson is done; 99 at most before that, so rounding never shows a false finish. */
  percent: number;
  status: CourseStatus;
  /** Plain words: "3 of 9 lessons done". */
  label: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function courseProgress(counts: CourseCounts): CourseProgress {
  const total = Math.max(0, Math.floor(counts.total || 0));
  const done = Math.max(0, Math.min(total, Math.floor(counts.done || 0)));
  const left = total - done;
  let percent = 0;
  let status: CourseStatus = 'not_started';
  if (total > 0 && done >= total) { percent = 100; status = 'complete'; }
  else if (done > 0) { percent = Math.max(1, Math.min(99, Math.round((done / total) * 100))); status = 'in_progress'; }
  const label = status === 'complete' ? `All ${plural(total, 'lesson', 'lessons')} done`
    : status === 'in_progress' ? `${done} of ${plural(total, 'lesson', 'lessons')} done`
    : total > 0 ? `${plural(total, 'lesson', 'lessons')}, not started` : 'No lessons yet';
  return { total, done, left, percent, status, label };
}

/** Course status from a stored percent (what the enrollment list returns), for places that only have the number. */
export function statusFromPercent(percent: number | null | undefined): CourseStatus {
  const p = percent || 0;
  return p >= 100 ? 'complete' : p > 0 ? 'in_progress' : 'not_started';
}

// ---- Certificates -----------------------------------------------------------------------------------------------------------
export interface CertificateInputs {
  /** The course offers a certificate (has_certification) or has a certification exam. */
  offersCertificate: boolean;
  counts: CourseCounts;
  /** The course has a final assessment that must be passed. */
  assessmentRequired: boolean;
  assessmentPassed: boolean;
}
export type CertificateReason = 'ok' | 'not_offered' | 'lessons_open' | 'assessment_open';
export interface CertificateStatus { eligible: boolean; reason: CertificateReason; message: string }

export function certificateStatus(i: CertificateInputs): CertificateStatus {
  if (!i.offersCertificate) return { eligible: false, reason: 'not_offered', message: 'This course does not include a certificate.' };
  const p = courseProgress(i.counts);
  if (p.status !== 'complete') return { eligible: false, reason: 'lessons_open', message: `Finish ${plural(p.left, 'more lesson', 'more lessons')} to earn the certificate.` };
  if (i.assessmentRequired && !i.assessmentPassed) return { eligible: false, reason: 'assessment_open', message: 'Pass the final assessment to earn the certificate.' };
  return { eligible: true, reason: 'ok', message: 'You have earned the certificate.' };
}

/** The completion rule as one honest sentence for the course page and the player's last screen. */
export function completionRuleText(i: { lessonCount: number; offersCertificate: boolean; assessmentTitle?: string | null; passingScore?: number | null }): string {
  const lessons = i.lessonCount > 0 ? `all ${plural(i.lessonCount, 'lesson', 'lessons')}` : 'every lesson';
  const done = `Finish ${lessons}: each lesson counts once you have watched its video and passed its quizzes and exercises.`;
  const exam = i.assessmentTitle ? ` Then pass the final assessment "${i.assessmentTitle}"${i.passingScore ? ` (${i.passingScore}% or more)` : ''}.` : '';
  const cert = i.offersCertificate ? ' You earn a certificate you can verify and share.' : ' This course does not include a certificate.';
  return done + exam + cert;
}

// ---- Points: what earns them (one list, shown to students and used by the server) ----------------------------------------
export const POINT_VALUES = { LESSON_COMPLETE: 10, COURSE_COMPLETE: 50, QUIZ_PASS: 25 } as const;
export const POINT_RULES: { label: string; points: number }[] = [
  { label: 'Finish a lesson', points: POINT_VALUES.LESSON_COMPLETE },
  { label: 'Pass a quiz', points: POINT_VALUES.QUIZ_PASS },
  { label: 'Finish a whole course', points: POINT_VALUES.COURSE_COMPLETE },
];

// ---- Database reader (server only) --------------------------------------------------------------------------------------------
/** Published lessons in published modules of the course, and how many of them this student has completed. */
export async function loadCourseCounts(db: D1Database, userId: string, courseId: string): Promise<CourseCounts> {
  const row = await db.prepare(`
    SELECT COUNT(l.id) AS total, COALESCE(SUM(CASE WHEN p.completed = 1 THEN 1 ELSE 0 END), 0) AS done
    FROM academy_lessons l
    JOIN academy_modules m ON l.module_id = m.id
    LEFT JOIN academy_lesson_progress p ON p.lesson_id = l.id AND p.user_id = ?
    WHERE m.course_id = ? AND l.is_published = 1 AND m.is_published = 1
  `).bind(userId, courseId).first() as any;
  return { total: Number(row?.total) || 0, done: Number(row?.done) || 0 };
}

export async function loadCertificateStatus(db: D1Database, userId: string, courseId: string): Promise<{ status: CertificateStatus; progress: CourseProgress }> {
  const [course, exam, counts] = await Promise.all([
    db.prepare('SELECT has_certification FROM academy_courses WHERE id = ?').bind(courseId).first() as Promise<any>,
    db.prepare('SELECT id FROM academy_quizzes WHERE course_id = ? AND is_certification_exam = 1 LIMIT 1').bind(courseId).first() as Promise<any>,
    loadCourseCounts(db, userId, courseId),
  ]);
  let assessmentPassed = false;
  if (exam) {
    const passed = await db.prepare('SELECT 1 AS ok FROM academy_quiz_attempts WHERE user_id = ? AND quiz_id = ? AND passed = 1 LIMIT 1').bind(userId, exam.id).first();
    assessmentPassed = !!passed;
  }
  const status = certificateStatus({ offersCertificate: !!course?.has_certification || !!exam, counts, assessmentRequired: !!exam, assessmentPassed });
  return { status, progress: courseProgress(counts) };
}

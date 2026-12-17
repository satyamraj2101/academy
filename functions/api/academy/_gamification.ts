// Shared gamification helper — the one place that awards points, checks
// badge criteria, and updates streaks. Called from every completion path
// (lesson progress, quiz submission, course completion, certificate issuance)
// instead of duplicating this logic at each call site.

import { POINT_VALUES as POINTS } from './_courseCompletion';
import { advanceStreak } from './_streakRules';

const BADGE_SLUGS = {
  FIRST_LESSON: 'first_lesson_complete',
  SEVEN_DAY_STREAK: 'seven_day_streak',
  COURSE_COMPLETION: 'course_completion',
  PERFECT_QUIZ: 'perfect_quiz_score',
  FIRST_CERTIFICATE: 'first_certificate',
} as const;

async function awardPoints(db: D1Database, userId: string, amount: number) {
  await db.prepare('UPDATE academy_users SET points = points + ? WHERE id = ?').bind(amount, userId).run();
}

async function awardBadge(db: D1Database, userId: string, slug: string): Promise<boolean> {
  const badge = await db.prepare('SELECT id FROM academy_badges WHERE slug = ?').bind(slug).first() as any;
  if (!badge) return false;

  const existing = await db.prepare('SELECT id FROM academy_user_badges WHERE user_id = ? AND badge_id = ?').bind(userId, badge.id).first();
  if (existing) return false;

  await db.prepare('INSERT INTO academy_user_badges (id, user_id, badge_id, awarded_at) VALUES (?, ?, ?, ?)')
    .bind(crypto.randomUUID(), userId, badge.id, new Date().toISOString()).run();
  return true;
}

// Updates the user's daily activity streak: call once per "the user did something" event per day (a second call the same day changes
// nothing). The rules (one missed day is forgiven, a longer gap starts again) live in _streakRules.ts, where they are unit-tested.
export async function touchStreak(db: D1Database, userId: string) {
  const today = new Date().toISOString().slice(0, 10);
  const row = await db.prepare('SELECT current_streak, longest_streak, last_active_date FROM academy_streaks WHERE user_id = ?').bind(userId).first() as any;
  const prev = row ? { current: row.current_streak, longest: row.longest_streak, lastActive: row.last_active_date as string | null } : null;
  if (prev?.lastActive === today) return; // already counted today

  const next = advanceStreak(prev, today);
  if (!row) {
    await db.prepare('INSERT INTO academy_streaks (user_id, current_streak, longest_streak, last_active_date) VALUES (?, ?, ?, ?)').bind(userId, next.current, next.longest, today).run();
  } else {
    await db.prepare('UPDATE academy_streaks SET current_streak = ?, longest_streak = ?, last_active_date = ? WHERE user_id = ?').bind(next.current, next.longest, today, userId).run();
  }

  if (next.current >= 7) {
    await awardBadge(db, userId, BADGE_SLUGS.SEVEN_DAY_STREAK);
  }
}

export async function onLessonCompleted(db: D1Database, userId: string) {
  await awardPoints(db, userId, POINTS.LESSON_COMPLETE);
  await touchStreak(db, userId);

  const completedCount = await db.prepare('SELECT COUNT(*) as c FROM academy_lesson_progress WHERE user_id = ? AND completed = 1').bind(userId).first() as any;
  if ((completedCount?.c || 0) === 1) {
    await awardBadge(db, userId, BADGE_SLUGS.FIRST_LESSON);
  }
}

export async function onCourseCompleted(db: D1Database, userId: string) {
  await awardPoints(db, userId, POINTS.COURSE_COMPLETE);
  await awardBadge(db, userId, BADGE_SLUGS.COURSE_COMPLETION);
}

export async function onQuizPassed(db: D1Database, userId: string, scorePercentage: number) {
  await awardPoints(db, userId, POINTS.QUIZ_PASS);
  await touchStreak(db, userId);
  if (scorePercentage >= 100) {
    await awardBadge(db, userId, BADGE_SLUGS.PERFECT_QUIZ);
  }
}

export async function onCertificateIssued(db: D1Database, userId: string) {
  await awardBadge(db, userId, BADGE_SLUGS.FIRST_CERTIFICATE);
}

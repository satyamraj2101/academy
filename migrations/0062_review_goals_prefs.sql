-- 0062_review_goals_prefs.sql  (written, NOT applied)
-- Phase 4: the review queue (spaced repetition over quiz questions and, when it exists, lesson recap questions), the
-- daily goal, and learner preferences (daily goal, opt-in leaderboard, per-type email settings). Safe to run twice.
-- If another open PR already took 0062, renumber this file when merging: nothing in it depends on its number.

-- One row per question a learner has met. `source` says where the question text lives: 'quiz' = academy_quiz_questions,
-- 'recap' = the Phase 3 recap questions (see functions/api/academy/_reviewRecap.ts for the adapter and its assumed table).
-- Days are 'YYYY-MM-DD' (UTC), the same clock as the streak.
CREATE TABLE IF NOT EXISTS academy_review_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES academy_users(id),
  source TEXT NOT NULL,
  question_id TEXT NOT NULL,
  course_id TEXT,
  ease REAL NOT NULL DEFAULT 2.5,
  interval_days INTEGER NOT NULL DEFAULT 0,
  reps INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0,
  due_on TEXT NOT NULL,
  last_reviewed_on TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (user_id, source, question_id)
);
CREATE INDEX IF NOT EXISTS idx_review_items_due ON academy_review_items(user_id, due_on);

-- How many review questions a learner answered each day: feeds the daily goal and the week strip.
CREATE TABLE IF NOT EXISTS academy_review_log (
  user_id TEXT NOT NULL REFERENCES academy_users(id),
  day TEXT NOT NULL,
  answered INTEGER NOT NULL DEFAULT 0,
  correct INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

-- Settings a learner owns. leaderboard_opt_in is 0 (off) until the learner turns it on. email_prefs is JSON
-- ({"courses":true,"certificates":true,"reminders":false,"announcements":true}); the settings are saved, nothing is sent from them yet.
CREATE TABLE IF NOT EXISTS academy_user_prefs (
  user_id TEXT PRIMARY KEY REFERENCES academy_users(id),
  daily_goal INTEGER NOT NULL DEFAULT 1,
  leaderboard_opt_in INTEGER NOT NULL DEFAULT 0,
  email_prefs TEXT,
  updated_at TEXT NOT NULL
);

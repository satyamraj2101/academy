-- Student progress through interactive lesson exercises (the "exercise" lesson section: order, red flag, match, calculator).
-- Keyed by the exercise's own stable id (inside the section content), NOT the section row id: the admin save path replaces a
-- lesson's sections with fresh row ids on every save, which would otherwise wipe everyone's progress. The lesson id is part of
-- the key so a duplicated course (same exercise ids in another lesson) keeps separate progress.
CREATE TABLE IF NOT EXISTS academy_exercise_progress (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  exercise_id TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  best_score INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  completed INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  last_answer TEXT,                          -- the latest answer, so the exercise reopens as the learner left it
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, lesson_id, exercise_id)
);
CREATE INDEX IF NOT EXISTS idx_exercise_progress_user_lesson ON academy_exercise_progress(user_id, lesson_id);

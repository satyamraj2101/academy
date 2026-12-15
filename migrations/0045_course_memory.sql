-- Course memory (M1-M7): the rules a course follows, and why scripts were rejected, so the AI knows what not to do again. Safe to run twice.

CREATE TABLE IF NOT EXISTS academy_course_rules (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  text TEXT NOT NULL,
  tag TEXT NOT NULL DEFAULT '',             -- the rejection reason it came from, if any
  source TEXT NOT NULL DEFAULT 'creator',   -- creator | suggestion (a suggestion a person turned into a rule; the AI never adds one itself)
  status TEXT NOT NULL DEFAULT 'active',    -- active | retired
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT,
  retired_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_course_rules ON academy_course_rules(course_id, status);

-- One row for every time a person said no to a script, with one-tap reasons and an optional note.
CREATE TABLE IF NOT EXISTS academy_rejections (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  draft_id TEXT,
  tags TEXT NOT NULL DEFAULT '[]',          -- JSON list of reason keys (see _memory.ts)
  note TEXT,
  rejected_by TEXT,
  rejected_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rejections_lesson ON academy_rejections(lesson_id, rejected_at DESC);
CREATE INDEX IF NOT EXISTS idx_rejections_course ON academy_rejections(course_id, rejected_at DESC);

-- Q15, Q16, X6: where each lesson's material came from. One row per source, screenshot, logo or imported file: its origin, whether it may be used,
-- which vendor screen version a screenshot shows, when to look at it again, and who checked it before publish. Studio only.
CREATE TABLE IF NOT EXISTS academy_lesson_sources (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  kind TEXT NOT NULL,                         -- source | screenshot | logo | import
  ref TEXT NOT NULL DEFAULT '',               -- the picture's address in the lesson, for a screenshot or logo
  title TEXT NOT NULL DEFAULT '',
  origin TEXT NOT NULL DEFAULT '',            -- a link, a file name or a person
  permission TEXT NOT NULL DEFAULT 'unknown', -- own | permitted | public | unknown | not_allowed
  vendor TEXT NOT NULL DEFAULT '',
  screen_version TEXT NOT NULL DEFAULT '',
  refresh_by TEXT,                            -- YYYY-MM-DD: look at it again by then
  note TEXT NOT NULL DEFAULT '',
  checked_by TEXT,
  checked_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lesson_sources_lesson ON academy_lesson_sources(lesson_id);
CREATE INDEX IF NOT EXISTS idx_lesson_sources_course ON academy_lesson_sources(course_id);

-- The vendor screen version the courses should show now (DocuSign, Icertis ...). A screenshot of an older version is flagged.
CREATE TABLE IF NOT EXISTS academy_vendor_versions (
  vendor TEXT PRIMARY KEY,                    -- lower case
  name TEXT NOT NULL,
  current_version TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL
);

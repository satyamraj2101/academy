-- Override reasons (Q10): every time a person goes past a gate (dismisses a blocking review flag, accepts an unreviewed script or one over budget, publishes with the
-- checklist open) the reason is kept here and shown on the lesson. Safe to run twice.
CREATE TABLE IF NOT EXISTS academy_overrides (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL DEFAULT '',
  gate TEXT NOT NULL,                        -- review_flag | review_skipped | over_budget | publish_checklist
  detail TEXT,                               -- what was overridden: the flag text, or the open checklist items
  reason TEXT NOT NULL,
  by_who TEXT,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_overrides_lesson ON academy_overrides(lesson_id, at DESC);
CREATE INDEX IF NOT EXISTS idx_overrides_course ON academy_overrides(course_id, at DESC);

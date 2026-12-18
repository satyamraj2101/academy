-- One source of truth (T1-T10): changes to a course plan wait here for an admin's yes, every decision and every edit is logged,
-- and work built on something that changed is marked out of date. Safe to run twice.

CREATE TABLE IF NOT EXISTS academy_plan_changes (
  id TEXT PRIMARY KEY,
  discovery_id TEXT NOT NULL,
  source TEXT NOT NULL,                      -- sync-pull | import | ai | lesson | video | mcp | template | extra
  summary TEXT NOT NULL DEFAULT '',
  why TEXT NOT NULL DEFAULT '',              -- the reason given when it was proposed
  base_version INTEGER NOT NULL,             -- the plan version it was worked out from
  changes TEXT NOT NULL,                     -- JSON: the items (before and after)
  affects TEXT NOT NULL DEFAULT '{}',        -- JSON: the text, scripts, videos and quizzes it would make out of date
  fingerprint TEXT NOT NULL DEFAULT '',      -- recognises a rejected proposal that comes back unchanged
  extra TEXT,                                -- JSON: what the source needs when it is applied (imports: resources to add)
  status TEXT NOT NULL DEFAULT 'pending',    -- pending | approved | rejected | withdrawn
  proposed_by TEXT,
  proposed_at TEXT NOT NULL,
  decided_by TEXT,
  decided_at TEXT,
  decision_reason TEXT,
  applied TEXT                               -- JSON: ids applied and conflicts, set when approved
);
CREATE INDEX IF NOT EXISTS idx_plan_changes_discovery ON academy_plan_changes(discovery_id, status, proposed_at DESC);

CREATE TABLE IF NOT EXISTS academy_plan_log (
  id TEXT PRIMARY KEY,
  discovery_id TEXT NOT NULL,
  at TEXT NOT NULL,
  actor TEXT,
  kind TEXT NOT NULL,                        -- edit | proposed | approved | rejected | withdrawn | created
  source TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  detail TEXT,                               -- JSON: the items, cut to a readable size
  change_id TEXT,
  reason TEXT,
  version INTEGER                            -- the plan version after this entry
);
CREATE INDEX IF NOT EXISTS idx_plan_log_discovery ON academy_plan_log(discovery_id, at DESC);

CREATE TABLE IF NOT EXISTS academy_stale (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  kind TEXT NOT NULL,                        -- text | script | video | quiz
  change_id TEXT,
  reason TEXT NOT NULL DEFAULT '',
  marked_at TEXT NOT NULL,
  cleared_at TEXT,
  cleared_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_stale_lesson ON academy_stale(lesson_id, cleared_at);
CREATE INDEX IF NOT EXISTS idx_stale_course ON academy_stale(course_id, cleared_at);

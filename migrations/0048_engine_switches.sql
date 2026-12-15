-- Failures, pause and notifications (F1-F9, X7, E12): one switch table (pause everything, or pause one course), a feed of what the engine did
-- while nobody was looking, and when each admin last looked. Safe to run twice.

CREATE TABLE IF NOT EXISTS academy_engine_switches (
  key TEXT PRIMARY KEY,                      -- 'pause:all' | 'pause:course:<courseId>' | 'zero_spend'
  value TEXT NOT NULL DEFAULT '1',
  reason TEXT,
  set_by TEXT,
  set_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS academy_engine_events (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,                        -- job_done | job_failed | job_waiting | paused | resumed | parked
  level TEXT NOT NULL DEFAULT 'info',        -- info | warn | error
  course_id TEXT,
  lesson_id TEXT,
  job_id TEXT,
  job_type TEXT,
  text TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_engine_events_at ON academy_engine_events(at DESC);
CREATE INDEX IF NOT EXISTS idx_engine_events_course ON academy_engine_events(course_id, at DESC);

CREATE TABLE IF NOT EXISTS academy_admin_seen (
  admin_email TEXT PRIMARY KEY,
  seen_at TEXT NOT NULL
);

-- CLM practice simulator: one row per attempt at a mission, and an append-only log of what the learner did in it.
-- Missions and their answer keys live in code (functions/api/academy/_simPacks.ts); only attempts are stored.
-- The learner's decisions are rebuilt from the event log, so an attempt can be replayed step by step.
-- Safe to run twice.
CREATE TABLE IF NOT EXISTS academy_sim_attempts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  mission_id TEXT NOT NULL,
  mode TEXT NOT NULL,              -- practice | assessment
  seed TEXT NOT NULL,              -- picks the variant (party names, numbers) for this attempt
  status TEXT NOT NULL,            -- in_progress | submitted
  started_at TEXT NOT NULL,
  submitted_at TEXT,
  seconds_taken INTEGER,
  score INTEGER,
  level TEXT,                      -- not_yet | practitioner | expert
  report TEXT,                     -- JSON report from gradeRedline, saved at submit
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sim_attempts_user ON academy_sim_attempts(user_id, mission_id, created_at DESC);

CREATE TABLE IF NOT EXISTS academy_sim_events (
  id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  type TEXT NOT NULL,              -- decide | clear | hint
  clause_id TEXT NOT NULL,
  payload TEXT,                    -- JSON decision for decide events
  created_at TEXT NOT NULL,
  UNIQUE(attempt_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_sim_events_attempt ON academy_sim_events(attempt_id, seq);

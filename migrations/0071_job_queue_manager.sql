-- The admin queue manager (AI engine > Queue and jobs): studio database only.
-- 1. priority: "Run next" puts a queued job ahead of the others; the claim step orders by priority (highest first), then by age.
-- 2. Indexes so the list and the counts read only the rows they show: the date window (created_at) with the status and type in the same index (no table reads for counts),
--    and the course a job belongs to (the course id is inside the payload JSON, so the index is on that expression).
-- 3. Proposals: an outside AI (the MCP connector) may only OFFER to retry or stop jobs; a person approves each one in the panel.
-- Run once (SQLite cannot add a column "if not exists"); the rest is safe to run twice.
ALTER TABLE academy_ai_jobs ADD COLUMN priority INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_ai_jobs_window ON academy_ai_jobs(created_at, status, type);
CREATE INDEX IF NOT EXISTS idx_ai_jobs_course ON academy_ai_jobs(json_extract(payload, '$.courseId'), created_at);

CREATE TABLE IF NOT EXISTS academy_job_proposals (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,                      -- retry | stop
  job_ids TEXT NOT NULL,                     -- JSON array of job ids
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',    -- pending | approved | dismissed
  proposed_by TEXT,
  proposed_at TEXT NOT NULL,
  decided_by TEXT,
  decided_at TEXT,
  result TEXT                                -- JSON { changed, skipped } once approved
);
CREATE INDEX IF NOT EXISTS idx_job_proposals_status ON academy_job_proposals(status, proposed_at);

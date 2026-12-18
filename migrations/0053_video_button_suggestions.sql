-- Timed video buttons that were SUGGESTED (by the chapters of the video, or by an outside AI through the connector) wait here until a person approves each one (B4, T8).
-- Approved ones are copied into the video's own button list; nothing here is shown to learners. Safe to run twice.
CREATE TABLE IF NOT EXISTS academy_video_button_suggestions (
  id TEXT PRIMARY KEY,
  lesson_id TEXT NOT NULL,
  video_id TEXT NOT NULL,
  button TEXT NOT NULL,                      -- JSON { at, seconds, label, target }
  fingerprint TEXT NOT NULL,                 -- the same suggestion is not stacked twice
  reason TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,                      -- chapters | connector
  status TEXT NOT NULL DEFAULT 'pending',    -- pending | approved | dismissed
  proposed_by TEXT,
  proposed_at TEXT NOT NULL,
  decided_by TEXT,
  decided_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_vbs_lesson ON academy_video_button_suggestions(lesson_id, status);

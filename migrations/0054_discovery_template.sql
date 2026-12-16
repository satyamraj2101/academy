-- The discovery template (D1 to D14). Safe to run twice.
-- Permanent sections an admin added to the template (D11). Each one raises the template's version by one; the values live in the plan (doc.custom).
CREATE TABLE IF NOT EXISTS academy_template_sections (
  key TEXT PRIMARY KEY,                      -- lower case, starts with a letter
  title TEXT NOT NULL,
  help TEXT NOT NULL DEFAULT '',
  added_by TEXT,
  added_at TEXT NOT NULL
);
-- Extra sections a filled template brought that have no field yet (D12, D13). They wait here; the engine and the site never read them.
CREATE TABLE IF NOT EXISTS academy_discovery_extras (
  id TEXT PRIMARY KEY,
  discovery_id TEXT NOT NULL,
  name TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  ai_fit TEXT NOT NULL DEFAULT '',           -- what the AI that filled the copy said it could map to
  fingerprint TEXT NOT NULL,                 -- the same extra is not stacked twice
  status TEXT NOT NULL DEFAULT 'pending',    -- pending | decided | dismissed
  decision TEXT,                             -- JSON { choice, field?, url?, sectionKey?, proposal? }
  created_by TEXT,
  created_at TEXT NOT NULL,
  decided_by TEXT,
  decided_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_discovery_extras ON academy_discovery_extras(discovery_id, status);

-- The plan template (D11 to D14). Permanent sections an admin adds to the template (each raises its version by one), and the pending tray: extra sections a filled copy
-- brought that have no field yet. A tray row is visible on the plan but the AI engine and the course site ignore it until an admin decides (D13); the decision and who made it
-- are kept (T10). Safe to run twice.
CREATE TABLE IF NOT EXISTS academy_template_sections (
  key TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  help TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'text',         -- text | list
  added_by TEXT,
  added_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS academy_plan_extras (
  id TEXT PRIMARY KEY,
  discovery_id TEXT NOT NULL,
  kind TEXT NOT NULL,                        -- extra | world | section
  name TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  section_key TEXT,                          -- for a permanent section's value
  status TEXT NOT NULL DEFAULT 'pending',    -- pending | mapped | note | link | section | applied | dismissed
  fit TEXT,                                  -- JSON: what the site handles, what it cannot, the options
  decision TEXT,                             -- JSON: what the admin chose and the proposal it made
  template_version INTEGER,
  proposed_by TEXT,
  proposed_at TEXT NOT NULL,
  decided_by TEXT,
  decided_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_plan_extras ON academy_plan_extras(discovery_id, status);

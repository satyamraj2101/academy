-- Real Modal spend per workspace, read by the billing workflow with that workspace's own token and posted here with the workers' service key.
-- One row per workspace, replaced on every read. Cost is before credits. Safe to run twice.
CREATE TABLE IF NOT EXISTS academy_modal_billing (
  name TEXT PRIMARY KEY,                   -- the workspace name
  status TEXT NOT NULL,                    -- ok | refused | error
  message TEXT NOT NULL DEFAULT '',        -- plain words when the report could not be read
  period_start TEXT,                       -- first day of the month that was read (UTC)
  apps TEXT NOT NULL DEFAULT '{}',         -- JSON { "<app name>": usd }
  last_interval TEXT,                      -- start of the most recent interval Modal returned
  fetched_at TEXT NOT NULL
);

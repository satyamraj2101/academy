-- The key vault: provider keys entered on the AI Engine page, kept encrypted (AES-256-GCM, master key in the website's secrets, not here).
-- The ciphertext is never sent to a browser. Only the last four characters of the main secret and the result of the last test are shown.
-- Safe to run twice (IF NOT EXISTS).
CREATE TABLE IF NOT EXISTS academy_ai_keys (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  slot INTEGER NOT NULL,
  ciphertext TEXT NOT NULL,
  iv TEXT NOT NULL,
  last4 TEXT NOT NULL DEFAULT '',
  added_by TEXT,
  added_at TEXT NOT NULL,
  replaced_by TEXT,
  replaced_at TEXT,
  last_test_at TEXT,
  last_test_ok INTEGER,                    -- 1 works, 0 refused, NULL could not tell
  last_test_ms INTEGER,
  last_test_message TEXT,
  UNIQUE (provider, slot)
);

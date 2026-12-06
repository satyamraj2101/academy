-- The AI engine console: which provider accounts the team has connected (names and limits only, never a key), what the workers last
-- reported about them, and a daily history of use. Safe to run twice (IF NOT EXISTS everywhere).

-- One row per connected account. The key itself lives in the worker's secret (e.g. GEMINI_API_KEY_2); this row only says it should be
-- there, what to call it, whether it may be used, and an optional lower daily cap. slot 1 is the plain variable, slot 2 is the "_2" one.
CREATE TABLE IF NOT EXISTS academy_ai_accounts (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,                 -- gemini | cloudflare | groq | modal | meta | deepinfra | mistral | nvidia
  slot INTEGER NOT NULL,                  -- 1 to 9
  label TEXT NOT NULL,                    -- "Satyam's Google project", "Aditya's Cloudflare"
  enabled INTEGER NOT NULL DEFAULT 1,     -- 0 = the workers skip this account
  daily_calls_cap INTEGER,                -- optional: use at most this many calls a day (below the provider's own limit)
  notes TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT,
  UNIQUE (provider, slot)
);

-- What a worker saw when it last looked at itself: which keys it holds, the route of each role, the limits, and a live test of each account.
CREATE TABLE IF NOT EXISTS academy_ai_engine_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  snapshot TEXT NOT NULL,                 -- JSON, no secrets
  reported_by TEXT,
  updated_at TEXT NOT NULL
);

-- Calls and tokens per account per day, kept for charts. (academy_ai_quota only holds today.)
CREATE TABLE IF NOT EXISTS academy_ai_usage_daily (
  key TEXT NOT NULL,                      -- provider:model or provider#2:model (the second account)
  day TEXT NOT NULL,
  calls INTEGER NOT NULL DEFAULT 0,
  tokens INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (key, day)
);
CREATE INDEX IF NOT EXISTS idx_ai_usage_daily_day ON academy_ai_usage_daily(day);

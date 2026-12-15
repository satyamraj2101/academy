-- Publish and sync (P1-P11): dev builds a locked snapshot of a course and sends it to prod, prod reviews it and makes it live; the asset pack
-- (cover, thumbnails, page text, share text) is made on the creation side. The same tables exist in both databases (dev holds what it built and
-- sent, prod holds what arrived and what went live). Safe to run twice.

CREATE TABLE IF NOT EXISTS academy_publish_packages (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  version INTEGER NOT NULL,                  -- numbered per course; prod records which one is live (P7)
  direction TEXT NOT NULL,                   -- out (built on dev) | in (arrived on prod)
  status TEXT NOT NULL,                      -- built | sent | send_failed | pending | approved | live | rejected | superseded | rolled_back
  checksum TEXT NOT NULL,
  package TEXT NOT NULL,                     -- the locked snapshot (JSON); never edited after it is built (P2)
  findings TEXT NOT NULL DEFAULT '[]',       -- JSON: what the check found when it was built or received
  created_by TEXT,
  created_at TEXT NOT NULL,
  sent_at TEXT,
  decided_by TEXT,
  decided_at TEXT,
  decision_reason TEXT,                      -- rejection notes, which go back to dev (P8)
  acknowledged TEXT,                         -- JSON: warnings the approver accepted, with a reason each (P13)
  go_live_at TEXT,                           -- a launch date (P14); empty means live on approval
  live_at TEXT,
  UNIQUE (course_id, version, direction)
);
CREATE INDEX IF NOT EXISTS idx_publish_course ON academy_publish_packages(course_id, direction, version DESC);

CREATE TABLE IF NOT EXISTS academy_publish_log (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  version INTEGER,
  at TEXT NOT NULL,
  actor TEXT,
  action TEXT NOT NULL,                      -- built | sent | received | approved | rejected | applied | rolled_back | failed
  detail TEXT,
  previous TEXT                              -- JSON: the course as it was before this was applied, so it can be rolled back (P4)
);
CREATE INDEX IF NOT EXISTS idx_publish_log ON academy_publish_log(course_id, at DESC);

-- The asset pack of a course (A1-A6): one row per piece. content holds the text, or the file's key and alt text; source_hash says what it was made from,
-- so it is marked out of date when the title or the plan changes (A6).
CREATE TABLE IF NOT EXISTS academy_course_assets (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  kind TEXT NOT NULL,                        -- cover | share_image | lesson_thumb | description | outcomes | seo_title | meta_description | tagline | tags | instructor_bio | trailer | certificate_preview
  ref TEXT NOT NULL DEFAULT '',              -- the lesson id for a lesson thumbnail, else empty
  content TEXT NOT NULL DEFAULT '{}',        -- JSON
  source_hash TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',      -- draft | approved
  created_by TEXT,
  created_at TEXT NOT NULL,
  approved_by TEXT,
  approved_at TEXT,
  UNIQUE (course_id, kind, ref)
);
CREATE INDEX IF NOT EXISTS idx_course_assets ON academy_course_assets(course_id, status);

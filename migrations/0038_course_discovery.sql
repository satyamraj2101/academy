-- Course discovery: the plan a creator builds before a course exists (brief, requirements, outline, notes, glossary, resources).
-- When the course is created from it, course_id points at that course and the video engine receives the discovery text for each lesson.
-- Safe to run twice (IF NOT EXISTS everywhere).

CREATE TABLE IF NOT EXISTS academy_discovery (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',      -- draft | converted
  doc TEXT NOT NULL,                         -- the discovery document (JSON, schema 1)
  version INTEGER NOT NULL DEFAULT 1,        -- grows by one on every save; a save made on an older version is refused
  course_id TEXT,                            -- set once the course has been created from this discovery
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_discovery_updated ON academy_discovery(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_discovery_course ON academy_discovery(course_id);

CREATE TABLE IF NOT EXISTS academy_discovery_resources (
  id TEXT PRIMARY KEY,
  discovery_id TEXT NOT NULL,
  kind TEXT NOT NULL,                        -- file | link | text
  name TEXT NOT NULL,
  url TEXT,                                  -- the link, or where the stored file is served from
  r2_key TEXT,                               -- the stored file, when kind = 'file'
  mime TEXT,
  size INTEGER NOT NULL DEFAULT 0,
  text TEXT,                                 -- what the AI reads: pasted text, or the text taken out of the file
  extracted TEXT NOT NULL DEFAULT '',        -- ok | none | failed | '' (not a file)
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_discovery_resources ON academy_discovery_resources(discovery_id, created_at);

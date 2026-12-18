-- Script packs: a record of every import of video scripts from a pack (see functions/api/admin/academy/script-pack.ts).
-- One batch per import; one item per lesson, with the script as it was before, so a lesson can be put back.
-- Safe to run twice.
CREATE TABLE IF NOT EXISTS academy_script_batches (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  source TEXT,                 -- the file that was uploaded
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_script_batches_course ON academy_script_batches(course_id, created_at DESC);

CREATE TABLE IF NOT EXISTS academy_script_batch_items (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  status TEXT NOT NULL,        -- applied | undone
  changed INTEGER NOT NULL DEFAULT 0,
  summary TEXT,                -- JSON: scenes changed, repairs made
  before_script TEXT,
  before_parts TEXT,
  after_updated_at TEXT,       -- the draft's updated_at right after the import; an undo is refused if the draft has changed since
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_script_batch_items_batch ON academy_script_batch_items(batch_id);

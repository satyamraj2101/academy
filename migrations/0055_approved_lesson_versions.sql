-- X8: a lesson version that was the reviewed (approved) text when it was replaced is marked here and never pruned from the history.
-- Run once (SQLite cannot add a column "if not exists"), on the studio database.
ALTER TABLE academy_lesson_versions ADD COLUMN approved_by TEXT;
ALTER TABLE academy_lesson_versions ADD COLUMN approved_at TEXT;

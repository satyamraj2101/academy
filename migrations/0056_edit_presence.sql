-- R9: who has a lesson open in the editor right now, so a second person is warned before they both edit it. Rows older than a few minutes mean nothing.
-- Safe to run twice.
CREATE TABLE IF NOT EXISTS academy_edit_presence (
  lesson_id TEXT NOT NULL,
  admin_email TEXT NOT NULL,
  seen_at TEXT NOT NULL,
  PRIMARY KEY (lesson_id, admin_email)
);

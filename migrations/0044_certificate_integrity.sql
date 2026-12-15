-- SpotCLM Academy - D1 Database Schema Migration
-- 0044_certificate_integrity.sql
--
-- Makes issued certificates revocable and auditable, and stops a student from holding two valid certificates for one course.
-- Shared: applies to both the studio (dev) and the school (prod) database.
--
-- BEFORE APPLYING: the unique index below fails if a student already holds two certificates for the same course. Check first:
--   SELECT user_id, course_id, COUNT(*) FROM academy_user_certificates GROUP BY user_id, course_id HAVING COUNT(*) > 1;
-- If that returns rows, revoke the extra ones (status = 'revoked') before running this file.

ALTER TABLE academy_user_certificates ADD COLUMN status TEXT NOT NULL DEFAULT 'valid';   -- 'valid' | 'revoked'
ALTER TABLE academy_user_certificates ADD COLUMN revoked_at TEXT;
ALTER TABLE academy_user_certificates ADD COLUMN revoked_reason TEXT;                     -- internal only, never shown publicly
ALTER TABLE academy_user_certificates ADD COLUMN revoked_by TEXT;
ALTER TABLE academy_user_certificates ADD COLUMN replaced_by_credential_id TEXT;          -- set when a certificate is reissued (e.g. name correction)
ALTER TABLE academy_user_certificates ADD COLUMN key_id TEXT;                             -- which signing key signed it (NULL = original v1 key)
ALTER TABLE academy_user_certificates ADD COLUMN basis TEXT;                              -- 'course_completion' | 'certification_exam' | 'admin_backfill'

-- One VALID certificate per student per course. Revoked ones are kept as history.
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_certificates_one_valid
  ON academy_user_certificates(user_id, course_id) WHERE status = 'valid';

-- Append-only history of every issue, revoke and reissue.
CREATE TABLE IF NOT EXISTS academy_certificate_events (
  id TEXT PRIMARY KEY,
  credential_id TEXT NOT NULL,
  event TEXT NOT NULL,          -- 'issued' | 'revoked' | 'reissued'
  actor TEXT NOT NULL,          -- 'system' or the admin's email
  details TEXT,                 -- JSON, no secrets
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_certificate_events_credential ON academy_certificate_events(credential_id);

-- The name printed on a student's certificates, confirmed by the student at enrolment (before the course).
-- Profile name changes do not touch it. Once a valid certificate carries it, only an admin reissue changes it.
ALTER TABLE academy_users ADD COLUMN certificate_name TEXT;
ALTER TABLE academy_users ADD COLUMN certificate_name_confirmed_at TEXT;

-- A job that ran out of the free AI limit goes back to the queue with a time before which it must not start (when the limit starts again).
-- Run once (SQLite cannot add a column "if not exists").
ALTER TABLE academy_ai_jobs ADD COLUMN run_after TEXT;

-- Course discovery: what the AI found when it read each attached document (sections, topics, terms, procedures ...),
-- kept so a second outline draft does not read the same document again. analysis_hash says which text it was made from.
-- Run once (SQLite cannot add a column "if not exists").
ALTER TABLE academy_discovery_resources ADD COLUMN analysis TEXT;
ALTER TABLE academy_discovery_resources ADD COLUMN analysis_hash TEXT;
ALTER TABLE academy_discovery_resources ADD COLUMN analyzed_at TEXT;

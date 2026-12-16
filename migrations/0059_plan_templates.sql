-- ST10: course templates. A saved plan skeleton (modules, lesson titles, house rules, glossary) that a new discovery starts from. Built-in templates
-- live in the code (_planTemplates.ts); this table holds the ones people save from their own plans. Studio only.
CREATE TABLE IF NOT EXISTS academy_plan_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  doc TEXT NOT NULL,                          -- a discovery document with the course-specific detail taken out
  from_discovery TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

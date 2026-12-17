-- Adaptive practice and concept mastery (Phase 4). NOT applied by the agent: run on dev (studio) and on the school database.
--
-- (The flags are nullable on purpose: a package made before this migration carries NULL, which every query reads as approved / not practice-only.)
-- 1. Concept tag on every quiz question, plus the fields that keep AI-drafted variant questions out of sight until a person approves them.
--    origin        'author' (written by a person) or 'ai_variant' (drafted by the AI at authoring time)
--    approved      1 = may be shown to students; 0 = waiting for an author. Every existing question stays approved.
--    practice_only 1 = never part of the graded quiz, only of practice (AI variants are always like this)
--    variant_of    the question this variant was drafted from
ALTER TABLE academy_quiz_questions ADD COLUMN concept TEXT;
ALTER TABLE academy_quiz_questions ADD COLUMN origin TEXT DEFAULT 'author';
ALTER TABLE academy_quiz_questions ADD COLUMN approved INTEGER DEFAULT 1;
ALTER TABLE academy_quiz_questions ADD COLUMN practice_only INTEGER DEFAULT 0;
ALTER TABLE academy_quiz_questions ADD COLUMN variant_of TEXT;
ALTER TABLE academy_quiz_questions ADD COLUMN approved_by TEXT;
ALTER TABLE academy_quiz_questions ADD COLUMN approved_at TEXT;

-- 2. One row per answered, auto-graded question that has a concept. Mastery is computed from these rows (see docs/mastery.md).
--    source: 'quiz' (graded quiz submit), 'practice' (practice mode), 'quick_check' (a check inside a lesson)
--    xp: the practice points given for this answer (0 outside practice; capped per day).
CREATE TABLE IF NOT EXISTS academy_concept_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES academy_users(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES academy_courses(id) ON DELETE CASCADE,
  quiz_id TEXT,
  question_id TEXT,
  concept TEXT NOT NULL,
  correct INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'quiz',
  xp INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_concept_events_user ON academy_concept_events(user_id, course_id, created_at);
CREATE INDEX IF NOT EXISTS idx_concept_events_question ON academy_concept_events(user_id, question_id, created_at);

CREATE INDEX IF NOT EXISTS idx_quiz_questions_concept ON academy_quiz_questions(quiz_id, concept);

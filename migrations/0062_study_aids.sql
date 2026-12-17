-- AI study aids (Phase 3): explanations for quiz questions, a recap and two recall questions for each lesson, and a two-step hint for each
-- checkpoint of an interactive video. They are written ahead of time by the AI job `lesson_study_aids`, then READ AND APPROVED BY AN AUTHOR in the
-- studio. A student only ever gets rows with status = 'approved'. Nothing here is graded, and none of it is used for certificates or grades.
--
-- Not applied by the code. Run it on the dev (studio) database first; it is also needed on the school database, because approved rows travel to it
-- inside the course package (see _publishPackage.ts / _publishFlow.ts).
CREATE TABLE IF NOT EXISTS academy_study_aids (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  kind TEXT NOT NULL,                       -- explanation | recap | recall | hint
  ref_id TEXT NOT NULL DEFAULT '',          -- explanation: the quiz question id; hint: the checkpoint's sceneId; recall: '1' or '2'; recap: ''
  body TEXT NOT NULL,                       -- JSON, the shape depends on kind (see _studyAids.ts)
  source_excerpt TEXT NOT NULL DEFAULT '',  -- the part of the lesson it was written from, so the author can check it
  source_hash TEXT NOT NULL DEFAULT '',     -- hash of the lesson text it was written from
  answer_text TEXT NOT NULL DEFAULT '',     -- the right answer of the question or checkpoint (studio only, never sent to a student): a hint is checked against it
  status TEXT NOT NULL DEFAULT 'draft',     -- draft | approved | rejected
  edited INTEGER NOT NULL DEFAULT 0,        -- an author changed the words
  model TEXT NOT NULL DEFAULT '',           -- which free model wrote it
  job_id TEXT,
  created_at TEXT NOT NULL,
  reviewed_by TEXT,
  reviewed_at TEXT,
  UNIQUE (lesson_id, kind, ref_id)
);
CREATE INDEX IF NOT EXISTS idx_study_aids_course ON academy_study_aids (course_id, status);
CREATE INDEX IF NOT EXISTS idx_study_aids_lesson ON academy_study_aids (lesson_id, status);

-- What students did with them: opened a "Why?", took a hint step, answered a recall question. Private to the student. The recall answers are what
-- the Phase 4 review queue reads (detail = {"choice":n,"correct":bool}).
CREATE TABLE IF NOT EXISTS academy_study_aid_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  aid_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  event TEXT NOT NULL,                      -- why_open | hint_step | hint_answer | recall_answer
  detail TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_study_aid_events_user ON academy_study_aid_events (user_id, event, created_at);

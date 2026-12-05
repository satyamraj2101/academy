-- Video workflow: brief the AI first, review the script, only then render. Plus what learners tell us from the viewer.
-- Safe to run twice (IF NOT EXISTS everywhere).

-- 1. The creator's answers. Course-wide questions use lesson_id = '' (an empty string, so the UNIQUE key works: NULLs are never equal in SQLite).
CREATE TABLE IF NOT EXISTS academy_course_briefs (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL DEFAULT '',
  qkey TEXT NOT NULL,                       -- stable key of the question ('audience', 'takeaway', 'ai1' ...)
  question TEXT NOT NULL,
  answer TEXT,                              -- NULL until answered
  skipped INTEGER NOT NULL DEFAULT 0,       -- 1 = "nothing to add" (a required question cannot be skipped)
  required INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'standard',  -- standard | ai | creator
  updated_by TEXT,
  updated_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (course_id, lesson_id, qkey)
);
CREATE INDEX IF NOT EXISTS idx_course_briefs_course ON academy_course_briefs(course_id, lesson_id);

-- 2. One row per version of a lesson's video script: written -> in review -> approved -> rendering -> published.
CREATE TABLE IF NOT EXISTS academy_video_drafts (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'writing',   -- writing | review | approved | rendering | published | failed | rejected | superseded
  script TEXT,                              -- the finished script (JSON)
  parts TEXT,                               -- the written scenes before assembly, so single scenes can be written again
  plan TEXT,                                -- learning objectives and the plan of scenes
  review TEXT,                              -- reviewer scores, things to look at, warnings
  brief_chars INTEGER,                      -- how much of the brief the AI was given
  based_on TEXT,                            -- the draft this one revises
  note TEXT,                                -- what the creator asked for
  feedback TEXT,                            -- the scene comments this version answered (JSON)
  error TEXT,
  job_id TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  approved_by TEXT,
  approved_at TEXT,
  video_id TEXT,
  published_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_video_drafts_lesson ON academy_video_drafts(lesson_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_video_drafts_course ON academy_video_drafts(course_id, status);

-- 3. What learners say about a lesson, from the viewer. chapter_id is the scene of the video they were watching.
CREATE TABLE IF NOT EXISTS academy_content_feedback (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  video_id TEXT,
  chapter_id TEXT,
  video_time REAL,
  category TEXT NOT NULL,                   -- wrong | unclear | typo | audio_video | idea | love
  rating INTEGER,                           -- 1 to 5, optional
  message TEXT NOT NULL,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',       -- new | in_revision | done | dismissed
  draft_id TEXT,                            -- the draft written to answer it
  handled_by TEXT,
  handled_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_content_feedback_course ON academy_content_feedback(course_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_content_feedback_lesson ON academy_content_feedback(lesson_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_content_feedback_user ON academy_content_feedback(user_id, created_at DESC);

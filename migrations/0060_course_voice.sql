-- X1, X2: one narrator voice and one visual style per course, locked when the first video's script is approved, and the course's
-- pronunciation list (vendor names and CLM terms written one way and said another) that every voice-over of the course uses. Studio only.
CREATE TABLE IF NOT EXISTS academy_course_voice (
  course_id TEXT PRIMARY KEY,
  pronunciations TEXT NOT NULL DEFAULT '[]',   -- [{ "written": "Icertis", "say": "eye sir tis" }]
  voice TEXT,                                   -- null until set or locked; the runner's default voice is used until then
  style TEXT,
  locked_at TEXT,                               -- set once, when the first script of the course is approved for a video
  locked_by TEXT,
  locked_draft TEXT,
  updated_by TEXT,
  updated_at TEXT NOT NULL
);

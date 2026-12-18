-- Ask Soomy (the in-lesson tutor): chat history kept 30 days, a private thumbs up or down per answer, and a cache of answers to identical questions.
-- Written, NOT applied. Number 0070 is deliberately clear of 0061 (content trust) and the numbers other Phase 3 work may take.

CREATE TABLE IF NOT EXISTS academy_tutor_messages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  role TEXT NOT NULL,                  -- user | assistant
  content TEXT NOT NULL,
  sources TEXT,                        -- JSON list of {lessonId, lessonTitle, sectionIndex, heading, kind}; never any script text
  level TEXT,                          -- hint | answer | declined | not_covered
  model TEXT,
  cached INTEGER DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tutor_messages_user_lesson ON academy_tutor_messages(user_id, lesson_id, created_at);
CREATE INDEX IF NOT EXISTS idx_tutor_messages_created ON academy_tutor_messages(created_at);

-- One private rating per student per answer. Only the student's own rating is ever read back to the student; it holds no question text.
CREATE TABLE IF NOT EXISTS academy_tutor_feedback (
  message_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  rating INTEGER NOT NULL,             -- 1 helpful, -1 not helpful
  created_at TEXT NOT NULL,
  PRIMARY KEY (message_id, user_id)
);

-- Same question, same lesson, same level and same lesson text: one stored answer, so a second student costs no model call.
CREATE TABLE IF NOT EXISTS academy_tutor_cache (
  cache_key TEXT PRIMARY KEY,
  lesson_id TEXT NOT NULL,
  answer TEXT NOT NULL,
  sources TEXT,
  model TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tutor_cache_created ON academy_tutor_cache(created_at);

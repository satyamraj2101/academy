-- Onboarding answers, the saved one-line reasons for "Your path", and "tell me when registration opens" requests.
-- Written, NOT applied. Check that 0063 is still free when merging (other Phase 3 and 4 branches may add migrations too).

-- One row per student: the three questions, the optional five-question check, and how far they got.
-- status: 'in_progress' (resume where step says), 'skipped' (never shown again by itself), 'done'.
CREATE TABLE IF NOT EXISTS academy_onboarding (
  user_id TEXT PRIMARY KEY REFERENCES academy_users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'in_progress',
  step TEXT NOT NULL DEFAULT 'role',
  role TEXT,
  goal TEXT,
  experience TEXT,
  diagnostic_json TEXT,
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);

-- The one-line reason for a course on a student's path. Written once by a model (or by the rules when no model answers) and kept:
-- answers_key changes when the student's answers or the rules change, which is when the line is written again.
-- source: 'model' or 'rules'. A 'rules' line is tried again for a model after a day.
CREATE TABLE IF NOT EXISTS academy_path_reasons (
  user_id TEXT NOT NULL REFERENCES academy_users(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES academy_courses(id) ON DELETE CASCADE,
  answers_key TEXT NOT NULL,
  reason TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'rules',
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, course_id)
);

-- A student asking to be told when a certification opens for registration.
CREATE TABLE IF NOT EXISTS academy_certification_interest (
  user_id TEXT NOT NULL REFERENCES academy_users(id) ON DELETE CASCADE,
  certification_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, certification_id)
);

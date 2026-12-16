-- Q13, X5: which learning goals each quiz question tests. A goal is one of a lesson's goals in the course plan, kept by its text, so a goal whose
-- wording changes shows as untested until someone links it again. Studio only: the school never needs it.
CREATE TABLE IF NOT EXISTS academy_question_goals (
  question_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  goal TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (question_id, lesson_id, goal)
);
CREATE INDEX IF NOT EXISTS idx_question_goals_lesson ON academy_question_goals(lesson_id);

-- ISS-033: a question or comment in the lesson Q&A can be tied to a moment in the lesson video.
-- video_time is the moment in seconds (NULL for an ordinary post); video_id is which video of the lesson it refers to
-- (the video's own stable id, the same key the progress tables use). Both are optional, so every existing post stays valid.
ALTER TABLE academy_discussions ADD COLUMN video_time REAL;
ALTER TABLE academy_discussions ADD COLUMN video_id TEXT;
CREATE INDEX IF NOT EXISTS idx_discussions_lesson_time ON academy_discussions(lesson_id, video_time);

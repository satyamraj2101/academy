-- Other languages for a lesson video: the voice and the captions only. The video's picture stays as it is; each language adds an audio track and
-- a caption track that the player already knows how to offer (audioTracks and captionTracks on the video block).
-- One row per lesson and language. `lines` holds what is spoken in each scene in that language ({ sceneId: text }) so a person can read and change
-- it before any voice is made; `source_hash` says which version of the English script it was written from, so a changed script marks it out of date.
CREATE TABLE IF NOT EXISTS academy_video_locales (
  id            TEXT PRIMARY KEY,
  course_id     TEXT NOT NULL,
  lesson_id     TEXT NOT NULL,
  draft_id      TEXT NOT NULL,                     -- the script this was translated from
  video_id      TEXT,                              -- the video the tracks belong to
  locale        TEXT NOT NULL,                     -- 'hi', 'es', 'pt-BR'
  label         TEXT,                              -- what the learner sees in the picker, e.g. 'Hindi'
  status        TEXT NOT NULL DEFAULT 'writing',   -- writing, review, rendering, published, failed
  lines         TEXT,                              -- JSON { sceneId: text }
  review        TEXT,                              -- JSON: lines that are too long for their scene, and what the voice check found
  source_hash   TEXT,
  audio_src     TEXT,
  captions_src  TEXT,
  job_id        TEXT,
  error         TEXT,
  note          TEXT,
  created_by    TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT,
  approved_by   TEXT,
  approved_at   TEXT,
  published_at  TEXT,
  UNIQUE (lesson_id, locale)
);
CREATE INDEX IF NOT EXISTS idx_video_locales_course ON academy_video_locales(course_id);
CREATE INDEX IF NOT EXISTS idx_video_locales_draft ON academy_video_locales(draft_id);

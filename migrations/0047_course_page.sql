-- The course page content the asset pack writes (learning outcomes, SEO title and description, share image, tagline), kept as one JSON object on the course.
-- Run once (SQLite cannot add a column "if not exists"), on both the studio and the school database.
ALTER TABLE academy_courses ADD COLUMN page_json TEXT;

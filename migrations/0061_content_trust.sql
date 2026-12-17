-- Content and trust (P1). Three small, safe data fixes. NOT applied by the code change: apply it on the studio database and on the school database like any other migration.
--
-- 1. Lesson 1 of every course is a free preview, so a visitor can see what the course is before paying (student UX audit I9, course page basics).
--    Only a course that has no preview lesson at all gets one, and only its first published lesson in its first published module.
--    A lesson that someone already marked as a preview is never touched, and no preview is removed.
UPDATE academy_lessons SET is_preview = 1
WHERE id IN (
  SELECT id FROM (
    SELECT l.id AS id, m.course_id AS course_id,
           ROW_NUMBER() OVER (PARTITION BY m.course_id ORDER BY m.sort_order, l.sort_order, l.id) AS rn
    FROM academy_lessons l
    JOIN academy_modules m ON m.id = l.module_id
    WHERE l.is_published = 1 AND m.is_published = 1
  )
  WHERE rn = 1
    AND course_id NOT IN (
      SELECT m2.course_id FROM academy_lessons l2 JOIN academy_modules m2 ON m2.id = l2.module_id WHERE l2.is_preview = 1
    )
);

-- 2. The Masterclass knowledge check asked "what does the acronym contract repository refer to?" (it is not an acronym).
UPDATE academy_lesson_knowledge_checks
SET question_text = 'In CLM, what does the term "contract repository" refer to?'
WHERE id = 'chk-les-1' AND question_text LIKE '%acronym contract repository%';

-- 3. The sample lessons ended with a stray template word ("did-you-know") that showed as plain text.
UPDATE academy_lessons SET content_body = REPLACE(content_body, '<p>did-you-know</p>', '')
WHERE content_body LIKE '%<p>did-you-know</p>%';

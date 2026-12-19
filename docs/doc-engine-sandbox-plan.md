# Doc Engine Practice Sandbox: plan (ISS-183)

Status on 19 Dec 2026: ISS-184 is in review (engine copied in, builds and tests
pass, hidden studio test page). Every piece below starts only on Satyam's go-ahead.

## Done means (epic)

1. Opens inside a lesson, no separate login.
2. Work is saved across sessions, with a reset.
3. Feedback within about 10 seconds.
4. At least 3 working exercises.
5. Runs on Cloudflare with no new monthly cost beyond file storage.
6. Build and tests pass; works on laptop and tablet.
7. Five test students finish an exercise without help.

## Order

Each step needs the ones before it.

1. **ISS-185 Saved copy with reset.** Each student's copy is a `.docx` in R2,
   keyed by Clerk user and exercise. A Pages Function reads, saves and deletes
   it; reset deletes it and reopens the exercise's original. The editor needs a
   `save()` on its handle that returns the current bytes without resolving
   fields (today it only has `generate()`). Autosave a few seconds after typing stops.
2. **ISS-186 Exercise modes.** An exercise picks a mode: redlining only,
   tagging only, or pro (everything). Maps to the editor's own modes
   (`review` forces track changes, `tag` locks the prose). Needs one small
   editor change: a list of allowed controls, so the ribbon shows only what the
   exercise needs.
3. **ISS-187 Redlining.** Review mode with tracked changes and comments,
   attributed to the student. Tracked changes, accept and reject already work
   in the embedded editor (browser-tested on 19 Dec). Comments do not: the
   comment box and review rail live in the source project's own demo app
   (`apps/studio/src/CommentsPane.tsx` plus its wiring in `App.tsx`), not in
   the embeddable editor, so the "New comment" button does nothing here and
   comments in an opened file are not shown. Port that rail into
   `@agmx/editor` (or into the sandbox page) as part of this step.
4. **ISS-188 Template tagging.** Tag mode with an exercise's own field list
   (fake fields such as Supplier name, Start date). The engine reads what the
   student tagged with `collectFieldBindings`.
5. **ISS-190 Auto grading.** An answer key per exercise. Redlining: compare the
   student's tracked changes with the expected ones (`@agmx/redline`), allowing
   small wording differences. Tagging: compare tagged fields with the expected
   set. Runs in a Pages Function with the engine's server entry, which takes
   well under a second, so the 10-second target is about the network.
6. **ISS-191 Hints.** Each answer-key check carries a hint shown when it fails.
7. **ISS-192 Practice content.** Three exercises with made-up parties: NDA
   redline, MSA tagging, SOW review. Contracts and answer keys stored with the course.
8. **ISS-189 Ask Soomy as reviewer.** Soomy returns suggestions as "find this
   text, replace with, or comment"; the sandbox writes them into the student's
   copy as tracked changes and comments by "Soomy", which the student accepts or
   rejects. Reuses the apply layer from grading and the existing AI budget.
9. **ISS-193 Admin exercise builder.** Upload a contract, pick a mode, then do
   the exercise once yourself; the builder records your changes or tags as the answer key.
10. **ISS-194 Student screen and tablet.** A `PracticeExercise` block inside
    the lesson player with a trimmed toolbar, touch-friendly controls, and a
    check on a tablet-sized screen.
11. **ISS-195 Progress and scores.** Scores on the dashboard; optional
    practice results on the certificate.
12. **ISS-196 Live group exercises (after launch).** A hosted relay (Cloudflare
    Durable Object), Clerk sign-in for the session, saving the shared copy, and
    finishing live cursors. The editor already co-edits; the source repo's relay is dev-only.

## Before students see it

- The school (prod) build does not include the engine yet. ISS-194 adds it
  behind the lesson block, and the publish step must carry exercises across.
- The engine chunk is about 670 KB (208 KB compressed) and loads only on
  pages that use it.

# Script review: one pass, one combined fix, one re-check

## What looped before
`write-chunked.mjs` scored each scene alone (4 scenes per reviewer call), rewrote the low ones with no sight of their neighbours, and only
afterwards asked the whole-lesson questions (repeats, order, coverage). Those answers were shown to the team but never acted on. A rewrite fixed one
scene and broke a neighbour; in a revision the next review found something new again ("revised from an earlier version", still low).

## What it does now (`src/stage/review-pass.mjs`, used by step 4 of `writeChunkedScript`)
1. **Collect** every problem from one look at one version: scene scores (weak scenes), one whole-lesson call that reads every scene in full
   (repeats, empty scenes, order, coverage), and an exact no-model check that no quiz asks about an objective before a teaching scene has taught it.
   One merged list, each issue with its scene(s), an action (`rewrite`, `move`, `drop`) and a note.
2. **Plan** the combined change (`planFixes`, pure): moves first, then drops, then rewrites. A move or drop is only made if the plan stays valid
   (`planProblems`, no quiz before its teaching, every objective still taught, at least 8 scenes, hook and recap fixed); otherwise the issue becomes a
   rewrite with the reason. Each scene is rewritten once with ALL its issues. At most 2 moves, 2 drops, 6 rewrites.
3. **Apply** together: each rewritten scene gets all its issues plus what the scenes before and after say, what is already taught and what comes later.
   The result must pass the same whole-script checks as any script, or the whole fix is thrown away.
4. **Re-check once.** If the new version has more problems than the old one, the old one is kept. Either way it stops. What is still wrong is saved
   as `review.open` (type, scenes, note, reason) and shown in the studio's "Look at these first" list.

In a revision only the scenes the creator commented on may change; issues on other scenes stay open with that reason.
One model call per rewritten scene is kept (card and quiz rules differ per scene kind, and each scene is checked on its own with retries).

## Not tested against a real model
Tests use mock replies only. The new whole-lesson prompt (`reviewLesson`) and the rewrite instruction text have not been run against a paid or free
model, so how often the reviewer names the right scenes, and whether the rewrite obeys all issues at once, is unmeasured.

## Follow-up after the first real run (welcome lesson)
- **A scene that adds nothing is now removed**, also when it was the only scene teaching an objective: that objective moves to the scene before it
  (even the hook), which is rewritten to teach it. A removal or move is refused only for a named plan rule (needs 8 scenes, a quiz after two teaching
  scenes, hook/quiz/recap stay, at most 2 moves/removals), and the rule is saved in `review.changes.refused` and the open item's `reason`.
- **Audit findings are in the same list** (type `audit`): the whole-script checks on the finished script, and scenes the writer gave up on. One the final
  checks already put right by themselves (a term added to the opening card) is not counted, not open, and only rides along if that scene is rewritten anyway.
  The stale "scene needed a manual look" warning is no longer kept when the final checks are clean.
- **Up to 2 rounds**: a round is kept if it has no more problems; another round runs only while the count strictly falls.
- **Scene numbers**: for a course's first lesson the finished script has the classroom scene second, so the review's numbers (scores, issues, open list)
  are now given in the finished script's numbering, which is what the studio dialog shows.
- Still not run against a real model.

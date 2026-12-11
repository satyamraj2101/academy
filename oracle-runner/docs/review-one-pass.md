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

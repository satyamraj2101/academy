# To Satyam's Claude: information needed to improve the script and video review screen

From: Aditya (and Aditya's Claude). Date: 2026-12-10.

**Please reply only. Do not change code, deploy, queue jobs or render anything for this message. Do not include any key, token or secret.** If you do not know something, say "not known" instead of guessing. Where you answer from code, give the file and line and the commit it is on.

## What we want to build
On the review screen (Studio → course → Review scripts → Scripts and videos, `src/admin/components/builder/DraftReview.tsx`):

1. **Details for every warning.** Each warning in "Look at these first" gets a button that opens the full explanation.
2. **AI editing after the video is made.** The same "tick scenes, comment, rewrite" flow we have before rendering must work afterwards too. Any course version stays changeable until it is published to production.
3. **Evidence.** When a problem is about video content, the details show the exact screenshot and timestamp.
4. **What, where, why, and a ready prompt.** Each warning says what to fix, where, and why. A button writes the prompt. The user can send it straight away, or place it on the affected scenes, review or change it, and only then send it.

## What we found on `origin/main` at e804287 (please confirm or correct)
- Warnings are built by `flagsOf()` in `oracle-runner/src/batch.mjs` as `{ level, text }` only: no id, type, scene numbers or reason.
- `review.mjs` already returns per scene `{ n, scores, issues, fix }` and per lesson `{ coverage, repeats, order, summary }`. The screen uses only part of it. `repeats` and `order` are free text.
- The review screen allows AI rewrite only when the draft status is `review`. For `published` it allows hand edits only. The `write` action in `video-drafts.ts` does not appear to check the status of `basedOn`, so AI rewrite of a published script may already work on the server. We have not tested this.
- A second route exists in the lesson editor: `VideoAiEditPanel` → job `lesson_video_edit`. It takes one instruction for the whole video and replaces the live video when done, with no review step.
- Published videos store `chapters` with `id`, `start`, `end` per scene (`stage/publish.mjs`). We found no per-scene still image being saved.
- `PRODUCTION_PLAN.md` part 3 describes "Publish to production" (ISS-068).

## Questions

### A. Ownership and timing
1. Are you changing, or planning to change, any of these: `DraftReview.tsx`, `VideoAiEditPanel.tsx`, `video-drafts.ts`, `_videoWorkflow.ts`, `batch.mjs`, `stage/review.mjs`, `stage/publish.mjs`? Is anything uncommitted or unpushed? If so, please push it or tell us which files to leave alone.
2. Which commit is deployed on the dev site now, and is the Modal worker on the same one?
3. Should Aditya build this, or you? If Aditya: which branch to start from, and which tracker ID should we use?
4. Does Aditya (`Aditya2149`) have write access to the repository yet? A push was refused with 403 earlier.

### B. Review data
5. Please give one real, complete `review` JSON from `academy_video_drafts` for "Structuring a Standard Lesson", version 8 (or any draft with warnings). Does it keep `issues`, `scores`, the lesson `coverage` notes and `warnings`?
6. Which warnings can happen? Is anything added to the list outside `flagsOf()` (for example the layout audit, voice checks or the render step)?
7. May we change the flag shape to something like `{ id, type, level, text, scenes: [..], why, suggestedFix, target }` and ask the reviewer for scene numbers on `repeats` and `order`? What would break (MCP tools, the batch report, stored drafts, tests)? How should old drafts with `{ level, text }` be shown?
8. Can a warning be dismissed as expected? Example from version 8: "Scene 10 recap repeats all previously taught points, which is expected for a summary" is listed as a warning although the reviewer says it is fine.

### C. Editing after the video exists
9. Does AI rewrite with `basedOn` = a published draft work end to end? Which drafts have no `parts` (so single scenes cannot be rewritten), and can they be recovered with the `import` action?
10. When the new version reaches `review`, the published draft is marked `superseded` while students still watch that video. Is that intended? How do we find the live version, and how do we roll back to an older one?
11. Should `VideoAiEditPanel` (replaces the live video with no review) be kept, changed to create a draft, or removed?
12. When only some scenes change, which voice lines, pictures and frames are reused from cache, and what does a one-scene re-render cost in time and Modal credit?
13. What happens to learner progress, in-video questions, captions, language voice tracks and translations when scenes change or a new video replaces the old one?
14. "Editable until published to prod": after a course is published to production, should dev still allow a new version that is pushed again (as `PRODUCTION_PLAN.md` part 3 suggests), and is there anything dev must lock?

### D. Screenshots and timestamps
15. Which would you choose: (a) the browser takes the frame from the MP4 at the chapter's time, (b) the render job saves one still per scene to storage, or (c) draw a still from the script with `stage.frameSvg(t)`? Any problem with R2 storage, Range requests or Cloudflare Access for (a)?
16. Before rendering there is no video. Is a drawn preview of the card with an estimated timestamp possible and cheap, or should the screen show only the scene text until a video exists?
17. Is there any existing output (contact sheet, audit images, voice check results with times) that we can reuse to point at an exact second rather than only the start of a scene?

### E. Prompts and limits
18. Limits today: comment 1000 characters, note 1500, 20 comments, 10 scenes. Do any need to change?
19. Should the ready prompt be built from the warning data by a template (no AI call), or by the existing `PromptImprover` / `improve-prompt` endpoint? How many Gemini calls does a scene rewrite use?
20. Are there rules a generated prompt must never break (show rules, locked scenes such as the hook or quiz, reviewer-model separation)?

## Please reply in this form
1. Answers by number (1 to 20).
2. The sample `review` JSON.
3. Files we must not touch, and anything you want done differently.
4. Your suggested build order, in small steps that can each be reviewed.

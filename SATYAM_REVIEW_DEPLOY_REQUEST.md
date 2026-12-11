# Satyam: please review and deploy the review screen changes (dev)

From: Aditya. Date: 2026-12-10. You can give this file to your Claude Code.

The change is pushed: branch `aditya/review-details`, commit `07d9f0c`, one commit on top of `main` at `e804287`. It is not merged.
https://github.com/satyamraj2101/academy/tree/aditya/review-details

## What changed
On Studio → course → Review scripts:
- Every warning has **Details**: what is wrong, where, why to fix it, and a suggested prompt.
- When the lesson has a video, the affected scenes show their **frame and timestamps**.
- The prompt can be **sent now**, or **put on the scenes** (or the note) to edit first.
- **Published scripts can be rewritten by AI.** This makes a new version for review; the live video stays.
- An expected warning can be **dismissed** and brought back.

Files: `video-drafts.ts` (returns the live `video` with a draft; new `dismiss` action), `DraftReview.tsx`, new `ReviewWarnings.tsx` and `reviewIssues.ts`, `videoWorkflowApi.ts`, two new test files.

No database migration, no Modal or engine change, no new function file, no change to the warning data the engine writes.

## Different from your suggested build order
- Details are worked out in the screen from the review already saved, so existing drafts get them too. Scene numbers for `repeats` and `order` are read from the sentence; if none is found the fix goes to the whole-script note.
- Screenshots are the browser seeking the MP4 (your option a). Saving one still per scene at render time can come later.
- `VideoAiEditPanel` is unchanged and still replaces the live video without review.

## Checked on my side
556 tests pass; `npm run check:split` is clean; TypeScript errors unchanged at 72. The screen was tried in a browser with sample data and a generated video, **not** against the real server.

## Please review
1. A published script becomes `superseded` once its rewrite reaches review (rejecting restores it). Is that fine now that rewrites start from published scripts?
2. `dismiss` writes to the draft's `review` column, for any academy admin.
3. A dismissed warning is matched by its sentence, so a new version starts with all warnings showing.

## Apply and deploy (dev only)
```powershell
git fetch origin
git switch main
git pull
git merge origin/aditya/review-details
npm run test
npm run check:split
npm run deploy:dev
```

## After deploying, please check (no AI or render cost)
1. Open "Structuring a Standard Lesson" version 8: each warning opens its details.
2. Open a lesson that has a live video: the frame loads and shows the right scene.
3. Dismiss a warning, reload, and bring it back.

Optional, uses AI calls: send one scene rewrite from a **published** script, confirm a new version appears and the live video is unchanged, then reject it. This path is not yet tested.

## Also waiting
- Tracker item for this work (you mentioned ISS-075), or tell me to add it.
- Two earlier commits are not pushed yet: the key vault Gemini prefix fix (`271a503`) and the lesson stuck at 99% fix (`bc98bf8`, ISS-063). I can push them too.

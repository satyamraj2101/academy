# The engine test set (bench/)

Eight real lessons from the studio (743 to 2,857 characters of lesson text), each with the plan and scenes the writer saved for it, so a change to the
planner or the reviewer is measured on the same lessons every time instead of being judged by one example. The lessons are course content, so they are NOT committed: `bench/lessons/*.json` is git-ignored and
made on your machine by `bench/collect.mjs` (read-only against the studio). Run the collector first.

```
# the keys: a file with ACADEMY_ADMIN_BASE_URL, ACADEMY_SERVICE_API_KEY, CF_ACCESS_CLIENT_ID/SECRET and the AI keys (strip a BOM from a .env first)
node --env-file=KEYS bench/collect.mjs 8                                   # refresh the lessons from the studio
node --env-file=KEYS bench/run.mjs plan  --model gemini:gemini-3.1-flash-lite --tries 3
node --env-file=KEYS bench/run.mjs judge --model gemini:gemini-3.5-flash --thinking default,default#2,low,minimal [--lessons 03,05]
```

`judge` scores each lesson's saved scenes once per setting. The first setting is the baseline; `default#2` is the baseline run a second time, which shows how
much the scores move on their own (the noise floor). A setting is fine when it agrees with the baseline about as well as the baseline agrees with itself.
`plan` asks the planner for a plan `--tries` times per lesson and counts the plans that pass the old rules (3 objectives, no repair) and the current ones.

Mind the daily limits: a Gemini Flash model (not Lite) allows about 20 requests a day per project, and a review is 3 to 4 calls. Use a Flash Lite model for
bulk runs and a Flash model for a lesson or two.

## What it showed (2026-12-13)
- Planner, 24 real plans per run, gemini-3.1-flash-lite: first-try plans that pass: old rules 12/24 and 16/24 in two runs (50%, 67%), current rules 21/24 (88%)
  after the repairs (quizzes moved apart in both directions, objectives checked by the recap, 2 objectives for short lessons). One run is a small sample.
- Reviewer, gemini-3.5-flash-lite as a stand-in, 8 lessons x 4 runs: two runs of the same setting agree on which scenes need a rewrite 94% of the time and on the
  lesson-level findings 88%. `low` thinking: 88% and 71%, and one lesson came back as invalid JSON. `minimal`: 96% and 63%, and 2 of 8 lessons came back as
  invalid JSON in the first run. A Flash Lite model thinks little anyway, so the call time did not change (1.2 s).
- Reviewer, the slow thinking models (3.5 and 3.6 Flash): not measured here. They hit their daily limit during the benchmark. Single calls: 3.5 Flash 4.2 s with
  its own thinking, 1.0 s at `low`, 0.7 s at `minimal`. In a real script the 5 calls of 3.5 Flash took 167 s (33 s each). Confirm on them after the limit resets.

So scoring scenes runs at `low` thinking by default (`ROLE_THINKING.judge_scenes`); the whole-lesson review keeps the model's own setting;
`AI_THINKING_JUDGE_SCENES=default` puts the old behaviour back; `minimal` is not used because it broke the JSON on small models.

## The review panel (2026-12-15)
`AI_REVIEW_PANEL=on` turns scene scoring into a panel: the first two models of the `panel` role (one per model family) score each group of four scenes side by side,
each with the rubric lines in a different order (a judge leans toward the first line), and a third is asked only when they disagree (one calls a scene weak and the
other does not, or a dimension is two points apart). A scene's score is the lower middle value of the judges' scores, so a problem one judge saw is not averaged away.
A member that is used up is replaced by the next one; with nobody left the review falls back to the single-reviewer stages as before. It is off by default because it
asks about twice as many reviewer calls. Measure it with:

```
node --env-file=KEYS bench/run.mjs panel --single groq:openai/gpt-oss-120b --panel groq:openai/gpt-oss-120b,gemini:gemini-3.5-flash-lite,cloudflare:@cf/meta/llama-3.3-70b-instruct-fp8-fast --runs 2 --lessons 01,04,06
```
It prints how stable each is (run 1 against run 2), the panel against the single reviewer, the calls, and how often the judges split.

## The Modal budget
`MODAL_BUDGET_USD` (a Pages variable) sets a monthly budget for videos (about $0.62 each, counted like the engine page does). Once the videos made this month plus the one being
approved would pass it, approving a script is refused with the reason; the engine page shows the budget next to the estimate and turns to "nearly used" at
`MODAL_BUDGET_WARN_PCT` (default 80). A superadmin can pass `overBudgetOk: true` to go past it. Nothing set means no limit.

## Human labels: the only way to know which reviewer is right (2026-12-15)
Stability is not accuracy. Mark every scene of the test lessons weak or fine, without looking at any reviewer, and score the reviewers against you:

```
node bench/label.mjs sheet                        # bench/labels/labels.csv: one row per scene (80 scenes in 8 lessons), about 2 to 3 minutes a lesson
# write y (weak: needs fixing before students see it) or n (fine) in the "weak" column, save
node bench/label.mjs score bench/results/panel-v1.json bench/results/groq-effort.json
```
It prints, for each reviewer setting: how many of your weak scenes it caught, how many of your fine scenes it flagged, agreement and Cohen's kappa (agreement beyond chance).
`bench/lessons/` and `bench/labels/` are git-ignored (course text) and must stay together: `collect.mjs` refuses to replace a labelled set. If a second person labels a copy of
the sheet, `score --labels other.csv` shows how much two people agree, which is the most any reviewer can be expected to.

## The review queue
A script whose review could not be done when it was written (the free reviewers were used up) is saved at once and marked `review.pending`. The site queues one
`lesson_script_review` job for it, to start when the limit starts again (about ten minutes later when no time is known). The job scores the saved scenes and the whole lesson with the
free reviewer stages (never the paid model), updates the draft's review and flags, and clears the mark. While `pending` is set, approving is refused with the reason
and the time (a superadmin may pass `acceptUnreviewed: true`). A real failure (not a limit) stops the waiting: the script becomes approvable, flagged "not reviewed".

## The router
A model's day of tokens is now budgeted (Groq: 190,000 a day, kept under its 200,000), counted at the expected size of the answer (`estOut`), not the most it may take. A model that
fails three calls in a row (a timeout, a 5xx, an answer that is not JSON) is left alone for 5 minutes, then one call probes it; a 429 never counts. The thinking level sets
gpt-oss's reasoning effort on Groq (low for scene scoring), which is what fills the token budget.

## What the research doc's reviewers did here (2026-12-15)
GLM-4.7-Flash on Cloudflare answered, but took 113 s a call and flagged no scene as weak in lesson 01 (the others flagged 1 to 4); Qwen3.8-27B on Cloudflare timed out (408);
DeepSeek v4.1 Flash is not available on the Workers Free plan (403). None fits as a live reviewer. Qwen3.8-27B on Groq was not tested (Groq's daily tokens were used up that day).

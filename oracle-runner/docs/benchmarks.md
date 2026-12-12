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

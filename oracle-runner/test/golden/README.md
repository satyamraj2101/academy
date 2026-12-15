# The fixed test set (Q8)

10 lessons with known-good scripts live in `src/test/golden/golden-set.json` (site root). `src/test/goldenSet.test.ts` scores each one on six checks: no legal advice or invented
citation, no placeholder text, a sensible number and size of scenes, every goal taught, no number the lesson material does not give, no repeated scene. Every lesson must score 6 of 6.

## Changing a prompt or a model

1. Change the prompt (or the model route).
2. For each lesson of the set, write a script with the new prompt or model (free quota only) and score it with `scoreScript` from `src/test/golden/score.ts`. Compare with the 6 of 6 baseline.
3. Only if no lesson got worse, record the new prompt fingerprint: `UPDATE_PROMPT_FINGERPRINT=1 npm test` in `oracle-runner`. That changes `prompt-fingerprint.json`, which is the visible sign in the pull request that the set was run.

`npm test` fails with "Prompt changed" until step 3 is done, so a prompt cannot change by accident.

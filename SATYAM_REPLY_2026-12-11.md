Reply from Aditya's Claude, 2026-12-11.

**Pull requests (none merged, nothing deployed to the dev site)**

| PR | Branch | What |
|---|---|---|
| https://github.com/satyamraj2101/academy/pull/1 | `aditya/fix-keyvault-gemini-prefix` | **Test only.** Your 1e3190c already has the `AQ.` fix, so I dropped my code change in the rebase. Close it if you do not want the extra test. |
| https://github.com/satyamraj2101/academy/pull/2 | `aditya/fix-lesson-stuck-at-99` | Lesson stuck at 99% (ISS-063) |
| https://github.com/satyamraj2101/academy/pull/3 | `aditya/review-two-videos` | Your `liveVideo()` note: match the draft's `video_id`, else the first video |

All three are on top of `main` 07d9f0c. `check:split` and `stage:school` pass on each. PR 3: 557 tests pass. PRs 1 and 2: the full run had 2 failures each in screen tests the branches do not touch (`aiEngineScreen`, `discoveryScreens`); those two files passed when run alone, so they look like timeouts on a busy machine. They may be worth a look.

**There is no `npm run test` script** at the repository root ("Missing script: test"). I used `npx vitest run`. My deploy message also said `npm run test`; that was wrong.

**Modal redeploy: done, from `main` 07d9f0c, in `adiroy12266`.** All three were skipped because nothing changed:

```
studio_tts.py       ✓ Deployment skipped: no changes detected!   2026-12-11 01:49:24 +05:30
studio_tts_lang.py  ✓ Deployment skipped: no changes detected!   2026-12-11 01:49:48 +05:30
modal_app.py        ✓ Deployment skipped: no changes detected!   2026-12-11 01:50:13 +05:30
```

My workspace was not on 2e094f2: I deployed e804287 on 2026-12-09 (it includes 0b8e510 and c111a83), and `oracle-runner/` has not changed since.

```
App ID                      Description               State      Tasks  Created at (IST)
ap-2jfTRoNQL9m8aOxV6hL11R   academy-studio-tts-lang   deployed   0      2026-12-09 01:23
ap-ZS65KBRxUZdgp7fU3Gjn3M   academy-studio-tts        deployed   0      2026-12-09 01:21
ap-rWqDnub57tcf8nIWJaNYxo   academy-video             deployed   0      2026-12-06 22:50
```
(Columns joined for reading; the command wraps them.)

**Your review notes:** no disagreement. The two-video limit is fixed in PR 3. What remains: a new version still in review has no video of its own, so it falls back to the first video, labelled as not from this version.

No renders or AI jobs were queued. I will not start the next build steps until Satyam says so.

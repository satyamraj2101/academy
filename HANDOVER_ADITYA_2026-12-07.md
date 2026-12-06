# Aditya: your side of the work (2026-12-07)

**How to use this file.** Open the project in Claude Code and tell it: "Read `HANDOVER_ADITYA_2026-12-07.md` and `HANDOVER_ADITYA.md` (section 8b), then do part A first, and report after each part." Everything here is for the **dev** setup only. `deploy:prod` stays disabled (ISS-009). Never print or commit secrets; update the SPacademy tracker as you go (rules in part H).

Satyam must run `git push origin main` first. The commits you need are `07581b3`, `1e3190c`, `68bb328`, `f3fdb60` (newest last). Without the push there is nothing to pull.

---

## What changed since your last pull (short)
1. **Plan = project plan of a course.** The "discovery" now compares itself with the real course (status per lesson, drift, what exists only in the course), can sync either way, and can be made for a course that has none. Server: `functions/api/admin/academy/_plan.ts`, `_planDb.ts`, `discovery.ts`. UI: `src/admin/components/discovery/PlanPanel.tsx`.
2. **Contracts in videos look like real documents** (letter-size serif page, numbered clauses, redlines, signature block) instead of a web card. `oracle-runner/src/stage/paper.mjs`, `cards.mjs`. Font: Source Serif 4 in `oracle-runner/assets/fonts/` (OFL licence included).
3. **Every video block opens its script and the words can be edited by hand** (`_scriptEdit.ts`, `video-drafts.ts` actions `edit` and `import`, `SceneEditor.tsx`, `VideoScriptButton.tsx`).
4. **Other languages, voice and captions only** (any language): `video-locales.ts`, `_locales.ts`, migration `0043`, runner `src/locale/*`, `src/cloud/locale.mjs`, new GPU app `oracle-runner/cloud/studio_tts_lang.py` (Modal app `academy-studio-tts-lang`, chatterbox-tts 0.1.7 multilingual).
5. **Gemini capacity:** both Flash Lite models serve scripts, Gemini's day is counted in Pacific time, the key vault accepts `AQ.` keys, a `small` AI role for one-line jobs. Gemma 4 is last resort only (measured slow and unreliable).
6. **Voice is spoken at 1.30x** (`src/stage/pace.mjs`, `cloud/studio_tts.py`) and **Soomy reads Lily's questions aloud**.
7. **Modal worker guard:** a workspace takes only the video jobs whose voice apps are deployed in it (`_claimable_types` in `modal_app.py`).
8. **MCP server rewritten** (`mcp-server/`, 76 tools, guide). Compiles. **No tests and no README yet.**

Dev database: migrations up to `0043` are already applied on the dev D1 (Satyam did it). The dev site and Satyam's Modal workspace already run all of this.

---

## Part A (urgent): make your Modal workspace work (`adiroy12266`)
**Why:** the dev site wakes both Modal workspaces. Your workspace has the older `academy-video` app and **no voice apps**, so when it takes a render it fails in 10 seconds with `App 'academy-studio-tts' not found in environment 'main'` (two renders failed this way on 2026-12-06 at 20:28 and 20:32 UTC).

Do, logged in to **your** Modal workspace (`python -m modal profile current` must show `adiroy12266`):
```powershell
cd oracle-runner
python -X utf8 -m modal deploy cloud/studio_tts.py
python -X utf8 -m modal deploy cloud/studio_tts_lang.py
python -X utf8 -m modal deploy cloud/modal_app.py
python -X utf8 -m modal app list
```
Check: `academy-video`, `academy-studio-tts`, `academy-studio-tts-lang` are all `deployed`. The apps also need the secrets `academy-cloud` and `academy-llm` in that workspace (the same names and fields as Satyam's: Academy URL, service API key, Cloudflare Access token, `MODAL_JOBS_TOKEN`; AI keys come from the key vault, so Gemini keys need not be in the secret). If a secret is missing, **stop and ask Satyam**; do not invent values. Never print secret values.

Then confirm: on the dev site queue nothing new; look at the Modal logs of `academy-video` for the line `academy-studio-tts is not deployed in this workspace` (it must NOT appear). Report the three app ids.

## Part B: pull, merge and verify locally
1. `git pull origin main`. You have **uncommitted work for ISS-063** (the lesson-stuck-at-99% fix in `src/lib/interactiveVideo.ts`, `InteractiveVideoPlayer.tsx`, `CoursePlayer.tsx`). Commit it first on a branch (`git switch -c iss-063`), then merge main; the files above were not touched by Satyam's commits, so conflicts are unlikely. If `_keyVault.ts` conflicts with your patch `271a503` (accept `AQ.` keys), **take Satyam's version** (it accepts both `AIza` and `AQ.`).
2. Install every sub-project: `npm ci`, then `npm ci` inside `mcp-server/` and inside `oracle-runner/`.
3. Get `oracle-runner/.env` and `.dev.vars` from Satyam privately (they are not in git). `.dev.vars` now includes `KEYVAULT_MASTER_KEY`: use the same value as the dev site.
4. Run: `npx tsc --noEmit -p .` (baseline **72** errors, nothing new; the 7 extra from `mcp-server/` disappear after `npm ci` there), `npx vitest run` (about 512 tests), `cd oracle-runner; npm test` (about 228 tests). All must pass.
5. Finish ISS-063: push your branch, deploy to dev (`npm run build; npm run deploy:dev`), re-check the stuck lesson on dev, update the tracker.

## Part C: click-through on the dev site (nobody has done this yet)
Sign in as a superadmin on `spotclm-academy.pages.dev` and walk through. Write what you see in the tracker (ISS-055, ISS-057 and the new ISS-064 to ISS-066).
- **Plan:** Courses > Create Course > Discovery. Open the plan of the intro course ("Contract Lifecycle Management - Introduction", plan `6fc78d91-...`, 53 lessons). Open **Course status**: percentages, differences, "Update the plan from the course" (dry run first, then apply only if it looks right). In **Outline**, each lesson shows its course status and the "plan expects a video / assignment" tick-boxes. Also: the Discovery list shows "Courses without a plan" with a **Make a plan** button.
- **Script editing:** open any lesson that has a video, press **Script and languages**. The studio opens on the script. Press **Edit the words** on a scene, change a sentence, save. A published script saves as a **new version in review**; the live video must stay untouched.
- **Languages:** in the same view, the **Other languages** box. Add Spanish: it queues a translation (needs the AI limits; if it waits, that is fine). Read the translation, change a line, **Approve and make the voice** only after Part A is done and Satyam agrees (it spends a little GPU credit).
- **AI Engine page:** key vault **Add key** with the second Gemini project; Test; confirm scripts per day (about 78 with two projects).
- **Voice:** render one short lesson and listen: 1.30x pace, and Soomy reading Lily's question in a story scene. Also check the contract page (any anatomy card) looks like a document. Report honestly if the pace feels too fast (the limit lives in `oracle-runner/src/stage/pace.mjs` and `cloud/studio_tts.py`; they must be changed together; a test compares them).

## Part D: finish the MCP server (ISS-008)
State: `mcp-server/` compiles (`npm run build`), 76 tools registered in `src/index.ts` (`ALL_TOOLS`), guide in `src/guide.ts`, client in `src/client.ts` (sends the Cloudflare Access headers `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET`, turns the Access redirect into a clear message). Missing:
1. **Tests** in `mcp-server/test/*.test.mjs` with `node:test`, a fake `fetch` (inject through `new AcademyClient({ baseUrl, key, fetchImpl })`) and a fake server that records `registerTool` calls. Cover: every tool's request path/body/method; error mapping (302 to the Access message, 401/403/409 with details); `edit_plan_outline` ops (`src/planOps.ts`) and `apply_plan_draft`; `analyzeCourse` (`src/analyze.ts`) with a course that has each defect; `publish_course` refuses when required checklist items are open; destructive tools require `confirm: true`. Add `"test": "tsc -p . && node --test test/"` to `mcp-server/package.json`.
2. **README** rewrite: setup, env names (`ACADEMY_SERVICE_API_KEY`, `ACADEMY_ADMIN_BASE_URL`, `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET`), the tool list by area, and the order to build a course (copy from `src/guide.ts`).
3. **Live read-only check** against dev: `list_courses`, `get_course_overview`, `check_course`, `compare_plan`. Then create a throwaway course through MCP (`create_plan`, `create_course_from_plan`, `set_lesson_text`, `check_course`), and delete it. A real client config example goes in the README.
4. Known gaps to decide with Satyam: no delete-course endpoint exists on the server; plan zip export/import is not exposed; the tool `sync_plan` defaults to a dry run.

## Part E: live checks that cost credit (only with Satyam's yes)
- One short lesson with a contract card rendered end to end (about $0.62), to see the new contract page, the 1.30x voice and Lily's question read aloud.
- One language on that lesson (Spanish): translation, approve, voice on the GPU, check the player offers the language and the audio stays in step. First run of `academy-studio-tts-lang`; if the multilingual model needs a Hugging Face token or the package fails to import, report the exact error.

## Part F: decisions that are Satyam's (do not decide for him)
- Whether Google's terms allow several free Gemini projects (otherwise one billed project). Until decided, 2 projects are used.
- Whether to remove `MODAL_JOBS_URL_2` from the Pages settings until Part A is done.
- Production promotion (ISS-009), including a **production** key-vault master key before any key is stored there.

## Part G: known limits to keep in mind
- Videos made by the older maker (`slide`/`spoken` scripts) cannot be edited or translated; the app says to make the video again once.
- Other-language videos keep the English on-screen cards; only voice and captions change. A language the voice model lacks gets captions only.
- Four contract clauses leave no room for signers (the card check refuses it).
- Free AI limits: about 78 scripts a day on two projects (an estimate, not measured).
- Gemma 4 on the free API was measured slow and unreliable; do not put it first in any route.

## Part H: rules for you and your Claude
- Dev only. `deploy:prod` stays disabled. Never commit `.env`, `.dev.vars` or keys.
- Tracker: Google Sheet `1AzQUoIIm2T3qQURruJ1Z6oq7gvnFjViZ_QRsbH0mOPY`. Issues on the **Tracker** tab (ISS-n on row 11+n; next free is ISS-067), activity on **Activity Log** (next row 53). Keep summaries plain; say what is verified and what is not.
- Run all three checks (tsc baseline 72, vitest, runner tests) before every push.
- Report what you did and did not verify, in plain words.

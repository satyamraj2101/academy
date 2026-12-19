# SpotCLM Academy: handover for Aditya Kumar

Written 2026-12-06 by Satyam's Claude session. Give this file to Claude Code and say: "Read HANDOVER_ADITYA.md and set up the dev codebase, then tell me what you found." Everything below was checked against the code and the live dev setup on the date above. Where something comes from notes rather than from the code, it says "verify".

This file replaces `AI_HANDOFF.md` and `ROADMAP.md` as the starting point. Those two describe the old marketing site only and are out of date for the Academy.

---

## 0. Rules for the Claude that reads this

1. **Never print, log, commit or paste a secret** (API keys, tokens, `.env`, `.dev.vars`, service keys). Names of variables are fine. Values are not.
2. **Ask the human for secrets and account access.** Section 3 lists what is needed and who holds it. Do not try to find them elsewhere on the machine.
3. **Dev account only.** Before any `wrangler` deploy or database command, run `npx wrangler whoami` and confirm the account id starts with `4bffca0f`. `npm run deploy:prod` is disabled on purpose. Do not touch Satyam's (production) account without an explicit yes from Satyam.
4. **Do not push to GitHub** unless the human asks. Commit only when asked.
5. **Final product, not MVP.** Fix things properly, run the checks in section 8, and verify in a browser where a change is visible. No corner cutting.
6. **Spend as little as possible.** Lesson videos cost real Modal credit (section 6). The AI chain is free-tier only by design. Do not add paid providers or start renders without being asked.
7. After meaningful work, log it in the team tracker (section 10).

---

## 1. What this is

SpotCLM Academy is a learning platform (courses, lessons, quizzes, assignments, certificates, payments, discussion, gamification) plus an AI course and video factory. Students watch short lesson videos presented by Soomy (instructor robot), Indoo (helper) and Lily (student). The first course, "Introduction to CLM" (16 lessons), is the proving ground.

Three parts live in this repository:

| Part | Where | What it does | Runs on |
|---|---|---|---|
| Web app and API | `src/`, `functions/`, `migrations/` | React site, student and admin screens, Cloudflare Pages Functions API, D1 database | Cloudflare Pages |
| AI authoring and video engine | `oracle-runner/` | Writes courses and lesson scripts, renders videos | Modal (cloud), also runnable locally |
| MCP server | `mcp-server/` | Lets an AI client use the admin API | Local |

Nothing is live to real students yet. "Production" is behind "dev" while the team builds.

---

## 2. Environments and accounts (read this twice)

There are two Cloudflare accounts and they have confusing names.

| | Dev (where the work lives) | Production (later) |
|---|---|---|
| Cloudflare account | id starts `4bffca0f`, login `aroy86606@gmail.com` | Satyam's, id starts `231fbeee`, login `satyamraj620@gmail.com` |
| Pages project | `spotclm-academy`, https://spotclm-academy.pages.dev (no custom domain) | owns academy.spotclm.com and the marketing site, running an old commit |
| D1 database | `spotclm-admin`, id starts `23e5d70f` | `spotclm-admin` (same name, different id `af49f9e3…`) and it is SHARED with the marketing site |
| State | migrated through `0042` | missing newer migrations; do not touch |

**Traps**
- Both databases are named `spotclm-admin`. Always check which account you are logged into first.
- In `wrangler.toml` the comments are misleading. The top-level block (D1 `spotclm-academy-dev`, id `2ab33547…`) is only used locally; that id does not exist in the dev account, so `--remote` against it fails with error 7404. The block called `[env.production]` currently points at the DEV account's resources (D1 `23e5d70f…`, Access team domain `spotclm-academy-pages.cloudflareaccess.com`). `npm run deploy:dev` deploys branch `main`, which uses that block. Do not "fix" the labels without agreeing it with Satyam, and never point `[env.production]` at Satyam's ids until the production plan is approved (tracker ISS-009).
- The dev site and its admin API sit behind **Cloudflare Access** (email-code login). Browsers need a login; scripts need an Access service token plus a service API key (section 3).
- Production plan, not yet approved: a NEW dedicated Academy D1 in Satyam's account (not the shared marketing DB), built from migrations plus a content export, and the secrets listed in section 7.

---

## 3. What you need from Satyam before setup (Claude: ask for these, do not search for them)

Pass these through a password manager or another private channel, never chat or git.

1. Access to the **dev Cloudflare account** (log in as `aroy86606`, or be added as a member) so `wrangler whoami` shows `4bffca0f`. Also an entry on the Cloudflare Access policy "Allow Members" for the dev Pages app so your email can open the site.
2. The **git repository**: `https://github.com/satyamraj2101/academy` (see "Uncommitted work" in section 9: Satyam must commit and push first, or send a zip).
3. `oracle-runner/.env` (git-ignored). It holds the dev admin base URL, the service API key, the Access service token (id and secret), AI keys (Gemini, Groq, Cloudflare Workers AI) and the Modal wake-up token. Copy it exactly; create it **without a BOM** (PowerShell 5.1 `Set-Content -Encoding utf8` adds one and breaks the first variable). Use `oracle-runner/.env.example` as the list of names.
4. `.dev.vars` (git-ignored, repo root) for local runs: `ACADEMY_JWT_SECRET`, `CERTIFICATE_SECRET`, `GEMINI_API_KEY`, `STRIPE_SECRET_KEY`, `CF_ACCESS_TEAM_DOMAIN`. Local-only test values are fine for a local run.
5. **Modal access** (workspace `satyamraj620`, Starter plan, $30/month credit, spend limit set to $0 so work stops instead of charging). Either an invite to the workspace, or ask Satyam to run Modal commands. Needed only to redeploy the video engine.
6. The local folder `oracle-runner/batch/` (git-ignored): the written scripts for lessons 4 to 16 of the intro course. If it is not handed over, those scripts can be written again for free, but it takes about 14 minutes each on the free tier.

---

## 4. Setup, step by step

Needs Node 20 (`.nvmrc` and `.node-version` pin 20.10.0) and, only if you will deploy Modal, a recent Python 3 with the `modal` package (`pip install modal`, then `python -m modal setup`). The Modal containers themselves run Python 3.12.

```powershell
git clone https://github.com/satyamraj2101/academy.git
cd academy
npm install
cd oracle-runner; npm install; cd ..
cd mcp-server; npm install; cd ..
```

Put `.dev.vars` in the repo root and `.env` in `oracle-runner/` (section 3). Then:

```powershell
# one-time local database
npx wrangler d1 migrations apply spotclm-academy-dev --local
# run the app: Vite on http://localhost:3000 (what you open), Pages Functions on :8788
npm run dev
```

Local admin login uses the same Cloudflare Access setup; ask Satyam how he signs in locally if the admin screens refuse you (`CF_ACCESS_TEAM_DOMAIN` must be set, the API fails closed otherwise).

Check that everything is healthy (section 8) before changing anything. Record the baseline.

---

## 5. Codebase map

```
src/
  App.tsx, main.tsx, i18n.ts        app shell, routes, languages
  academy/                          student API client (api.ts), auth context
  pages/academy/                    student screens: CoursePlayer, QuizPlayer, DiscussionPanel,
                                    LessonFeedback (new), Checkout, Dashboard, Leaderboard ...
  pages/instructor/                 instructor screens
  admin/                            admin app (AdminApp, layout, pages/academy/*)
  admin/components/CurriculumBuilder.tsx   the course builder
  admin/components/builder/         lesson editors, AI panels, and the Video Studio (section 6)
  lib/                              videoClock.ts, interactiveVideo.ts (chapters, checkpoints), toast ...
  test/                             vitest tests (src/**/*.test.ts[x])
functions/api/
  academy/                          student API: auth, courses, lessons, quizzes, payments, discussions,
                                    gamification, certificates, feedback.ts (new)
  admin/                            admin API behind Access: middleware.ts (auth), service-keys.ts, users ...
  admin/academy/                    course, lesson, quiz, AI and video endpoints (see section 6)
migrations/0001 ... 0042            D1 schema, applied by hand on dev (section 8)
oracle-runner/                      AI course and video engine (section 6)
mcp-server/                         MCP wrapper over the admin API
course-content/course-01/           authored material and review notes for the first course
scripts/                            dev.mjs (local launcher), render-og.mjs (share card image)
```

Auth model in one paragraph: students log in with their own JWT (`ACADEMY_JWT_SECRET`, `verifyAcademyUser`). Admin endpoints require a Cloudflare Access login (`verifyAdminRequest`, permission `academy`), or a service API key (`sk_...`, table `service_api_keys`, role `service`) plus the Access service token headers for non-browser clients. The runner uses the second route.

Conventions worth keeping: the repo TypeScript is not strict, so narrow results with `'error' in x`. `npm run lint` is `tsc --noEmit` and currently reports **74 known errors from before this work** (mostly `fetchAPI` returning `unknown` in the student pages). Do not add to that number; fixing the baseline is a good first cleanup job.

---

## 6. The AI course and video system (the part that needs the most care)

### The flow for a lesson video (built 2026-12-05/06)

```
creator answers questions  ->  AI writes script (draft)  ->  creator reviews, comments on scenes,
AI rewrites only those scenes  ->  creator approves  ->  video is rendered and published
```

Nothing renders until a person approves. A direct "create video" request is refused by the server (`ai-jobs.ts`). A first video must go through the Video Studio.

- **Video Studio** (admin, opens from the course builder: "Plan videos"): `src/admin/components/builder/VideoStudio.tsx` with three tabs: `CourseBriefPanel` (questions), `ScriptsPanel` and `DraftReview` (scripts, scene comments, approve), `FeedbackInbox` (learner feedback to revisions). Any screen can open it with `openVideoStudio({ tab, lessonId })`.
- **Server**: `functions/api/admin/academy/course-brief.ts`, `video-drafts.ts`, `content-feedback.ts`, rules in `_videoWorkflow.ts` (pure functions, unit tested). Student side: `functions/api/academy/feedback.ts` (enrolled only, 20 per hour).
- **Tables** (migration `0037`): `academy_course_briefs`, `academy_video_drafts`, `academy_content_feedback`. Draft states: writing, review, approved, rendering, published, failed, rejected, superseded (`canMove` in `_videoWorkflow.ts` is the single source of truth).
- **Required questions**: audience, outcome, level. The server answers 409 with the list of missing ones if you try to write earlier. The AI is given up to 8,000 characters of the creator's answers per lesson (`BRIEF_BUDGET`); answers may be 20,000 characters.
- **Revisions**: comments are attached to scenes; only commented scenes are rewritten, every other scene is kept exactly (tested in `oracle-runner/test/quality.test.mjs`).
- **Learner feedback**: Feedback button in `CoursePlayer.tsx` (`LessonFeedback.tsx`) attaches the video time and chapter. In the inbox, picking items and choosing "Improve" turns them into scene comments for a new draft.

### Course discovery (built 2026-12-06): plan the course before it exists

The **Create Course** button in the course manager now opens `/admin/academy/courses/discovery` (the AI wizard and "empty course" are links on that page). A discovery is a plan the creator builds first and the video engine later reads.

```
brief + requirements -> outline (modules, lessons, key points, examples) -> notes, glossary, resources
   -> agent: interview / outline draft / alignment check  ->  export zip <-> import zip  ->  create the course
```

- **What is stored**: one JSON document per discovery (`academy_discovery.doc`, schema in `functions/api/admin/academy/_discovery.ts`) and the attached resources (`academy_discovery_resources`, migration `0038`). Files go to R2 under `discovery/<id>/`, are not public, and download only through the authenticated `discovery-resources?download=1`.
- **Saving**: the screen autosaves 1.2 s after typing stops and sends the version it loaded. A save on an old version gets 409 and the screen offers "Load the newer version" or "Keep my version". The local text is never replaced by the saved copy while typing (the server trims text).
- **Reading files**: `_extract.ts` reads text, subtitles, HTML, Word and PowerPoint (JSZip). A PDF goes to Cloudflare `env.AI.toMarkdown`; **that path is written but was not exercised against the live service yet**. If it fails the resource shows "Text could not be read: paste it" and the creator pastes the text.
- **Drafting the outline is a background job, not a web request** (`discovery_draft`, added 2026-12-06). `discovery-draft.ts` queues it and wakes the worker; `oracle-runner/src/discovery/` does the work with the same free provider chain as the video scripts (new roles `analyze` and `outline` in `ai.mjs`):
  1. **Ask the basics** (screen: `DraftStudio.tsx`): modules, lessons per module, minutes per lesson, total hours, depth, teaching approach, which documents, replace or add after, free guidance. The size is worked out by `shape.mjs` (mirrored in `_discoveryDraft.ts`; a test compares them).
  2. **Read every document in full** (`analyze.mjs`): chunks of 14,000 characters, up to 40 per document; each chunk gives sections, topics, terms, procedures, facts, examples, warnings. A PDF the page could not read is re-read on the worker (`pdf-parse`). The result is saved on the resource (`analysis`, migration `0039`) and reused while the text is unchanged.
  3. **Plan** (`outline.mjs`): modules and lessons in teaching order from the analysis, sized to the request, each tied to a document and section; a plan of the wrong size is sent back with the problem named (up to 3 tries).
  4. **Detail** per module from the exact passages that belong to it (`chunk.mjs` retrieval): summary, objectives, key points, example, mistake, and questions for the creator where the documents are silent. The prompt forbids inventing facts.
  5. **Cover and repair**: every "must cover" item is looked for; a missing one becomes a lesson; thin lessons get one more try (a worse answer never replaces a better one).
  The result is a **proposal** stored in the job result; nothing changes in the discovery until the creator ticks modules and clicks "Use this outline". "Only read the documents first" runs the same job with `analyzeOnly`, so the creator can open "What the AI found" on each document before drafting.
- **Other agent actions** (`discovery-agent.ts`, request/response through `_aiText.ts`, Gemini then Workers AI, daily cap 200): `interview`, `align` (findings with one applicable operation each, validated by `cleanOps`/`applyOps`), `outline` (a quick one-call outline, kept as a fallback), `fill-brief` (fills the brief, requirements, glossary and notes from an uploaded Markdown/Word/text file; the creator ticks what to use).
- **Export/import** (`discovery-zip.ts`): GET builds a zip: readable markdown per module/lesson/note, `resources/` with extracted text and the original files, `README.md`, `AI-INSTRUCTIONS.md` (rules for the creator's own AI), `manifest.json`. POST with a zip previews every change (nothing saved) or, with `apply=1&version=N`, saves it. Round trip is tested: an untouched export imports as zero changes. Matching is by the `id:` in each file's front block, then by title; lessons moved between module folders are followed; removals only apply when the creator ticks the box; unknown `##` headings are kept as notes.
- **Create the course** (`discovery.ts` action `create-course`): needs `readiness().ready`; creates the draft course, modules, lessons (first text from the outline entry), and **answers the video studio's required questions** from the brief, so the creator is not asked twice. The lessons and modules are linked back in the document (`lessonId`, `moduleId`). It claims the discovery first (status `converting`) so a double click cannot make two courses, and undoes everything if a step fails.
- **How the video engine gets it**: no engine change. `course-brief.ts` `?text=1` (which the cloud worker already calls for each lesson) now appends `discoveryText()`: the lesson's outline entry, the module, glossary terms it uses, and excerpts of its linked resources (and resources no lesson uses). Budget 10,000 characters on top of the 8,000 for the brief answers. Requirements are not repeated there because they were copied into the brief.
- **Screens** (widened on 2026-12-06, max 1600 px): the outline tab is a navigator plus an editor; a right rail shows readiness and the next step (`nextStep.ts`); the brief tab starts with the document upload. The AI course wizard has the feature guide beside the form.
- **Tests**: `src/test/discovery.test.ts` (document, files, merge, operations, engine text), `discoveryExtract.test.ts`, `discoveryScreens.test.tsx`, `discoveryDraft.test.ts` (sizing parity with the worker), `discoveryDraftApply.test.ts`; engine: `oracle-runner/test/discovery.test.mjs` (24 tests with a fake model). Verified end to end on dev on 2026-12-06 with a script that created a discovery, uploaded a real docx, ran all three agent actions, exported, edited and re-imported the zip, created a course and read back the engine text. The test course was removed from the dev database by hand (there is no course delete endpoint).
- **Not done**: no live click-through by a person yet (needs the Access login); PDF text via `toMarkdown` unverified; a created course does not follow later outline edits (only the engine text does); quizzes and assignments are not part of discovery.

### The AI engine console (built 2026-12-06): see, switch and plan the accounts

Admin, Academy, **AI Engine** (`/admin/academy/ai-engine`, `AiEnginePage.tsx`, server `ai-engine.ts`, pure rules `_aiEngine.ts`, migration `0040`).

- **What it shows**: the connected accounts (name, slot, whether the key is on the worker, a live test, calls used today against the limit, cooldown), the order each task tries the accounts, 14 days of use, recent jobs, the queue, an estimate of Modal spend, and **what we can make**: lesson scripts a day, what is left today, and how long the waiting queue takes to clear. A batch planner turns "N lessons" into days of writing, hours of rendering and credit.
- **What it manages** (no secrets): switch an account off, set a daily cap below the provider's limit, name it, and list a key the worker holds but nobody has named. The worker reads this every 5 minutes (`src/engine-registry.mjs`, used in `ai.mjs`) and obeys it. If every account of a role is off the call fails with a clear message instead of waiting.
- **Keys can be added on the page (the key vault, migration `0041`).** A superadmin types a key into a password box; the website checks its shape (`_keyVault.ts`), asks the provider if it works (`_keyTest.ts`: one request that lists models, no quota used; a key the provider refuses is not stored), encrypts it with AES-256-GCM and stores it in `academy_ai_keys`. The master key is the website secret `KEYVAULT_MASTER_KEY` (32 random bytes, base64), **never in the database**; each record is bound to its provider and slot. A key is never sent to any browser again: the page shows only its last four characters, who added it, when, and the last test. Replace, test and remove are on each account. The same key in two slots is refused (it would be counted twice). Several Groq keys are allowed (the team confirmed it with Groq; keep Groq's written reply). Every add, replace and delete is in the audit log with the provider, slot and last four only.
- **How a stored key reaches the workers**: `GET /academy/ai-engine?keys=1` opens them for the service key only (a person, even a superadmin, gets 403; never cached). The worker fetches them with the switches every 5 minutes (`src/engine-registry.mjs`) and puts each into its environment under the usual name (`GEMINI_API_KEY_2`); it replaces a secret of the same name while stored and the original comes back if the stored key is removed. The website's own AI helper (`_aiText.ts`) uses the stored Gemini keys too. The report says per account whether the worker runs on the vault key or its own secret.
- **The master key**: set on the DEV website with `wrangler pages secret put KEYVAULT_MASTER_KEY` and copied to your local `.dev.vars`. **If it is lost the stored keys cannot be opened and must be entered again.** Production needs its own master key before any key is stored there; do not copy the dev one. Keys can still be set from a terminal (worker secret) as before; the page shows those as "On the worker".
- **"Check everything"** queues an `ai_engine_check` job: the worker lists which key variables it holds (names only), tries each account with a tiny request (never the rented GPU), and reports; the page waits for the new report.
- **Several accounts**: Gemini keys `GEMINI_API_KEY`, `_2` to `_9` on the worker, each paced separately (shared counters are keyed `provider#2:model`); the website's helper uses `GEMINI_API_KEY` to `_5` (`_aiText.ts`). Cloudflare `CF_ACCOUNT_ID_2` + `CF_API_TOKEN_2` work for text roles; **picture generation (`stage/images.mjs`) still uses only the first Cloudflare account**. Several Modal workspaces: deploy the worker to each, and set `MODAL_JOBS_URL_2`/`MODAL_JOBS_TOKEN_2` (to `_5`) on the website; every new job wakes all of them and a job is claimed by exactly one. Read Modal's "No-Fee Use Limitations" before opening workspaces for free credit.
- **Capacity numbers are estimates**: a lesson script is about 25 requests (`LESSON` in `_aiEngine.ts`); a render is about 16 minutes and $0.62 (`RENDER`), 2 at once per workspace. Gemini 3.1 Flash Lite is paced at 450 requests a day per project.
- **Tests**: `src/test/aiEngine.test.ts`, `aiEngineScreen.test.tsx`, `keyVault.test.ts` (shape, encryption, testing), `aiKeyEndpoint.test.ts` (the real endpoint on an in-memory database: who may add, what is stored, what is sent back); engine `oracle-runner/test/engine.test.mjs`.

- **When the free AI limit runs out, a script job waits instead of failing** (added 2026-12-06, migration `0042`, column `academy_ai_jobs.run_after`). The writer raises `AI_EXHAUSTED` with a `retryAt`; `video-edit.mjs` (`deferIfExhausted`) puts the job back in the queue with `PATCH /ai-jobs/:id { status: 'queued', runAfter }`; `claim` skips queued jobs until `run_after`; a Modal function `wake_deferred` (every 30 minutes, a quarter core) asks `GET /ai-jobs?due=1` and starts the video worker when some are due. The draft stays "writing" with "Waiting for the free AI limit..." as its step. Before this, 32 of 54 scripts failed on 2026-12-06 when Gemini ran out. Google's daily limit starts again at **midnight Pacific time (08:00 UTC in winter)**, not midnight UTC; `ai.mjs` `untilReset()` knows this.
- **Fixed on the same day**: a revision that kept every scene crashed on `out.ai.provider` (no model call, so no `ai`; now `aiLabel`); the spell check no longer rejects the front of a hyphenated word such as "pre-approval".
- **Re-run of 2026-12-06**: the 34 scripts that failed in the 53-lesson course `eb71c521-...` were queued again and are waiting; they start at 2026-12-07 08:00 UTC and write about 18 a day while the one Gemini project lasts.

### The engine (`oracle-runner/`)

- Job queue lives in D1 (`academy_ai_jobs`). The Pages API kicks the Modal web endpoint; the Modal worker claims jobs through `/academy/ai-jobs/claim`. Job types: `lesson_script_write`, `lesson_video_render`, legacy `lesson_video_edit` (used only for "Change video" on an existing video), and the course jobs `course_from_prompt|document|transcript`.
- Pipeline (`src/stage/`): plan (learning objectives) -> write scene by scene (`write-chunked.mjs`) -> audit and repair -> reviewer from a different model family -> images (Cloudflare FLUX) -> voice (Chatterbox on a Modal GPU) -> frames (resvg) -> ffmpeg -> publish. Job entry points are in `src/cloud/video-edit.mjs`; the Modal app is `cloud/modal_app.py` (app name `academy-video`).
- Batch tooling for many lessons at once: `scripts/batch.mjs` (write, pack, approve, build; writes `REVIEW.md` for humans). The Studio flow above is now the normal route; the batch tool is for bulk runs.
- **AI providers** (`src/ai.mjs`): free chain only. Script writers: Gemini 3.1 Flash Lite, then Groq gpt-oss-120b, then Meta and DeepInfra (no keys yet). Reviewer: Cloudflare gpt-oss, Gemini 3.5, Groq. Several Groq accounts may be used (the team confirmed it with Groq; keep Groq's written reply); each is paced and counted on its own. The rented GPU model (`modal:llm`, about $4.50 an hour) is NOT in any default chain; it runs only if named explicitly in `AI_SCRIPT`. An NVIDIA trial key was used for evaluation only; its terms forbid production use and it should be revoked (Satyam's job).
- **Costs and times** (measured): writing a script takes about 4 minutes and is free. Rendering a video takes about 8 to 25 minutes and costs about $0.55 to $0.70 of Modal credit. A render of lesson 6 on 2026-12-06 took 16 minutes. All UI text says 8 to 25 minutes.
- **Redeploy the engine** after changing anything under `oracle-runner/`: from `oracle-runner`, run `python -X utf8 -m modal deploy cloud/modal_app.py` (on Windows use `-X utf8`). Modal secrets `academy-cloud` and `academy-llm` hold the keys (refresh with `modal secret create academy-cloud --from-dotenv .env --force`). The `modal` command is not on the bash PATH here; call it through python.
- Show rule for every video: Soomy leads, Lily asks, captions are burned into the video and no transcript or caption file is ever given to students. Do not change this without Satyam.

---

## 7. Secrets and variables (names only)

Dev Pages project `spotclm-academy` has these set as secrets: `GEMINI_API_KEY`, `MODAL_JOBS_URL`, `MODAL_JOBS_TOKEN`, `ACADEMY_JWT_SECRET`, `ADMIN_JWT_AUDIENCE`, `CERTIFICATE_SECRET`, `RESEND_API_KEY`, `TAWK_WEBHOOK_SECRET` (verify with `npx wrangler pages secret list --project-name spotclm-academy`). Production additionally needs `STRIPE_*`, `RAZORPAY_*` and a Modal wake-up setup. Set secrets with `npx wrangler pages secret put NAME --project-name spotclm-academy`. Plain variables are in `wrangler.toml`.

---

## 8. Everyday commands

```powershell
# front-end tests (about 300 tests, all pass as of 2026-12-06)
npx vitest run
# type check (expect about 72 known baseline errors, nothing new. Run `npm ci` inside mcp-server/ and oracle-runner/ too, or 7 more errors from mcp-server appear: it has its own dependencies)
npm run lint
# engine tests (196 pass)
cd oracle-runner; npm test; cd ..
# build and deploy the site to DEV (confirm `npx wrangler whoami` shows 4bffca0f first)
npm run build
npm run deploy:dev
# apply a new migration to DEV (dev migrations are applied by hand; `d1 migrations apply` fails there)
npx wrangler d1 execute spotclm-admin --remote --file migrations/00NN_name.sql
```

Check a table or column exists before running an `ALTER` (they are not idempotent). New migrations use `IF NOT EXISTS` and the next number is `0038`.

To test the admin API from a script, use `oracle-runner/src/api.mjs` (`api(path, { method, body })`) with `node --env-file=.env your-script.mjs`; it adds the service key and Access headers itself.

---

## 8b. Changes of 2026-12-07 (read before pulling)
- **Gemini capacity** (from Atharva's note): the `script`, `analyze` and `outline` routes now use Gemini 3.1 Flash Lite and then 3.5 Flash Lite (`oracle-runner/src/ai.mjs`), the engine cap is 480 requests a day per model (Google allows 500), a new `small` role carries one-line jobs (card text shortening), and Gemma 4 is only a last resort: measured on 2026-12-07 it took 4 to 25 s for a one-word answer, gave no answer within 50 s for a short rewrite and returned JSON that did not parse (calls to it now stop after 40 s).
- **Gemini days are counted in Pacific time** like Google's quota (`dayOf` in `ai.mjs`, `dayFor` in `_aiQuota.ts`, used by `ai-quota.ts`); everything else still counts from UTC midnight. The AI Engine capacity figure per Gemini project is now 38 lessons a day (960 requests / 25 per lesson).
- **The key vault accepts Google's newer `AQ.` keys** (and `AIza`). If Atharva's patch 271a503 is applied it will conflict in `_keyVault.ts`: take this version.
- Plan, contract pages, script editing and languages: see the commit "Plan as the project plan of a course ...". New migration `0043_video_locales.sql` (applied to dev). New Modal app `academy-studio-tts-lang` (`modal deploy cloud/studio_tts_lang.py`), not yet run end to end.
- The MCP server (`mcp-server/`) was rewritten (76 tools). It compiles; tests and README are still to do.

## 9. State of the work on 2026-12-06

**Done and live on dev**: the full video workflow above (questions, drafts, scene feedback, approval, render, learner feedback, inbox), verified end to end on lesson 6 of the intro course (script in 4 minutes, one-scene revision changed only that scene, approval rendered a 329 second video with 11 chapters and 3 questions). Free-only AI chain lock. Corrected time wording.

**Course discovery** (section 6) is built and live on dev: the Create Course button opens it, with the export/import zip and the engine hand-over. Tested end to end on 2026-12-06.

**Everything is committed and pushed**: the video workflow, batch queue, engine tuning and tests are in `main` on GitHub (`satyamraj2101/academy`). Run `git pull` and you have it. Not in git by design: `oracle-runner/.env`, `.dev.vars` and `oracle-runner/batch/` (see section 3). The course wizard (`src/admin/pages/academy/CourseWizardPage.tsx`) has per-field info buttons, a feature guide and a brief strength meter; its wording lives in `src/admin/components/builder/courseWizardInfo.ts`.

**Open items, roughly in priority order**
0. **Click through course discovery on the live dev site** and upload a real PDF to see whether `toMarkdown` reads it; then try the zip loop with your own AI. Nothing has been checked by a person on the live screens yet.
1. **Click through the Video Studio on the live dev site** (tracker ISS-055). It was verified only with component tests and API calls, because the site needs an Access login. Also test the student Feedback button with a real student account and watch the feedback appear in the inbox and turn into a revision.
2. **Replace the placeholder answers** to the course questions (audience, outcome, level, tone) in the intro course. They were test values.
3. **Lesson 6 now has a new video** (it replaced an older 68-second one in place). Review it.
4. **Intro course lessons 4 to 16**: scripts are written locally (`oracle-runner/batch/`, lesson 13 is stuck in "writing" and needs a re-run; an earlier failure came from cards holding at most 4 items and a planner rule was added). Team needs to review scripts and approve. Preferred route now: write and review each lesson in the Video Studio instead of the batch tool. About $0.70 of Modal credit each, roughly $9 for 13 lessons.
5. **Rebuild lessons 1 to 3** with the later engine fixes.
6. **Video download protection** (tracker ISS-025 to ISS-029) is not closed.
7. **Fix the 74 baseline type errors** and keep `npm run lint` at zero from then on.
8. **Production promotion plan** (ISS-009): new dedicated Academy D1, secrets, Modal wake-up, Access service-token policy. Needs Satyam's go-ahead.
9. Waiting on Satyam: keys for Groq Developer, Meta and DeepInfra from a friend (ISS-043, ISS-044), revoke the NVIDIA trial key, Modal compute-pool decision (ISS-046).
10. Housekeeping: stray `grep.exe.stackdump` files in `src/` and `functions/api/admin/`; many scratch files in `oracle-runner/` (`prev7-tmp.mjs`, `watch14-tmp.mjs`, `bench-out/`, `test-out/`); `AI_HANDOFF.md` and `ROADMAP.md` need to be rewritten or removed once this file is accepted.

---

## 10. Where things are tracked

- **Team tracker**: Google Sheet "SPacademy", id `1AzQUoIIm2T3qQURruJ1Z6oq7gvnFjViZ_QRsbH0mOPY` (team: Satyam, Aditya, Soumyadip). Sheets: Dashboard, Tracker, Activity Log, Course Tracker. Tracker header is on row 11 and issue ISS-n is on row 11+n; the next free issue is ISS-056 on row 67. Columns B to M are ID, Date, Reported By, Category, Type, Summary, Details, Priority, Assigned To, Status, Target Date, Resolution Notes. Activity Log header is on row 11 and the next free row is 51; leave Hours blank if unknown. After meaningful work, update the matching row and add an Activity Log line.
- **Plans in the repo**: `LAUNCH_PLAN.md`, `TEST_PLAN.md`, `STRUCTURAL_REMEDIATION_PLAN.md`, `SPOTCLM_ACADEMY_MASTER_PLAN.md`, `course-content/course-01/BLUEPRINT.md`. Read `LAUNCH_PLAN.md` and `STRUCTURAL_REMEDIATION_PLAN.md` before large changes; they may be partly out of date.
- **Code graph**: `graphify-out/` holds a knowledge graph. The repo `CLAUDE.md` asks Claude to run `graphify query "<question>"` before grepping, and `graphify update .` after code changes.

---

## 11. Gotchas that cost time before

- Windows PowerShell 5.1: `Set-Content -Encoding utf8` writes a BOM. `.env` must not have one.
- Some files use CRLF line endings. Make line-based edits or use the edit tool; multi-line search and replace can silently miss.
- Backslashes get stripped inside bash heredocs and `node -e` strings. Put code with backslashes in a file.
- Python on Windows needs `-X utf8`.
- Avoid chaining foreground `sleep`; use background tasks for long waits.
- `wrangler whoami` ignores `--profile`. Satyam's account is a named profile (`--profile satyam`); the default login is the dev account.
- A past "database replication lag" mystery was really two accounts with a same-named database. Always confirm the account first.
- If the Modal worker looks idle, jobs are still queued safely in D1; the Pages API wakes Modal through `MODAL_JOBS_URL`.

---

## 12. First hour checklist for Claude

1. Read this file, `CLAUDE.md`, and `oracle-runner/README.md`.
2. Ask the human for the items in section 3 and wait.
3. Install, add `.dev.vars` and `.env`, run `npx wrangler whoami` and confirm `4bffca0f`.
4. Run the three checks in section 8 and report the numbers (expect about 300 front-end tests passing, 74 baseline type errors, 153 engine tests passing). Report any difference.
5. Open the dev site, sign in, open the intro course in the builder, and click "Plan videos" to confirm the Video Studio loads.
6. Report back to the human with anything that did not match this file, then start on open item 1 in section 9.

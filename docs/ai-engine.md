# The AI engine and the script review pipeline

The engine lives in [`oracle-runner/`](../oracle-runner). It does the slow AI work that a Pages Function cannot: drafting plans and courses, writing lesson video scripts, reviewing them, and rendering the videos. It exists on the **studio** side only; the school build has none of it (see [architecture](architecture.md#studio-and-school)).

> Written from the code and the docs inside `oracle-runner/` (`README.md`, `docs/review-one-pass.md`, `docs/modal-accounts.md`, `docs/course-rules.md`). Nothing here was run against a real model, a real Modal workspace or the live job queue. See [what was not verified](#what-was-not-verified).

## The job queue

Everything the engine does starts as a row in `academy_ai_jobs` ([ERD: planning](database/erd.md#8-course-discovery-briefs-and-ai-jobs)). The admin API only queues the job and returns at once (HTTP 202); a worker does the work.

```mermaid
sequenceDiagram
  participant UI as Studio page / MCP tool
  participant API as Admin API (Pages Function)
  participant DB as academy_ai_jobs (D1)
  participant W as Modal worker (or runner)
  UI->>API: POST /api/admin/academy/ai-jobs {type, payload, account?}
  API->>DB: INSERT status = queued
  API-->>UI: 202 {id}
  API->>W: POST /kick (wake token), fire and forget
  W->>API: POST /ai-jobs/claim {types, account}
  API->>DB: one UPDATE: oldest eligible job -> running, attempts+1, lease 5 min
  API-->>W: job
  loop while working
    W->>API: PATCH /ai-jobs/:id {progress}  (extends the lease)
  end
  W->>API: PATCH /ai-jobs/:id {status: done | failed | queued, result | error}
  UI->>API: GET /ai-jobs?id=... (poll)
```

Rules that come from `functions/api/admin/academy/ai-jobs.ts`, `ai-jobs/claim.ts` and `ai-jobs/[id].ts`:

| Rule | Detail |
|---|---|
| Statuses | `queued` → `running` → `done` or `failed`. A worker may also put a job back to `queued`. |
| Claim is atomic | One SQL statement takes the oldest eligible job, so two workers can never take the same one. Eligible = queued and `run_after` is empty or past, or running with an expired lease. |
| Lease | 300 seconds (`LEASE_SECONDS`). Every progress update extends it; a worker that dies simply lets it lapse and the job is claimed again. |
| Attempts | At most 3 (`MAX_ATTEMPTS`). A job whose workers were lost 3 times is marked `failed` ("Runner lost the job 3 times"). |
| Waiting for the free AI limit | When a worker runs out of the free quota it sends `status: queued` with a `run_after` time. That does not count as a failed try (the attempt is given back), and the other queued jobs of the same type wait for the same reset. A Modal job `wake_deferred` runs every 30 minutes and starts the worker if such a job is now due. |
| Waiting while down | If no worker is running, jobs just wait in the table. |
| Worker types | A worker names the job types it can do when it claims. A Modal workspace without the GPU voice apps leaves `lesson_video_render`, `lesson_video_edit` and `lesson_voice_render` to a workspace that has them. |

### Managing the queue (admin panel)

AI engine > Queue and jobs lists every job (`GET /api/admin/academy/job-queue`: filters for status, kind, course, lesson words, dates, only mine; at most 100 rows a page; counts per status and kind over the last 30 days, read from one covering index). A person can **retry** (failed to queued, tries reset, due now), **stop** (waiting or failed jobs, with a reason; nothing running is killed), **delay**, **run next** (a `priority` column that the claim step sorts by), **release the lock** of a running job whose lease ended, and **delete** done or failed rows older than a chosen age (typed count, superadmin only). Each action is one `UPDATE ... WHERE id IN (...) AND status = <expected>` per chunk of ids, so two admins cannot clash; the answer says how many changed, how many were skipped and why. More than one job at a time, and delete, need a superadmin. Retrying a script for a lesson that already has one waiting for review shows the new version number and needs a tick; retrying a render shows count times price and needs it confirmed, follows the monthly budget and the zero-spend switch, and is refused for a service key. A service key, or a connector acting as a person, may only list and **offer** a retry or stop (`academy_job_proposals`); a person approves it in the panel. Every action is written to the audit log (`academy.job_queue.*`) with the job ids, the filter and the reason.

Job types seen in the code: `course_from_prompt`, `course_from_document`, `course_from_transcript` (build a draft course), the discovery outline job, `ai_engine_check`, and the lesson-video jobs `lesson_script_write`, `lesson_script_translate`, `lesson_script_review`, `lesson_video_render`, `lesson_video_edit`, `lesson_voice_render`.

## Who runs the jobs

| Worker | Where | Does | Started by |
|---|---|---|---|
| Course runner | `oracle-runner/src/index.mjs` (Node), originally for an Oracle Cloud VM | Course-building and discovery jobs: reads the source, designs an outline, writes each lesson, has a second model review it, and creates the draft course through the admin API. Polls every 10 s; `--once` works through the queue and exits. | Polling, or `run_jobs` on Modal |
| Modal app `academy-video` | `oracle-runner/cloud/modal_app.py` | The same Node code in cloud containers: script writing, review, translation, and scene rendering in parallel (up to 16 containers per scene batch, 64 for stage frames), cached by content hash on a volume (`academy-scene-cache`, pruned weekly). Scripts persist in volume `academy-work` so a paused run resumes. | The `/kick` call below |
| Voice apps | `academy-studio-tts`, `academy-studio-tts-lang` (Modal, GPU) | Speech for the render and for extra languages. | Called by the video app |

Both talk to the studio **only through outbound HTTPS to the admin API**, authenticated with a service key (`Bearer sk_...`, stored hashed in `service_api_keys`) plus Cloudflare Access credentials. No inbound port is opened to the worker.

### Waking the Modal worker

The Modal app exposes a small web endpoint (`web()` in `modal_app.py`): `POST /kick` with the wake token starts the video worker (`drain_video_jobs`) and the course worker (`run_jobs`) in the background and returns immediately; both exit when the queue is empty, so nothing sits idle and costs credit. `GET /version` (no token) returns `{sha, deployedAt, account}`. The site holds the wake address and token as `MODAL_JOBS_URL` / `MODAL_JOBS_TOKEN`, plus `_2` to `_5` for more workspaces.

### "Run on": choosing the Modal account

Every screen that starts Modal work has a **Run on** dropdown (outline draft, write/revise/approve a script, make a video again, translate, make a language voice, build a course). It lists every account the site can wake plus "Any account"; the choice is remembered in the browser. From `oracle-runner/docs/modal-accounts.md` and `ai-jobs/claim.ts`:

- An account's name is the first part of its wake address (`https://<name>--academy-video-web.modal.run`).
- Choosing an account puts `account` in the job payload and wakes **only** that account's worker. The claim step gives a pinned job only to a worker that says it runs in that account (`payload.$.account` must be empty or equal). Until that worker runs, the job stays queued.
- A job with no account is taken by whichever worker claims first.
- A worker learns its account from `ACADEMY_MODAL_ACCOUNT`, set into the image when it is deployed (the active Modal profile). A worker that does not name its account (an old deploy, or one started by hand) takes only unpinned jobs.
- More workspaces are added on the AI Engine page (superadmin): wake address, wake token and optional Modal tokens, stored encrypted under `KEYVAULT_MASTER_KEY` (`academy_modal_workspaces`, shown only as last four characters). Through Claude (MCP), `list_modal_accounts` shows the names and the script and language tools take an optional `account`.
- Deploys to workspaces are done by the GitHub workflow `deploy-modal.yml`, with a daily version check (`check-modal-versions.yml`); see [environments](environments.md).

## AI providers, keys and quota

- `oracle-runner/src/ai.mjs` routes each step by **role** (`AI_DRAFT`, `AI_REVIEW`, ...) to Gemini, Anthropic, OpenAI-compatible hosts or Cloudflare Workers AI. A provider with no key is skipped; on 429/5xx it retries with backoff, then falls through to the next.
- Keys are either worker secrets or entered on the AI Engine page, where they are kept encrypted (AES-256-GCM) in `academy_ai_keys`; the ciphertext never goes to a browser.
- Free-tier use is counted so no worker spends another's allowance: `academy_ai_quota` (today and cool-downs), `academy_ai_usage_daily` (history), `academy_ai_usage` (the prompt-improver cap). The AI Engine page can also pause everything or one course (`academy_engine_switches`) and shows the feed of what the engine did (`academy_engine_events`).
- Reviewer and writer should be different model families: `review.mjs` (`withDifferentJudge`, `topWriterFamily`) picks a judge outside the writer's family, and an optional panel (`AI_REVIEW_PANEL=on`) asks several judges and aggregates.

## From plan to published video

```mermaid
flowchart LR
  P["Discovery plan<br/>(approved changes only)"] --> B["Brief: the creator answers<br/>the AI's questions"]
  B --> S["Script written<br/>academy_video_drafts: writing"]
  S --> R["One-pass review<br/>(next section)"]
  R --> H{"Person reviews<br/>and approves?"}
  H -- "reject, with reasons" --> M["academy_rejections +<br/>course rules"] --> S
  H -- approve --> V["Render on Modal<br/>scenes in parallel, voice on GPU"]
  V --> L["Published into the lesson<br/>as an interactive_video section"]
  L --> F["Learner feedback<br/>academy_content_feedback"]
  F --> S
```

Course rules from the plan ("must avoid exclamation marks", "no real company names", length per lesson ...) are read into one rule set (`src/stage/course-rules.mjs`, [`docs/course-rules.md`](../oracle-runner/docs/course-rules.md)) that both the writer and the reviewers obey; fixable breaches are corrected with no model call. A person's rejections and their reasons are kept (`academy_rejections`, `academy_course_rules`) so the next script avoids them. A narrator voice and visual style are locked per course when the first script is approved (`academy_course_voice`). Gates a person can go past (blocking review flag, unreviewed script, over-budget script, publish with the checklist open) must give a reason, which is recorded in `academy_overrides`.

## The one-pass script review

Source: [`oracle-runner/src/stage/review-pass.mjs`](../oracle-runner/src/stage/review-pass.mjs), used by step 4 of `writeChunkedScript`; design notes in [`oracle-runner/docs/review-one-pass.md`](../oracle-runner/docs/review-one-pass.md).

**The problem it replaced.** The old loop scored each scene alone (4 per reviewer call), rewrote low ones without seeing their neighbours, and only afterwards asked whole-lesson questions (repeats, order, coverage), which were shown but never acted on. A rewrite fixed one scene and broke a neighbour, and each review found something new.

**What it does now:**

1. **Collect** every problem from one look at one version: scene scores (weak scenes), one whole-lesson call that reads every scene in full (repeats, empty scenes, order, coverage), and an exact no-model check that no quiz asks about an objective before a teaching scene taught it. One merged list; each issue has its scene numbers, a type (`order`, `repeat`, `empty`, `ahead`, `coverage`, `weak`), an action (`rewrite`, `move`, `drop`) and a note. An `empty` issue is always a drop.
2. **Plan** one combined change (`planFixes`, pure): moves first, then drops, then rewrites. A move or drop is made only if the plan stays valid (no quiz before its teaching, every objective still taught, at least 8 scenes, hook and recap fixed); otherwise it becomes a rewrite with the reason saved. Limits: at most 2 moves, 2 drops, 6 rewrites. Each scene is rewritten once with **all** its issues.
3. **Apply** together. Each rewritten scene gets all its issues plus what the scenes before and after say, what is already taught and what comes later. The result must pass the same whole-script checks as any script, or the whole fix is thrown away.
4. **Re-check.** If the new version has more problems than the old, the old is kept. Up to 2 rounds: another round runs only while the count strictly falls. What is still wrong is saved as `review.open` (type, scenes, note, reason) and shown in the studio's "Look at these first" list. Audit findings on the finished script are in the same list (type `audit`).

In a **revision**, only the scenes the creator commented on may change; issues on other scenes stay open with that reason. A scene that adds nothing is removed even if it was the only one teaching an objective: the objective moves to the scene before it, which is rewritten to teach it. Scene numbers in the review are given in the finished script's numbering, which is what the studio shows.

## What was not verified

- **No real model run.** The review document itself says the tests use mock replies only; how often the reviewer names the right scenes, and whether the rewrite obeys all issues at once, is unmeasured. This page repeats that, it does not add evidence.
- Nothing was run on Modal or against the live queue. Job types, the lease and attempts come from reading `ai-jobs*.ts`, `claim.ts`, `modal_app.py` and `index.mjs`.
- The list of job types was collected by reading, not from an authoritative registry; a type added only elsewhere may be missing.
- The Oracle VM setup in `oracle-runner/README.md` may be historical (the Modal path is the cloud one); whether any VM still runs is not visible from the repo.
- Provider routing defaults (`.env.example`, `config/provider-verdicts.json`, `docs/ai-models-map.md`) were not read in detail.

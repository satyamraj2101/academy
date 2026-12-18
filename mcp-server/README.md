# SpotCLM Academy MCP server

Lets Claude (or any MCP client) build and manage courses on the Academy **studio** (the dev site). It is a thin layer: every tool is one or a few requests to the admin API (`/api/admin/academy/...`), so validation, permissions and the audit log stay where they already are. 133 tools: 52 only read, 15 are destructive and need `confirm: true`.

Start with the testing guide: [TESTING.md](TESTING.md).

## Two ways to use it

- **On your computer** (this folder): Claude starts it as a program. It can read and write files on your computer. One key and Access token, shared by whoever uses that computer.
- **As a connector** (`../mcp-remote`): an online address you add in Claude's Settings > Connectors. Each course creator signs in with their own admin login and everything they do is under their own name. Files are exchanged as web addresses.

The tools are the same code in both.

## What it can do

| Area | Tools |
|---|---|
| **Plan a course** | create, edit and list plans (brief, requirements, outline, notes, glossary); add documents; ask the discovery agent; have the engine draft the outline; create the course from the plan; compare and sync a plan with the real course; make a plan for an existing course; export a plan as a zip and read a changed one back. **Changes to a plan wait for a person's approval** (see below) |
| **Build the course** | courses (create, change, publish, duplicate, read the whole course at once), modules, lessons, lesson text and content blocks, reordering and moving |
| **Change what exists** | add, change, move and remove single blocks; lesson history (list, read, restore); merge lessons; split a lesson; AI suggestions for rewording text and quizzes (suggestions only, never saved by themselves) |
| **Assess** | quizzes and questions (create, change, validate, attach to a lesson), graded assignments, assignment and quiz templates |
| **Videos** | the course's video questions, write scripts for one lesson or many, read the review (scores, warnings), edit the words, dismiss an expected warning, approve (starts the render, costs credit) or reject, jobs, languages (translate, edit, approve, remove) |
| **Around the course** | prerequisites, learning paths, uploading images, videos and documents, the asset library, bringing in a zip of folders as modules and lessons |
| **Run it** | what learners said about the videos, grading, peer reviewers, coupons, notifications, the dashboard, students and certificates (read only) |
| **Check** | check one lesson or a whole course, test a course end to end, find blocks of a kind, what the AI engine can do today |
| **The queue** | `job_summary` (counts per status and kind, paused or not), `list_jobs` (filters, at most 100 a page, why each job waits) are read only. `retry_jobs` and `stop_jobs` only **offer** (see below) |

`get_academy_guide` is the first thing an assistant should read: how the pieces fit, the order to build a course in, and the rules. It is also sent as the server's instructions and as the resource `academy://guide`.

## Plan changes wait for a person

An outside AI never changes a course plan by itself. Every write below is checked as before, then kept as a **proposal** that a person approves in the plan's Changes tab, with what it was and what it becomes side by side, what it affects, and your reason if you gave one. The plan, its version and its title stay as they are until then. A service key can propose but can never approve or reject.

| Tool | What happens |
| --- | --- |
| `update_plan`, `edit_plan_outline`, `apply_plan_draft` | a proposal (`waiting_for_approval: true`, with `proposal_id`). Give `reason`. A new title is not applied this way. |
| `sync_plan` (pull) | a proposal. `push` changes the course, not the plan. |
| `import_plan_zip` with `apply` | a proposal |
| `merge_lessons`, `split_lesson` | the lessons in the course change now; the matching plan change is a proposal |
| `create_plan`, `adopt_course` | a new plan is written directly (nothing approved yet to protect); every later change goes through approval |
| `add_plan_resource` | adds a source document to the plan's library; the outline is not touched |

Send a whole change in one call and read the plan again after the person approves, because a second call is worked out from the plan as it still is.

## Job changes wait for a person

An outside AI can look at the engine's queue but never changes it. `retry_jobs` and `stop_jobs` store an **offer** (`POST /academy/job-queue` with `action: "propose"`): up to 50 job ids and a reason. Nothing moves. The offer appears at the top of AI engine > Queue and jobs, where a person reviews it, sees the same warnings as for their own click (a retried script makes a newer version) and approves or dismisses it. Video renders are never offered, because a render costs money: a person retries or stops those in the panel after confirming the cost. A service key, or a connector acting as a person, is refused if it tries to retry, stop, delay, release or delete a job directly. This is why there are no tools that act on jobs: a tool that retries a job would be an outside AI spending credit or reordering the queue on its own.

## What it will not do, on purpose

- API keys, the key vault, the AI accounts: no tool shows or changes a secret.
- Payments, refunds, referral payouts and student credit.
- Deleting a course (the site has no such action), publishing to production, or anything on the school (prod) site. It works on the studio only.
- Spending money or messaging people without being asked: `approve_video_script` (render credit) and `send_notification` (cannot be recalled) are described that way, and the guide tells the assistant to ask first.

## Safety built in

- A tool that removes something, or cannot be undone, has `destructive` set and refuses to run without `confirm: true`. The check happens before any request is sent.
- A tool that only reads never writes. (A few read-only tools ask the free AI for a suggestion; that is a POST that changes nothing in the course.)
- `merge_lessons` also refuses while learners have progress on a lesson that would be removed, until `accept_learner_progress_loss: true`.
- Editing or removing a video block by hand needs `allow_video_block: true`, because the video, its script and learners' watch history hang on it.
- A failure comes back as an answer (what went wrong, what the server said), never a crash. A very long answer is cut with a note so it cannot flood the conversation. Reads are retried on a busy server.
- Every change is audited by the site under the service key's name.

## Setup

1. In the studio admin, open **Service Keys** (superadmin) and create a key. Copy the `sk_...` value; it is shown once.
2. The dev site sits behind Cloudflare Access, so non-browser clients also need an Access service token (client id and secret) that the Access policy allows.
3. Build:
   ```
   cd mcp-server
   npm install
   npm run build
   ```
4. Add it to the client. Claude Code:
   ```
   claude mcp add spotclm-academy -e ACADEMY_SERVICE_API_KEY=sk_... -e CF_ACCESS_CLIENT_ID=... -e CF_ACCESS_CLIENT_SECRET=... -e ACADEMY_ADMIN_BASE_URL=https://spotclm-academy.pages.dev/api/admin -- node C:/path/to/mcp-server/dist/index.js
   ```
   Claude Desktop (`claude_desktop_config.json`):
   ```json
   {
     "mcpServers": {
       "spotclm-academy": {
         "command": "node",
         "args": ["C:/path/to/mcp-server/dist/index.js"],
         "env": {
           "ACADEMY_SERVICE_API_KEY": "sk_...",
           "CF_ACCESS_CLIENT_ID": "...",
           "CF_ACCESS_CLIENT_SECRET": "...",
           "ACADEMY_ADMIN_BASE_URL": "https://spotclm-academy.pages.dev/api/admin"
         }
       }
     }
   }
   ```
   Never commit these values. `ACADEMY_API_TIMEOUT_MS` (default 60000) changes the request time limit.

Revoke a key any time from Service Keys; it stops working at once.

## Tests

- `npm test` from the repository root runs `src/test/mcpTools.test.ts` with the rest. It checks that every tool is well formed, that every request goes to an endpoint and method that exist in `functions/api/admin`, that destructive tools refuse without `confirm`, and what the newer tools send. It needs `npm install` here first; without it the file is skipped.
- `npm run test:live` walks through a real course on the dev site (66 steps; see TESTING.md).

## Adding a tool

1. Write it in the right file under `src/tools/` with `tool({...})`: a plain-language description, a zod input, `readOnly` or `destructive`.
2. Add it to the list in `src/index.ts` if it is in a new file.
3. Run `npm test`. The test fails if the tool calls an address the site does not answer, or if a read-only tool writes.
4. Mention it in `src/guide.ts` if the assistant needs to know when to use it.

# SpotCLM Academy: plan to production (2026-12-09)

Tracker: umbrella checklist **ISS-067**; new work **ISS-068** (Publish to production), **ISS-069** (prod admin panel), **ISS-070** (student AI on prod), **ISS-071** (launch hygiene). Sheet `1AzQUoIIm2T3qQURruJ1Z6oq7gvnFjViZ_QRsbH0mOPY`.

## 1. The decision
Two Cloudflare accounts, two jobs.

| | **Dev account (the studio)** | **Prod account (the school)** |
|---|---|---|
| What it is | Where courses are made, checked and improved | Where students learn and pay |
| Course creation | Wizard, Discovery, Course Builder, Video Studio, plan | Not present |
| AI engine | Scripts, outlines, voice, key vault, Modal workers, AI Engine page | Not present |
| Students | None (testers only) | Everyone |
| Payments | Test keys | Live keys |
| Admin panel | Full | Only what running the school needs (part 2) |
| Course content | **Master copy** | Receives finished courses (part 3) |

Student-facing AI (tutor, practice questions, Ask Indoo) **does** live in prod, with its own key and caps (part 4).

## 2. Prod admin panel (ISS-069)
Kept in prod: Dashboard, Users and Academy Users, Courses (list, price, coupons, certificate switch, publish state, **Incoming courses** from part 3), Grading Desk, Submissions, Certificates, Referral Program, Coupons, Notifications, Partners, Learner feedback inbox, Reports and CSV, Audit Log, Service Keys, Settings, Live Chat, Email Reply.
Hidden in prod: AI Wizard, Discovery, lesson and video editing in the Course Builder, AI Engine, Video Studio, plan tools.
How (DECIDED 2026-12-09: the two admin panels are separate): see part 2b. One repository, **two builds**: a *studio* build for dev and a *school* build for prod. The prod build does not contain the authoring screens or the authoring endpoints at all, so there is nothing to hide or refuse.
Open policy: prod admins cannot edit lesson text or videos. A fix is made on dev and pushed again. (An emergency exception is a decision below.)

## 2b. Two admin panels from one repository (ISS-069)
**Today:** the admin panel is part of the same site (`/admin`) and the same code; dev and prod each run their own copy, separated only by account, database and Access policy. The screens are identical.

**Target:** two builds, deployed to two places.

| | **studio** (dev account) | **school** (prod account) |
|---|---|---|
| Address | `spotclm-academy.pages.dev/admin` behind its own Access app | its own admin address on the academy domain behind its own Access app and its own allowed emails |
| Screens | Wizard, Discovery, Course Builder, Video Studio, AI Engine, key vault, plan tools, Publish to production, plus basic user view for testers | Dashboard, users and students, orders and refunds, enrolments, grading, certificates, coupons, referrals, partners, notifications, incoming courses, learner feedback, course analytics, health, audit, settings, keys |
| Endpoints (`functions/`) | authoring and AI endpoints plus the shared ones | only the shared ones plus the school ones |
| Secrets | AI keys, Modal, key vault master key, prod `intake` key | student payment keys, student-AI key, Clerk |
| Database | all migrations | shared and school migrations only (no authoring tables) |

**How it is built**
- Frontend: two admin entry points and a build constant (`__TARGET__`), so the unused screens are removed from the bundle (dead-code removal), not just hidden.
- Backend: a list `deploy/targets.json` says which function files belong to studio, school or both; a build step stages a deploy folder with only the right files and `wrangler pages deploy` runs from there.
- Migrations: split into `migrations/shared`, `migrations/studio` and `migrations/school`; prod applies shared and school.
- A test fails the build if the school build contains a studio file or mentions an AI-engine, Modal or key-vault name, and if the studio build is missing something the school needs.
- Shared parts (UI components, types, pure rules) stay in one place so nothing is written twice.

**What it costs:** about 2 to 3 more days than a mode switch, and a short period where the split is done carefully once. It buys: a smaller prod, no authoring code or secrets in prod, and no chance of a hidden endpoint being reached by mistake.

### 2c. Step 1 status (2026-12-09): the split is in place
Done and tested (details and commands in `deploy/README.md`):
- Two builds: `npm run stage:studio` and `npm run stage:school`. Front end uses `__TARGET__`; the school bundle has no authoring screens (checked by scanning the built files, and the scan was shown to find 47 studio references in the studio bundle and none in the school one).
- `deploy/targets.json` classifies all 174 function files (81 studio only, 1 school only, 92 both). Imports are followed; one coupling was found and removed (student feedback validation moved to `functions/api/academy/_feedbackRules.ts`).
- The school has its own `courses.school.ts`: list, price, live state, certificate switch; no create, no text edit.
- `deploy/migrations.json`: 33 of 43 migrations for the school database; `0037` is mixed and applied in both until the school database is created.
- School admin menu and routes: Dashboard, Chat, Admin Users, Tracking, Engagement, Submissions, Email, Reports, Settings, Audit, Service Keys, Courses (school version), Grading, Certificates, Users, Partners, Referral Program, Coupons, Notifications.
- `npm run deploy:dev` now stages the studio first and deploys from there; the dev site was redeployed that way and works. `deploy:prod` and the school deploy stay disabled.

Not yet done from part 2 (next in the admin build order, part 9): roles and permissions (`academy.students`, `academy.finance`, `academy.publish`, `academy.support`), orders and refunds, student page and manual enrol, feedback inbox, course analytics, health page, Incoming courses. A separate Cloudflare Access application and admin address for the school, and the split of `0037`, are set up when the prod project is created (ISS-009).

## 3. Publish to production (ISS-068)
### 3.1 The flow
1. **Dev, button "Publish to production"** on a course. The same checker that prod will use runs first and shows findings. When the course is sendable, the package and its media are sent to prod. Dev shows the state afterwards: pending review, approved, applied, rejected.
2. **Prod, "Incoming courses":** the package waits there. An admin opens it and sees what it is, what changed against the version already live (new, changed and removed lessons, replaced videos), and a list of findings.
3. **Findings are mandatory or optional.**
   - Mandatory: approval is blocked until it is fixed on dev and pushed again (a new package version).
   - Optional: can be approved with a reason, which is recorded.
4. **Approve** in prod. Only then is the course created or updated there. It arrives hidden (draft) unless the approver ticks "make it live now".
5. Every push is logged on both sides, and the last applied version can be rolled back.

### 3.2 What the checker looks at (same code on dev before sending and on prod when it arrives)
**Mandatory**
- Package intact (checksum, known schema version) and every media file present with a matching hash.
- **Content against the code:** the package says which dev code it was made with (commit, migration number, block types, card and script versions, engine version). Prod compares with what it runs. If the course uses something prod's code cannot show yet (a new block type, a new card), it is blocked with "deploy dev commit X to prod first".
- Lesson text at least 120 characters, no starter or placeholder text; every lesson reviewed on dev (and not changed since).
- Quizzes: every question has text, two or more options and a correct answer that is one of them; quiz and assignment blocks point to things that exist in the package.
- Video blocks have a file and a duration; the media exists.
- Title, description, level, category; price set coherently (a paid course has its prices); certificate settings and prerequisites consistent.
- Ids do not collide with a different course.
**Optional**
- A lesson without a video, a module without a quiz, no thumbnail or banner, a video without captions in another language, plan differences, short lesson text, duplicate titles, price zero, large media.

### 3.3 Package format v2 (JSON plus media list)
`manifest` (schema, course id and version, built at, built from dev commit, `requires`), `course`, `modules`, `lessons`, `blocks` (in order, exact JSON), `quizzes` with questions and answers, `assignments`, `exercises`, `videos` (block JSON, script file, caption and audio tracks), optional `plan`, `media` (key, size, SHA-256, type), `checksum`. **Ids are kept** so a push can be repeated as an update and students' progress still points at the right lesson.

### 3.4 Moving it between the accounts
- Dev holds one **scoped prod key** with the single permission `intake` (it can upload a package and media and read its status; it cannot approve, publish or read students). Prod's Access policy lets that service token in.
- Media keys are kept (`/api/assets/<key>` links stay valid), files are checked by hash, files already in prod are skipped, and an upload that stops can resume.

### 3.5 Applying and safety
- Import in chunks inside an undo log; a failure puts back what it created.
- **Never delete what students have progress on:** a lesson removed on dev is hidden in prod, not deleted.
- A replaced video file gets a new video id, which resets watch progress for that lesson; the review screen says so before approval.
- Prod keeps the previous course state in `academy_publish_log`; rollback re-applies it.
- Student feedback flows back: dev can fetch it from prod (scoped `feedback:read` key) into the Studio inbox, linked by the same ids, so a lesson is improved and pushed again.

### 3.6 Build steps
1. Shared checker (`_courseCheck.ts`) from the logic already in the MCP `check_course`, the publish checklist and the plan comparison, with a parity test for the MCP copy.
2. Package v2 export on dev, with tests (round trip: export then import into an empty database gives an identical course).
3. Prod tables and endpoints: `academy_publish_packages`, `academy_publish_log`, intake, status, review, approve, reject, rollback; `intake` permission on service keys.
4. Media transfer with hash checks and resume.
5. Prod "Incoming courses" screen (diff, findings, approve, reject, roll back, the "live now" choice).
6. Dev "Publish to production" button, pre-check and status.
7. Feedback pull to dev.
8. End-to-end test between two real accounts with a small course, then the intro course.

## 4. Student AI on prod (ISS-070)
Keeps: the lesson tutor and **Quiz me** (`/api/academy/ai/ask`, Gemini 2.5 Flash), the **Ask Indoo** hint in the player, the website chat helper.
Needs: its own Gemini key on a billed project (not the free authoring pool), a daily spending cap and a per-student cap that does not write KV on every request (ISS-010), a switch to turn the AI off, usage visible in the prod admin, prompts that stay on the lesson and never give graded answers, and ISS-035 (the tutor knows the learner's progress). **Not in prod:** scripts, outlines, wizard, key vault, voice.

## 5. Everything else on the checklist (ISS-067)
Environments and migrations (ISS-009), rate limiter (ISS-010), D1 limits and the paid plan (ISS-011), rotate secrets (ISS-014: more keys were exposed on 2026-12-06 when the `.env` files were pasted), payments go-live (ISS-015), prod Access token and keys (ISS-013), protect videos (ISS-025 to ISS-029), security audit (ISS-018), end-to-end test (ISS-012), hide instructor subsystem (ISS-017), video hosting (ISS-016), referral v2 (ISS-003), Clerk status, first course review (ISS-020), launch hygiene (ISS-071).

## 6. Order and rough size (estimates, not promises)
| Step | What | Rough size | Depends on |
|---|---|---|---|
| 1 | Prod admin split: `ADMIN_MODE`, server refusals, tests (part 2) | 2 to 3 days | nothing, **start here** |
| 2 | Shared checker and package v2 export on dev (3.6 steps 1 and 2) | 3 to 4 days | nothing, can run alongside step 1 |
| 3 | Prod intake, review, approve, roll back, media transfer (3.6 steps 3 to 5) | 5 to 6 days | step 2, and prod environment (ISS-009) for the live test |
| 4 | Dev button, status and feedback pull (3.6 steps 6 and 7) | 2 days | step 3 |
| 5 | Student AI on prod (part 4) | 2 days | ISS-010 |
| 6 | Foundation items: ISS-009, 010, 011, 014, 015, 013, 025 to 029, 018, 012 | mostly Satyam's accounts and keys | in parallel |
| 7 | End-to-end test with two real accounts, then launch hygiene | 2 to 3 days | steps 1 to 6 |

## 7. Risks
Two sources of truth if prod text is edited by hand; id collisions; large media over account limits (95 MB upload cap per file); D1 free-plan limits during an import; progress reset on a replaced video; prod code older than dev code (the checker blocks it); the scoped key between accounts must be stored and rotated carefully; the dev account holds the only master copy of content, so it needs backups.

## 8. Decisions (2026-12-09)
1. **Approved course arrives hidden (Option 1).** A new course is created as a draft; the approver can tick "make it live now" or publish later. An update to a course that is already live is applied to it on approval. Students are notified only when a course is published, not when it is approved. DECIDED.
2. **Every fix goes through dev.** Prod content is never edited by hand. DECIDED.
3. Who approves in prod: the `academy.publish` permission, superadmin by default. DECIDED.
3b. **The two admin panels are separate builds** (part 2b). DECIDED.
4. Prod sign-in with Clerk, dev unchanged for now: see part 10. PROPOSED.

## 9. The prod admin panel in more detail (ISS-069)
Three groups of work, with what exists today (judged from the menu and the endpoint names; not every page has been opened):

**A. Run the school**
- Exists: Academy Users, Admin Users, Courses (list and settings), Grading Desk, Submissions, Certificates, Referral Program, Coupons, Notifications, Partners, Live Chat, Email Reply.
- Missing: **Orders and refunds** (list, failed payments, refund through Stripe or Razorpay: there is no admin order or refund endpoint today, only referral clawback), **manual enrol and revoke access**, a **student page** (progress, certificates, orders, support notes), support notes on a student.

**B. The quality loop**
- Missing: **Incoming courses** (part 3), the **learner feedback inbox** in prod (it exists only in the dev Video Studio), **course analytics** (completion, the lessons students leave, quiz questions most often wrong, where in a video they stop watching).

**C. Safety and operations**
- Exists: Audit Log, Service Keys, Settings, Reports and CSV.
- Missing: a **health page** (errors, student-AI usage and spending against its cap, a switch to turn the student AI off), **data export and delete** for a student (privacy requests), backup status.

**Roles.** Today there is one `academy` permission. For prod it should be split: `academy.students` (users, enrolments, support), `academy.finance` (orders, refunds, coupons), `academy.publish` (approve incoming courses), `academy.support` (read and notes), and superadmin for keys, settings and roles. Course authoring permissions exist only in dev.

**Build order inside the admin work:** (1) `ADMIN_MODE` split and the endpoint refusals; (2) roles and permissions; (3) orders and refunds; (4) student page and manual enrol; (5) feedback inbox and course analytics; (6) health page; (7) Incoming courses (with part 3).

## 10. Prod sign-in with Clerk (ISS-072, proposed)
- **Prod:** students sign in through Clerk (Google and other social logins, email and password). Our `academy_users` table stays and gets a `clerk_user_id`; a Clerk webhook creates and updates the row, so every link (enrolments, progress, certificates, orders, referrals) is unchanged and we always hold each student's name and email ourselves.
- **Dev:** unchanged for now. One codebase with `AUTH_MODE=legacy|clerk`. Dev should also be able to run in `clerk` mode against Clerk's separate free **development instance**, so the prod sign-in code is tested before prod. Both modes are tested in CI.
- **Admin sign-in:** stays on Cloudflare Access in both.
- **Cost (Clerk's own changelog of 2026-02-05):** free up to 50,000 monthly retained users per app (a user counts when they come back at least a day after signing up). Beyond that, the Pro plan is about $25 a month plus about $0.02 for each extra user. Social logins are free. **Company single sign-on (SAML/OIDC) and probably MFA are paid** (Pro includes one company connection; more cost extra), so "SSO and all" is free only for social login.
- **Leaving Clerk:** a workspace admin can export all users as a CSV from the dashboard, including password digests, so students could move into our own database without resetting passwords. The command-line and API exports do not include passwords. We should take a CSV export regularly and avoid features that tie us in.
- **Moving in:** if prod already has legacy students (passwords are hashed with PBKDF2), Clerk can import accounts with their hashes; the exact format needs checking, otherwise those students reset their password once.
- **Risks:** a Clerk outage stops logins; sign-in data sits with Clerk (privacy policy and the data-export request must say so); the token check must fit Workers' CPU limit (do the benchmark from LAUNCH_PLAN before committing; the paid Workers plan removes the worry).

## 11. D1 read budget and the paid plan (ISS-011, added 2026-12-17)

**What happened.** On 2026-12-17 the dev database hit Cloudflare's free-tier limit on D1 row reads (5 million a day for the whole account). Sign-in and every page that reads the database failed with "An error occurred" until the limit reset at midnight UTC (5:30am IST), and the video engine stalled. Heavy use the night before: 168 lesson scripts, reviews, a render, the engine polling the queue, and admin pages that read many rows each time they open.

**What we know.** The limit counts rows read across all D1 databases in one Cloudflare account, so a second database in the same account does not help. A separate Cloudflare account has its own quota, but the account that holds the live site must not be used for dev load: its D1 quota is shared with the live marketing site and `academy.spotclm.com`. Moving to Postgres through Hyperdrive was considered and rejected for now (a rewrite of most of the 238 function files for a $5 problem).

**Plan for production**
1. **Workers Paid ($5 a month) on every account that serves real students or the engine**, before launch (the dev account too, while it runs the engine). The owner of each account pays; nobody else can. Prod must never depend on a free quota.
2. **Cut the reads before launch**, on every build:
   - measure first: after the daily reset, count rows read per endpoint and per engine call for one normal day (D1 reports rows read per query; log the largest);
   - engine polling: claim, quota and "due" checks should read a handful of rows, use indexes, and back off when idle;
   - the AI Engine page and the Failures and Modal workspace tabs: replace "read 1,500 jobs and group in code" with SQL that counts, with limits and short caching;
   - any query that scans a whole table: add the missing index or a bounded range;
   - batches: spread the 78-script batches over the free-quota days as already planned.
3. **Alarm before the wall:** show D1 rows read today (from the Cloudflare API) on the AI Engine page, warn at 70% and pause the engine's non-urgent jobs at 90%, so sign-in always keeps its share.
4. **Acceptance:** one week on dev with the real engine running and daily reads under 30% of the free tier; a read budget per endpoint in the tests where practical.
5. **Fallback if paying is refused:** a separate free Cloudflare account for dev only (new Pages project, D1 copy, secrets, Access, R2, worker settings), never the prod account. It only restarts the clock, so step 2 is still required.

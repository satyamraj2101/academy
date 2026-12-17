# Glossary

Words the code, the database and the team use, with where each lives. Definitions come from the code and the repository's own docs; table names link to the [ERD](database/erd.md).

## Sites and builds

| Term | Meaning |
|---|---|
| **Studio** | The build where courses are made, checked and improved: authoring screens, AI engine, job queue. Deployed to the dev account. The studio database is `spotclm-admin`. |
| **School** | The build where students learn and pay. It carries no authoring or AI-engine code. Its deploy is disabled for now. |
| **Build target** | `studio` or `school`; set with `APP_TARGET` and exposed to the front end as `__TARGET__`. |
| **Studio only / mixed migration** | Listed in `deploy/migrations.json`: a migration the school database does not get. "Mixed" (0037) creates both a shared and studio-only tables. |
| **Variant file** | `name.school.ts` (or `.studio.ts`), the build's own version of `name.ts`, copied over it when that build is staged. |
| **`check:split`** | `npm run check:split`, which fails if a function file has no studio/school rule, school code imports a studio file, or school code names a studio-only table. |
| **Staging** | `npm run stage:studio` / `stage:school`: builds one target into `.deploy/<target>`. |
| **Pages Functions** | Cloudflare's serverless back end; one TypeScript file under `functions/api/` per route. |
| **Cloudflare Access** | The sign-in gate in front of `/admin` and `/api/admin`; the function re-checks its JWT and maps the email to `admin_users`. |

## People and accounts

| Term | Meaning |
|---|---|
| **Learner / student** | A row in `academy_users` with role `student`. |
| **Instructor** | A learner account whose `instructor_status` was approved; sees `/instructor` pages. Not the same as an `admin_users` row. |
| **Partner** | A learner who applied to the referral programme (`partner_status`). |
| **Admin / staff** | A row in `admin_users` with a role and permissions; `superadmin` passes every permission check. |
| **Service key** | `Bearer sk_...` key, stored hashed in `service_api_keys`, used by workers and the MCP connector to call the admin API. |
| **MCP server / connector** | `mcp-server/` (local) and `mcp-remote/` (hosted) let Claude build and manage courses by calling the admin API. |

## Courses

| Term | Meaning |
|---|---|
| **Course > module > lesson** | The tree in `academy_courses`, `academy_modules`, `academy_lessons`. |
| **Lesson section / block** | One ordered content block of a lesson in `academy_lesson_sections` (`markdown`, `quiz`, `assignment`, `interactive_video`, `exercise`, ...). The admin save path replaces a lesson's sections with fresh row ids every time. |
| **Draft vs published** | `draft_json` / `published_at` on courses, modules and lessons hold unpublished edits; `status` and `is_published` on a course say whether it is live (both exist; see ERD quirk 1). |
| **Preview lesson** | A lesson with `is_preview` set, openable without an account, rate limited per visitor (`academy_preview_hits`). |
| **Drip** | `drip_days` / `unlock_date`: a module or lesson that unlocks some days after enrolment, or on a date. |
| **Prerequisite** | A course that must be completed (100%) first (`academy_course_prerequisites`; `enforcement` is `hard` by default). |
| **Learning path** | A named sequence of courses. |
| **Knowledge check** | A quick in-lesson question (`academy_lesson_knowledge_checks`), unlike a quiz. |
| **Certification exam** | A quiz with `is_certification_exam`; passing it issues a certificate. |
| **Credential id** | The public id of an issued certificate, used to verify or download it (`academy_user_certificates`). |
| **Credits / wallet** | `academy_users.credit_balance`: referral commissions earned (level 1 and 2 rates in `academy_referral_settings`) that can be applied to a purchase or redeemed. |

## Planning and authoring

| Term | Meaning |
|---|---|
| **Discovery** | The plan a creator builds before a course exists: brief, requirements, outline, notes, glossary and resources (`academy_discovery`). `course_id` is set when the course is created from it. |
| **Brief** | The creator's answers to the AI's questions before a script is written (`academy_course_briefs`). `lesson_id = ''` means a course-wide question. |
| **Plan change** | A proposed change to a plan that waits for an admin's yes (`academy_plan_changes`); decisions and edits go in `academy_plan_log`. |
| **Out of date mark / stale** | A mark that work built on something that changed needs redoing (`academy_stale`). |
| **Course rules / memory** | House rules a course follows and the reasons scripts were rejected, kept so the AI does not repeat mistakes (`academy_course_rules`, `academy_rejections`). |
| **Gate / override** | A check a person can go past (blocking review flag, unreviewed script, over budget, checklist open); the reason is recorded in `academy_overrides`. |
| **Lesson review (sign-off)** | Who checked a lesson and when; stale after the next save (`academy_lesson_reviews`). |
| **Lesson version** | A snapshot of a lesson's blocks from before a save (20 kept; approved ones always kept). |
| **Source (lesson source)** | Where a lesson's material came from, with permission and vendor screen version (`academy_lesson_sources`, `academy_vendor_versions`). |
| **Plan template** | A saved plan skeleton a new discovery starts from; built-in ones live in code. |

## The AI engine and video

| Term | Meaning |
|---|---|
| **Job** | A row in `academy_ai_jobs`: `queued` → `running` → `done` / `failed`, claimed by a worker under a 5-minute lease, at most 3 attempts. |
| **Runner / worker** | The program that claims jobs: the Node runner in `oracle-runner/src`, or the Modal app `academy-video`. |
| **Modal workspace / account** | A Modal account that can run the worker; the "Run on" dropdown pins a job to one. Its name is the first part of its wake address. |
| **Wake address / token (kick)** | `MODAL_JOBS_URL` / `MODAL_JOBS_TOKEN`: the site calls `POST /kick` on it after queueing a job. |
| **Provider / slot** | An AI provider (Gemini, Anthropic, OpenAI-compatible, Workers AI) and the numbered account for it: slot 1 is the plain variable, slot 2 is `_2` (`academy_ai_accounts`, `academy_ai_keys`). |
| **Key vault** | The AES-256-GCM encrypted store of provider keys and Modal tokens, under `KEYVAULT_MASTER_KEY`. |
| **Quota / cool-down** | Free-tier use counted per provider and model, and the time a rate-limited provider rests (`academy_ai_quota`). |
| **Role (AI route)** | A kind of step (`AI_DRAFT`, `AI_REVIEW`, ...) routed to a provider and model. |
| **Script** | The scene-by-scene text of a lesson video, stored in `academy_video_drafts` with a status: writing → review → approved → rendering → published (also failed, rejected, superseded). |
| **Scene** | One part of a script. Kinds named in the code include hook, define, steps, anatomy, timeline, story, quiz and recap; "teaching" scenes are define, steps, anatomy, timeline and story. |
| **One-pass review** | The review that collects every issue once, plans one combined fix and re-checks (see [AI engine](ai-engine.md#the-one-pass-script-review)). |
| **Open item (review)** | An issue left after review, shown to the creator in "Look at these first" (`review.open`). |
| **Render** | Turning an approved script into an MP4: scenes render in parallel, cached by content hash, voice made on GPU apps. |
| **Locale (video language)** | Another voice and caption track for a lesson video (`academy_video_locales`); the picture and on-screen cards stay as they are. |
| **Soomy, Indoo, Lily** | The video characters: Soomy the instructor robot, Indoo the helper that gives hints and chirps, Lily the CLM analyst the course follows. |
| **Station / ship ride** | A prop set and name plate behind a scene (frontdesk, hub, draft, review, ...); a short transition plays when two scenes use different stations. |
| **Chapters / hint / highlight** | Chapter list with each quiz's pause and reveal times; a nudge a student can ask for; a bullet lit for a few seconds. |
| **Video button** | A timed button in a video; suggested ones wait for approval in `academy_video_button_suggestions`. |
| **Engine switch / event** | A pause switch (everything or one course) and the feed of what the engine did (`academy_engine_switches`, `academy_engine_events`). |

## Publishing

| Term | Meaning |
|---|---|
| **Publish package** | A locked snapshot of a course (`academy_publish_packages`) built in the studio (`direction = out`) and received by the school (`direction = in`), reviewed there and made live. Statuses include built, sent, pending, approved, live, rejected, superseded, rolled_back. |
| **Asset pack** | The cover, thumbnails, SEO text, tagline and similar pieces made for a course (`academy_course_assets`); marked out of date when the title or plan changes. |
| **Go live** | The moment an approved package becomes the school's course (`go_live_at`, `live_at`). |

## Codes you will see

| Code | Meaning |
|---|---|
| **ISS-n** | An issue number in the team's tracker (a spreadsheet), e.g. ISS-009 is the production promotion plan. |
| **ST1.., Q1.., X1.., R9, P1.., F1.., M1.., T1.., D1.., B4, E12, A1..** | Item codes of the studio work plan, quoted in migration comments (for example "P1-P11" publish and sync, "Q10" override reasons, "D1 to D14" the discovery template). The plan itself is in the repo's planning documents; the codes carry no meaning on their own. |

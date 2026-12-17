# Studio database: entity-relationship diagrams

This is the schema of the **studio** D1 database (`spotclm-admin`) as the SQL files in [`migrations/`](../../migrations) (0001 to 0060) build it. It covers 97 tables.

How this was made: the migrations were replayed in order (`CREATE TABLE`, `ALTER TABLE ... ADD COLUMN`, and the one table rebuild in 0021), and the code under `functions/` was searched to see which tables and columns are really read and written. The migration list in the database's own history table is **not** used as evidence: `spotclm-admin` has migrations 0024 to 0053 applied without being recorded.

> **Studio and school.** The school (production) database gets every migration except the "studio only" ones listed in [`deploy/migrations.json`](../../deploy/migrations.json). The *Database* column of the [table index](#table-index) says where each table lives. The publish tables (0046) exist in both databases and hold different rows in each.

## How to read the diagrams

- A **solid** line is a foreign key declared in SQL. A **dotted** line is a relationship that only exists by convention: the column holds the other table's id, but SQLite does not enforce it.
- The crow's foot is drawn parent-to-child. `||--o{` means one parent, many children; `||--o|` means at most one child (the child's primary key is the foreign key).
- Diagrams show primary keys, foreign keys and a few key columns only. The full column list is in the migration named in the [table index](#table-index).
- Types are SQLite affinities. Booleans are `INTEGER` 0/1. Many `TEXT` columns hold JSON (`*_json`, `payload`, `doc`, `package`, `content`, ...).
- A table drawn with only a name and a few columns in a diagram belongs to another domain; it is shown so the relationship has an end.

## Overview

The main tables only, and how the domains connect: the course tree at the centre, learners and money on one side, the planning, AI and video studio on the other.

```mermaid
erDiagram
    academy_users ||--o{ academy_courses : "instructor_id"
    academy_courses ||--o{ academy_modules : "course_id"
    academy_modules ||--o{ academy_lessons : "module_id"
    academy_lessons ||--o{ academy_lesson_sections : "lesson_id"
    academy_users ||--o{ academy_enrollments : "user_id"
    academy_courses ||--o{ academy_enrollments : "course_id"
    academy_lessons ||--o{ academy_lesson_progress : "lesson_id"
    academy_users ||--o{ academy_lesson_progress : "user_id"
    academy_courses ||--o{ academy_quizzes : "course_id"
    academy_quizzes ||--o{ academy_quiz_attempts : "quiz_id"
    academy_users ||--o{ academy_quiz_attempts : "user_id"
    academy_quiz_attempts ||--o{ academy_user_certificates : "quiz_attempt_id"
    academy_users ||--o{ academy_user_certificates : "user_id"
    academy_users ||--o{ academy_orders : "user_id"
    academy_courses ||--o{ academy_orders : "course_id"
    academy_users ||--o{ academy_referral_credits : "beneficiary_id"
    academy_courses |o..o| academy_discovery : "discovery.course_id"
    academy_courses ||..o{ academy_video_drafts : "course_id"
    academy_lessons ||..o{ academy_video_drafts : "lesson_id"
    academy_ai_jobs ||..o{ academy_video_drafts : "job_id"
    academy_courses ||..o{ academy_publish_packages : "course_id"
    academy_courses ||--o{ academy_discussions : "course_id"
    academy_courses ||--o{ academy_course_reviews : "course_id"
    academy_users ||--o{ academy_notifications : "user_id"
    academy_users {
        TEXT id PK
    }
    academy_courses {
        TEXT id PK
    }
    academy_modules {
        TEXT id PK
    }
    academy_lessons {
        TEXT id PK
    }
    academy_lesson_sections {
        TEXT id PK
    }
    academy_enrollments {
        TEXT id PK
    }
    academy_lesson_progress {
        TEXT id PK
    }
    academy_quizzes {
        TEXT id PK
    }
    academy_quiz_attempts {
        TEXT id PK
    }
    academy_user_certificates {
        TEXT id PK
    }
    academy_orders {
        TEXT id PK
    }
    academy_referral_credits {
        TEXT id PK
    }
    academy_discovery {
        TEXT id PK
    }
    academy_ai_jobs {
        TEXT id PK
    }
    academy_video_drafts {
        TEXT id PK
    }
    academy_publish_packages {
        TEXT id PK
    }
    academy_discussions {
        TEXT id PK
    }
    academy_course_reviews {
        TEXT id PK
    }
    academy_notifications {
        TEXT id PK
    }
```


| Domain | Anchor tables | Connects to the rest through |
|---|---|---|
| Users and sign-in | `academy_users` | `user_id` on enrolments, progress, orders, attempts, notifications |
| Courses | `academy_courses` > `academy_modules` > `academy_lessons` > `academy_lesson_sections` | `course_id` / `lesson_id` everywhere |
| Quizzes | `academy_quizzes`, `academy_quiz_attempts` | course, user; a passed certification exam issues a certificate |
| Enrolment, progress, certificates | `academy_enrollments`, `academy_lesson_progress`, `academy_user_certificates` | user + course/lesson |
| Payments and referrals | `academy_orders`, `academy_referral_credits` | user + course; credits land in `academy_users.credit_balance` |
| Planning and AI jobs | `academy_discovery`, `academy_ai_jobs` | `academy_discovery.course_id` once a course is created from the plan |
| Video studio and publish | `academy_video_drafts`, `academy_publish_packages` | course + lesson by id text; `job_id` to the AI job |
| AI engine console | `academy_ai_keys`, `academy_ai_accounts` | none by key; read by the runner and the admin API |
| Community | `academy_discussions`, `academy_course_reviews`, `academy_notifications` | user + course/lesson |

## Domains

### 1. Marketing site and studio admin

The public spotclm.com site (traffic, enquiries, chat, mailing list) and the staff who run the studio. `admin_users` is a separate identity store from `academy_users`.

Legend: solid line = foreign key declared in SQL; dotted line = relationship by convention only (nothing enforces it).

```mermaid
erDiagram
    user_sessions ||--o{ activity_events : "session_id"
    user_sessions ||..o{ enquiry_submissions : "session_id"
    user_sessions ||..o{ assessment_submissions : "session_id"
    user_sessions ||..o{ chat_sessions : "session_id"
    chat_sessions ||--o{ chat_messages : "session_id"
    enquiry_submissions ||..o{ email_audit : "enquiry_id"
    admin_users {
        TEXT id PK
        TEXT email
        TEXT role
        TEXT permissions
        INTEGER is_active
    }
    user_sessions {
        TEXT id PK
        TEXT email
        TEXT country
        TEXT device_type
        TEXT utm_source
        INTEGER page_views
        INTEGER is_converted
    }
    activity_events {
        TEXT id PK
        TEXT session_id FK
        TEXT event_type
        TEXT page
        TEXT element
        INTEGER duration_ms
    }
    enquiry_submissions {
        TEXT id PK
        TEXT session_id FK
        TEXT email
        TEXT service
        TEXT status
        TEXT assigned_to
        TEXT replied_at
    }
    assessment_submissions {
        TEXT id PK
        TEXT session_id FK
        TEXT email
        TEXT recommended_platform
        INTEGER readiness_score
        TEXT result_json
    }
    chat_sessions {
        TEXT id PK
        TEXT session_id FK
        TEXT user_email
        TEXT status
        TEXT assigned_admin
    }
    chat_messages {
        TEXT id PK
        TEXT session_id FK
        TEXT sender_type
        TEXT content
        INTEGER is_read
    }
    email_audit {
        TEXT id PK
        TEXT enquiry_id FK
        TEXT to_address
        TEXT status
        TEXT resend_message_id
    }
    admin_audit_log {
        TEXT id PK
        TEXT admin_email
        TEXT action
        TEXT target_type
        TEXT target_id
    }
    system_settings {
        TEXT key PK
        TEXT value
    }
    email_templates {
        TEXT id PK
        TEXT name
        TEXT subject
        TEXT body
    }
    subscribers {
        TEXT email PK
        TEXT source
    }
    service_api_keys {
        TEXT id PK
        TEXT key_hash
        TEXT label
        TEXT permissions
        TEXT revoked_at
    }
```

| Table | Purpose | Primary key | Foreign keys | Key columns |
|---|---|---|---|---|
| `admin_users` | Studio staff accounts (sign-in itself is by Cloudflare Access; this row holds role and permissions). | `id` | — | `email`, `role`, `permissions`, `is_active` |
| `user_sessions` | One row per anonymous website visitor session (geo, device, UTM). | `id` | — | `email`, `country`, `device_type`, `utm_source`, `page_views`, `is_converted` |
| `activity_events` | Click and page events inside a visitor session. | `id` | `session_id` → `user_sessions.id` | `event_type`, `page`, `element`, `duration_ms` |
| `enquiry_submissions` | Contact-form enquiries and the staff reply. | `id` | `session_id` → `user_sessions` *(by convention)* | `email`, `service`, `status`, `assigned_to`, `replied_at` |
| `assessment_submissions` | Answers and result of the public "readiness" assessment. | `id` | `session_id` → `user_sessions` *(by convention)* | `email`, `recommended_platform`, `readiness_score`, `result_json` |
| `chat_sessions` | Live-chat conversations with website visitors. | `id` | `session_id` → `user_sessions` *(by convention)* | `user_email`, `status`, `assigned_admin` |
| `chat_messages` | Messages of a chat conversation. | `id` | `session_id` → `chat_sessions.id` | `sender_type`, `content`, `is_read` |
| `email_audit` | Log of emails sent from the admin (via Resend). | `id` | `enquiry_id` → `enquiry_submissions` *(by convention)* | `enquiry_id`, `to_address`, `status`, `resend_message_id` |
| `admin_audit_log` | Audit trail of staff actions in the admin. | `id` | — | `admin_email`, `action`, `target_type`, `target_id` |
| `system_settings` | Key/value settings for the admin site. | `key` | — | `key`, `value` |
| `email_templates` | Reusable reply templates for enquiries. | `id` | — | `name`, `subject`, `body` |
| `subscribers` | Mailing-list sign-ups. | `email` | — | `email`, `source` |
| `service_api_keys` | Hashed service keys the Modal workers and connectors use to call the admin API. | `id` | — | `key_hash`, `label`, `permissions`, `revoked_at` |

### 2. Learner accounts and sign-in

Students, instructors and partners. Passwords are hashed in this table; refresh tokens and the audit log hang off it.

Legend: solid line = foreign key declared in SQL; dotted line = relationship by convention only (nothing enforces it).

```mermaid
erDiagram
    academy_users ||..o{ academy_users : "referred_by"
    academy_users ||--o{ academy_audit_log : "actor_id"
    academy_users ||--o| academy_user_preferences : "user_id"
    academy_users ||--o{ academy_refresh_tokens : "user_id"
    academy_users {
        TEXT id PK
        TEXT referred_by FK
        TEXT email
        TEXT role
        TEXT referral_code
        INTEGER credit_balance
        INTEGER points
        TEXT instructor_status
        INTEGER totp_enabled
    }
    academy_refresh_tokens {
        TEXT id PK
        TEXT user_id FK
        TEXT token_hash
        TEXT expires_at
        INTEGER revoked
    }
    academy_user_preferences {
        TEXT user_id PK,FK
        TEXT language
        TEXT theme
        TEXT timezone
    }
    academy_audit_log {
        TEXT id PK
        TEXT actor_id FK
        TEXT action
        TEXT target_type
        TEXT target_id
    }
    academy_admin_seen {
        TEXT admin_email PK
        TEXT seen_at
    }
```

| Table | Purpose | Primary key | Foreign keys | Key columns |
|---|---|---|---|---|
| `academy_users` | Every learner/instructor/partner account, with referral and credit balance, TOTP and lock-out fields. | `id` | `referred_by` → `academy_users` *(by convention by referral_code, not id)* | `email`, `role`, `referral_code`, `referred_by`, `credit_balance`, `points`, `instructor_status`, `totp_enabled` |
| `academy_refresh_tokens` | Hashed refresh tokens for login sessions. | `id` | `user_id` → `academy_users.id` | `user_id`, `token_hash`, `expires_at`, `revoked` |
| `academy_user_preferences` | Language, theme and timezone per user. | `user_id` | `user_id` → `academy_users.id` | `user_id`, `language`, `theme`, `timezone` |
| `academy_audit_log` | Audit trail of learner-side actions. | `id` | `actor_id` → `academy_users.id` | `actor_id`, `action`, `target_type`, `target_id` |
| `academy_admin_seen` | When each studio admin last looked at the engine feed (for the unread badge). | `admin_email` | — | `admin_email`, `seen_at` |

### 3. Courses, modules, lessons and sections

The course tree. A lesson's real content is its ordered rows in `academy_lesson_sections`; `content_body` and `video_url` are the older single-block fields.

Legend: solid line = foreign key declared in SQL; dotted line = relationship by convention only (nothing enforces it).

```mermaid
erDiagram
    academy_users ||--o{ academy_courses : "instructor_id"
    academy_courses ||--o{ academy_modules : "course_id"
    academy_modules ||--o{ academy_lessons : "module_id"
    admin_users ||--o{ academy_assets : "instructor_id"
    academy_lessons ||--o{ academy_lesson_sections : "lesson_id"
    admin_users ||--o{ academy_quiz_templates : "instructor_id"
    admin_users ||--o{ academy_assignment_templates : "instructor_id"
    academy_learning_paths ||--o{ academy_learning_path_courses : "path_id"
    academy_courses ||--o{ academy_learning_path_courses : "course_id"
    academy_courses ||--o{ academy_course_prerequisites : "course_id"
    academy_courses ||--o{ academy_course_prerequisites : "prerequisite_course_id"
    academy_courses {
        TEXT id PK
        TEXT instructor_id FK
        TEXT title
        TEXT status
        INTEGER is_published
        INTEGER price_usd
        INTEGER price_inr
        TEXT draft_json
        TEXT page_json
    }
    academy_modules {
        TEXT id PK
        TEXT course_id FK
        INTEGER sort_order
        INTEGER drip_days
        TEXT unlock_date
    }
    academy_lessons {
        TEXT id PK
        TEXT module_id FK
        TEXT content_type
        INTEGER sort_order
        INTEGER is_preview
        INTEGER is_published
        TEXT draft_json
    }
    academy_lesson_sections {
        TEXT id PK
        TEXT lesson_id FK
        TEXT section_type
        INTEGER sort_order
        TEXT content
        INTEGER is_mandatory
    }
    academy_assets {
        TEXT id PK
        TEXT instructor_id FK
        TEXT file_name
        TEXT file_type
        TEXT url
    }
    academy_course_prerequisites {
        TEXT id PK
        TEXT course_id FK
        TEXT prerequisite_course_id FK
        TEXT enforcement
    }
    academy_learning_paths {
        TEXT id PK
        TEXT title
    }
    academy_learning_path_courses {
        TEXT id PK
        TEXT path_id FK
        TEXT course_id FK
        INTEGER sequence_order
    }
    academy_quiz_templates {
        TEXT id PK
        TEXT instructor_id FK
        TEXT title
        TEXT questions_json
    }
    academy_assignment_templates {
        TEXT id PK
        TEXT instructor_id FK
        TEXT title
        TEXT prompt_text
        INTEGER max_score
    }
    academy_users {
        TEXT id PK
        TEXT referred_by FK
        TEXT email
        TEXT role
        TEXT referral_code
        INTEGER credit_balance
        INTEGER points
        TEXT instructor_status
        INTEGER totp_enabled
    }
    admin_users {
        TEXT id PK
        TEXT email
        TEXT role
        TEXT permissions
        INTEGER is_active
    }
```

| Table | Purpose | Primary key | Foreign keys | Key columns |
|---|---|---|---|---|
| `academy_courses` | A course: price, level, status, certification and page JSON. | `id` | `instructor_id` → `academy_users.id` | `title`, `status`, `is_published`, `price_usd`, `price_inr`, `instructor_id`, `draft_json`, `page_json` |
| `academy_modules` | A module (chapter) of a course. | `id` | `course_id` → `academy_courses.id` | `course_id`, `sort_order`, `drip_days`, `unlock_date` |
| `academy_lessons` | A lesson of a module. | `id` | `module_id` → `academy_modules.id` | `module_id`, `content_type`, `sort_order`, `is_preview`, `is_published`, `draft_json` |
| `academy_lesson_sections` | Ordered content blocks of a lesson (text, interactive_video, exercise ...). | `id` | `lesson_id` → `academy_lessons.id` | `lesson_id`, `section_type`, `sort_order`, `content` (JSON), `is_mandatory` |
| `academy_assets` | Instructor file library (uploaded files, stored in R2). | `id` | `instructor_id` → `admin_users.id` | `instructor_id`, `file_name`, `file_type`, `url` |
| `academy_course_prerequisites` | "Take course A before B" rules. | `id` | `course_id` → `academy_courses.id`<br>`prerequisite_course_id` → `academy_courses.id` | `course_id`, `prerequisite_course_id`, `enforcement`<br>*unique (course_id, prerequisite_course_id)* |
| `academy_learning_paths` | A named sequence of courses. | `id` | — | `title` |
| `academy_learning_path_courses` | Courses of a learning path, in order. | `id` | `path_id` → `academy_learning_paths.id`<br>`course_id` → `academy_courses.id` | `path_id`, `course_id`, `sequence_order`<br>*unique (path_id, course_id)* |
| `academy_quiz_templates` | Instructor-owned reusable quizzes (questions stored as JSON). | `id` | `instructor_id` → `admin_users.id` | `instructor_id`, `title`, `questions_json` |
| `academy_assignment_templates` | Instructor-owned reusable assignment prompts. | `id` | `instructor_id` → `admin_users.id` | `instructor_id`, `title`, `prompt_text`, `max_score` |

### 4. Lesson review, versions and authoring guard-rails

Studio-only records that let a team review a lesson, notice stale work, remember the course's rules and see who is editing. Keyed by `course_id`/`lesson_id` text with no foreign keys.

Legend: solid line = foreign key declared in SQL; dotted line = relationship by convention only (nothing enforces it).

```mermaid
erDiagram
    academy_lessons ||..o| academy_lesson_reviews : "lesson_id"
    academy_lessons ||..o{ academy_lesson_versions : "lesson_id"
    academy_courses ||..o{ academy_stale : "course_id"
    academy_lessons ||..o{ academy_stale : "lesson_id"
    academy_plan_changes ||..o{ academy_stale : "change_id"
    academy_courses ||..o{ academy_course_rules : "course_id"
    academy_courses ||..o{ academy_rejections : "course_id"
    academy_lessons ||..o{ academy_rejections : "lesson_id"
    academy_video_drafts ||..o{ academy_rejections : "draft_id"
    academy_courses ||..o{ academy_overrides : "course_id"
    academy_lessons ||..o{ academy_edit_presence : "lesson_id"
    academy_quiz_questions ||..o{ academy_question_goals : "question_id"
    academy_lessons ||..o{ academy_question_goals : "lesson_id"
    academy_courses ||..o{ academy_lesson_sources : "course_id"
    academy_lessons ||..o{ academy_lesson_sources : "lesson_id"
    academy_vendor_versions ||..o{ academy_lesson_sources : "vendor"
    academy_lesson_reviews {
        TEXT lesson_id PK,FK
        TEXT reviewed_by
        TEXT reviewed_at
    }
    academy_lesson_versions {
        TEXT id PK
        TEXT lesson_id FK
        TEXT sections_json
        TEXT approved_by
        TEXT approved_at
    }
    academy_edit_presence {
        TEXT lesson_id PK,FK
        TEXT admin_email PK
        TEXT seen_at
    }
    academy_lesson_sources {
        TEXT id PK
        TEXT course_id FK
        TEXT lesson_id FK
        TEXT vendor FK
        TEXT kind
        TEXT ref
        TEXT permission
        TEXT screen_version
        TEXT refresh_by
    }
    academy_vendor_versions {
        TEXT vendor PK
        TEXT current_version
    }
    academy_question_goals {
        TEXT question_id PK,FK
        TEXT lesson_id PK,FK
        TEXT goal PK
    }
    academy_stale {
        TEXT id PK
        TEXT course_id FK
        TEXT lesson_id FK
        TEXT change_id FK
        TEXT kind
        TEXT cleared_at
    }
    academy_overrides {
        TEXT id PK
        TEXT course_id FK
        TEXT lesson_id
        TEXT gate
        TEXT reason
        TEXT by_who
    }
    academy_course_rules {
        TEXT id PK
        TEXT course_id FK
        TEXT text
        TEXT tag
        TEXT status
    }
    academy_rejections {
        TEXT id PK
        TEXT course_id FK
        TEXT lesson_id FK
        TEXT draft_id FK
        TEXT tags
    }
    academy_lessons {
        TEXT id PK
        TEXT module_id FK
        TEXT content_type
        INTEGER sort_order
        INTEGER is_preview
        INTEGER is_published
        TEXT draft_json
    }
    academy_courses {
        TEXT id PK
        TEXT instructor_id FK
        TEXT title
        TEXT status
        INTEGER is_published
        INTEGER price_usd
        INTEGER price_inr
        TEXT draft_json
        TEXT page_json
    }
    academy_plan_changes {
        TEXT id PK
        TEXT discovery_id FK
        TEXT source
        INTEGER base_version
        TEXT changes
        TEXT status
        TEXT decided_by
    }
    academy_video_drafts {
        TEXT id PK
        TEXT course_id FK
        TEXT lesson_id FK
        TEXT job_id FK
        INTEGER version
        TEXT status
        TEXT script
        TEXT plan
        TEXT video_id
    }
    academy_quiz_questions {
        TEXT id PK
        TEXT quiz_id FK
        TEXT question_type
        TEXT options
        TEXT correct_answer
        INTEGER points
    }
```

| Table | Purpose | Primary key | Foreign keys | Key columns |
|---|---|---|---|---|
| `academy_lesson_reviews` | Review sign-off: who checked a lesson and when (goes stale on the next save). | `lesson_id` | `lesson_id` → `academy_lessons` *(by convention)* | `lesson_id`, `reviewed_by`, `reviewed_at` |
| `academy_lesson_versions` | Snapshots of a lesson's blocks from before each save (20 kept; approved ones kept forever). | `id` | `lesson_id` → `academy_lessons` *(by convention)* | `lesson_id`, `sections_json`, `approved_by`, `approved_at` |
| `academy_edit_presence` | Who has a lesson open in the editor right now (rows older than a few minutes mean nothing). | `lesson_id` + `admin_email` | `lesson_id` → `academy_lessons` *(by convention)* | `lesson_id` + admin_email, `seen_at` |
| `academy_lesson_sources` | Where each lesson's material came from, its permission and the vendor screen version. | `id` | `course_id` → `academy_courses` *(by convention)*<br>`lesson_id` → `academy_lessons` *(by convention)*<br>`vendor` → `academy_vendor_versions` *(by convention)* | `lesson_id`, `kind`, `ref`, `permission`, `vendor`, `screen_version`, `refresh_by`, `checked_by` |
| `academy_vendor_versions` | The vendor screen version courses should currently show (older screenshots get flagged). | `vendor` | — | `vendor`, `current_version` |
| `academy_question_goals` | Which learning goals (by text) each quiz question tests. | `question_id` + `lesson_id` + `goal` | `question_id` → `academy_quiz_questions` *(by convention)*<br>`lesson_id` → `academy_lessons` *(by convention)* | `question_id` + lesson_id + goal |
| `academy_stale` | Marks of work that is out of date because a plan change happened. | `id` | `course_id` → `academy_courses` *(by convention)*<br>`lesson_id` → `academy_lessons` *(by convention)*<br>`change_id` → `academy_plan_changes` *(by convention)* | `course_id`, `lesson_id`, `kind`, `change_id`, `cleared_at` |
| `academy_overrides` | Reasons a person went past a gate (dismissed a blocking flag, published with the checklist open). | `id` | `course_id` → `academy_courses` *(by convention)* | `course_id`, `lesson_id`, `gate`, `reason`, `by_who` |
| `academy_course_rules` | House rules a course follows, remembered for the AI. | `id` | `course_id` → `academy_courses` *(by convention)* | `course_id`, `text`, `tag`, `status` |
| `academy_rejections` | Why a person rejected a script (tags + note), so the AI does not repeat it. | `id` | `course_id` → `academy_courses` *(by convention)*<br>`lesson_id` → `academy_lessons` *(by convention)*<br>`draft_id` → `academy_video_drafts` *(by convention)* | `course_id`, `lesson_id`, `draft_id`, `tags` |

### 5. Quizzes, assignments and grading

Quizzes (with timed sessions and attempts), knowledge checks inside lessons, assignments and peer review.

Legend: solid line = foreign key declared in SQL; dotted line = relationship by convention only (nothing enforces it).

```mermaid
erDiagram
    academy_courses ||--o{ academy_quizzes : "course_id"
    academy_modules ||--o{ academy_quizzes : "module_id"
    academy_quizzes ||--o{ academy_quiz_questions : "quiz_id"
    academy_users ||--o{ academy_quiz_attempts : "user_id"
    academy_quizzes ||--o{ academy_quiz_attempts : "quiz_id"
    academy_quiz_sessions ||--o{ academy_quiz_attempts : "session_id"
    academy_lessons ||--o{ academy_lesson_knowledge_checks : "lesson_id"
    academy_users ||--o{ academy_lesson_knowledge_check_responses : "user_id"
    academy_lesson_knowledge_checks ||--o{ academy_lesson_knowledge_check_responses : "check_id"
    academy_lessons ||--o{ academy_assignments : "lesson_id"
    academy_assignments ||--o{ academy_assignment_submissions : "assignment_id"
    academy_users ||--o{ academy_assignment_submissions : "user_id"
    academy_users ||--o{ academy_quiz_sessions : "user_id"
    academy_quizzes ||--o{ academy_quiz_sessions : "quiz_id"
    academy_quiz_attempts ||--o{ academy_quiz_short_answer_submissions : "attempt_id"
    academy_quiz_questions ||--o{ academy_quiz_short_answer_submissions : "question_id"
    academy_users ||--o{ academy_quiz_short_answer_submissions : "user_id"
    academy_quizzes ||--o{ academy_quiz_short_answer_submissions : "quiz_id"
    academy_assignment_submissions ||--o{ academy_peer_reviews : "submission_id"
    academy_users ||--o{ academy_peer_reviews : "reviewer_user_id"
    academy_quizzes {
        TEXT id PK
        TEXT course_id FK
        TEXT module_id FK
        INTEGER passing_score
        INTEGER max_attempts
        INTEGER is_certification_exam
    }
    academy_quiz_questions {
        TEXT id PK
        TEXT quiz_id FK
        TEXT question_type
        TEXT options
        TEXT correct_answer
        INTEGER points
    }
    academy_quiz_sessions {
        TEXT id PK
        TEXT user_id FK
        TEXT quiz_id FK
        TEXT expires_at
        TEXT status
    }
    academy_quiz_attempts {
        TEXT id PK
        TEXT user_id FK
        TEXT quiz_id FK
        TEXT session_id FK
        INTEGER score
        INTEGER passed
    }
    academy_quiz_short_answer_submissions {
        TEXT id PK
        TEXT attempt_id FK
        TEXT question_id FK
        TEXT user_id FK
        TEXT quiz_id FK
        TEXT status
        INTEGER points_awarded
    }
    academy_lesson_knowledge_checks {
        TEXT id PK
        TEXT lesson_id FK
        TEXT question_text
        TEXT correct_answer
    }
    academy_lesson_knowledge_check_responses {
        TEXT id PK
        TEXT user_id FK
        TEXT check_id FK
        INTEGER is_correct
    }
    academy_assignments {
        TEXT id PK
        TEXT lesson_id FK
        TEXT submission_type
        INTEGER max_score
    }
    academy_assignment_submissions {
        TEXT id PK
        TEXT assignment_id FK
        TEXT user_id FK
        TEXT status
        INTEGER grade_score
        TEXT graded_by_admin_email
    }
    academy_peer_reviews {
        TEXT id PK
        TEXT submission_id FK
        TEXT reviewer_user_id FK
        TEXT status
        INTEGER score
    }
    academy_courses {
        TEXT id PK
        TEXT instructor_id FK
        TEXT title
        TEXT status
        INTEGER is_published
        INTEGER price_usd
        INTEGER price_inr
        TEXT draft_json
        TEXT page_json
    }
    academy_modules {
        TEXT id PK
        TEXT course_id FK
        INTEGER sort_order
        INTEGER drip_days
        TEXT unlock_date
    }
    academy_users {
        TEXT id PK
        TEXT referred_by FK
        TEXT email
        TEXT role
        TEXT referral_code
        INTEGER credit_balance
        INTEGER points
        TEXT instructor_status
        INTEGER totp_enabled
    }
    academy_lessons {
        TEXT id PK
        TEXT module_id FK
        TEXT content_type
        INTEGER sort_order
        INTEGER is_preview
        INTEGER is_published
        TEXT draft_json
    }
```

| Table | Purpose | Primary key | Foreign keys | Key columns |
|---|---|---|---|---|
| `academy_quizzes` | A quiz or certification exam of a course/module. | `id` | `course_id` → `academy_courses.id`<br>`module_id` → `academy_modules.id` | `course_id`, `module_id`, `passing_score`, `max_attempts`, `is_certification_exam` |
| `academy_quiz_questions` | Questions of a quiz (options and answer as JSON text). | `id` | `quiz_id` → `academy_quizzes.id` | `quiz_id`, `question_type`, `options`, `correct_answer`, `points` |
| `academy_quiz_sessions` | A started timed attempt (server-side clock). | `id` | `user_id` → `academy_users.id`<br>`quiz_id` → `academy_quizzes.id` | `user_id`, `quiz_id`, `expires_at`, `status` |
| `academy_quiz_attempts` | A scored attempt. | `id` | `user_id` → `academy_users.id`<br>`quiz_id` → `academy_quizzes.id`<br>`session_id` → `academy_quiz_sessions.id` | `user_id`, `quiz_id`, `score`, `passed`, `session_id` |
| `academy_quiz_short_answer_submissions` | Free-text answers waiting for (or given) manual grading. | `id` | `attempt_id` → `academy_quiz_attempts.id`<br>`question_id` → `academy_quiz_questions.id`<br>`user_id` → `academy_users.id`<br>`quiz_id` → `academy_quizzes.id` | `attempt_id`, `question_id`, `quiz_id`, `status`, `points_awarded` |
| `academy_lesson_knowledge_checks` | Quick in-lesson questions. | `id` | `lesson_id` → `academy_lessons.id` | `lesson_id`, `question_text`, `correct_answer` |
| `academy_lesson_knowledge_check_responses` | A learner's answer to a knowledge check. | `id` | `user_id` → `academy_users.id`<br>`check_id` → `academy_lesson_knowledge_checks.id` | `user_id`, `check_id`, `is_correct`<br>*unique (user_id, check_id)* |
| `academy_assignments` | An assignment attached to a lesson. | `id` | `lesson_id` → `academy_lessons.id` | `lesson_id`, `submission_type`, `max_score` |
| `academy_assignment_submissions` | A learner's submission and its grade. | `id` | `assignment_id` → `academy_assignments.id`<br>`user_id` → `academy_users.id` | `assignment_id`, `user_id`, `status`, `grade_score`, `graded_by_admin_email` |
| `academy_peer_reviews` | A peer-review task on a submission. | `id` | `submission_id` → `academy_assignment_submissions.id`<br>`reviewer_user_id` → `academy_users.id` | `submission_id`, `reviewer_user_id`, `status`, `score`<br>*unique (submission_id, reviewer_user_id)* |

### 6. Enrolment, progress and certificates

Who is on which course, how far they are, what they earned. Two certificate systems coexist (see known quirks).

Legend: solid line = foreign key declared in SQL; dotted line = relationship by convention only (nothing enforces it).

```mermaid
erDiagram
    academy_users ||--o{ academy_enrollments : "user_id"
    academy_courses ||--o{ academy_enrollments : "course_id"
    academy_orders ||..o{ academy_enrollments : "payment_id"
    academy_users ||--o{ academy_lesson_progress : "user_id"
    academy_lessons ||--o{ academy_lesson_progress : "lesson_id"
    academy_users ||--o{ academy_user_certificates : "user_id"
    certificates ||--o{ academy_user_certificates : "certificate_id"
    academy_courses ||--o{ academy_user_certificates : "course_id"
    academy_quiz_attempts ||--o{ academy_user_certificates : "quiz_attempt_id"
    academy_users ||--o{ academy_lesson_notes : "user_id"
    academy_lessons ||--o{ academy_lesson_notes : "lesson_id"
    academy_users ||--o{ academy_certificates : "user_id"
    academy_courses ||--o{ academy_certificates : "course_id"
    academy_users ||--o{ academy_user_badges : "user_id"
    academy_badges ||--o{ academy_user_badges : "badge_id"
    academy_users ||--o| academy_streaks : "user_id"
    academy_users ||..o{ academy_video_progress : "user_id"
    academy_lessons ||..o{ academy_video_progress : "lesson_id"
    academy_users ||..o{ academy_exercise_progress : "user_id"
    academy_lessons ||..o{ academy_exercise_progress : "lesson_id"
    academy_enrollments {
        TEXT id PK
        TEXT user_id FK
        TEXT course_id FK
        TEXT payment_id FK
        TEXT status
        INTEGER progress_percent
    }
    academy_lesson_progress {
        TEXT id PK
        TEXT user_id FK
        TEXT lesson_id FK
        INTEGER completed
    }
    academy_lesson_notes {
        TEXT id PK
        TEXT user_id FK
        TEXT lesson_id FK
        TEXT notes
    }
    academy_video_progress {
        TEXT id PK
        TEXT user_id FK
        TEXT lesson_id FK
        TEXT video_id
        REAL position
        TEXT watched
        INTEGER completed
    }
    academy_exercise_progress {
        TEXT id PK
        TEXT user_id FK
        TEXT lesson_id FK
        TEXT exercise_id
        INTEGER attempts
        INTEGER best_score
        INTEGER completed
    }
    certificates {
        TEXT id PK
        TEXT student_name
        TEXT course_name
        TEXT issue_date
        TEXT status
    }
    academy_user_certificates {
        TEXT id PK
        TEXT user_id FK
        TEXT certificate_id FK
        TEXT course_id FK
        TEXT quiz_attempt_id FK
        TEXT credential_id
        TEXT signature
    }
    academy_certificates {
        TEXT id PK
        TEXT user_id FK
        TEXT course_id FK
        TEXT certificate_number
        DATETIME revoked_at
    }
    academy_badges {
        TEXT id PK
        TEXT slug
        TEXT title
    }
    academy_user_badges {
        TEXT id PK
        TEXT user_id FK
        TEXT badge_id FK
        TEXT awarded_at
    }
    academy_streaks {
        TEXT user_id PK,FK
        INTEGER current_streak
        INTEGER longest_streak
        TEXT last_active_date
    }
    academy_users {
        TEXT id PK
        TEXT referred_by FK
        TEXT email
        TEXT role
        TEXT referral_code
        INTEGER credit_balance
        INTEGER points
        TEXT instructor_status
        INTEGER totp_enabled
    }
    academy_courses {
        TEXT id PK
        TEXT instructor_id FK
        TEXT title
        TEXT status
        INTEGER is_published
        INTEGER price_usd
        INTEGER price_inr
        TEXT draft_json
        TEXT page_json
    }
    academy_orders {
        TEXT id PK
        TEXT user_id FK
        TEXT course_id FK
        TEXT coupon_id FK
        INTEGER amount_cents
        TEXT provider
        TEXT provider_order_id
        INTEGER credits_applied_cents
        TEXT status
    }
    academy_lessons {
        TEXT id PK
        TEXT module_id FK
        TEXT content_type
        INTEGER sort_order
        INTEGER is_preview
        INTEGER is_published
        TEXT draft_json
    }
    academy_quiz_attempts {
        TEXT id PK
        TEXT user_id FK
        TEXT quiz_id FK
        TEXT session_id FK
        INTEGER score
        INTEGER passed
    }
```

| Table | Purpose | Primary key | Foreign keys | Key columns |
|---|---|---|---|---|
| `academy_enrollments` | A learner's enrolment in a course (one per user and course). | `id` | `user_id` → `academy_users.id`<br>`course_id` → `academy_courses.id`<br>`payment_id` → `academy_orders` *(by convention not enforced)* | `user_id`, `course_id`, `status`, `progress_percent`, `payment_id`<br>*unique (user_id, course_id)* |
| `academy_lesson_progress` | Lesson completed flag per learner. | `id` | `user_id` → `academy_users.id`<br>`lesson_id` → `academy_lessons.id` | `user_id`, `lesson_id`, `completed`<br>*unique (user_id, lesson_id)* |
| `academy_lesson_notes` | A learner's private notes per lesson. | `id` | `user_id` → `academy_users.id`<br>`lesson_id` → `academy_lessons.id` | `user_id`, `lesson_id`, `notes`<br>*unique (user_id, lesson_id)* |
| `academy_video_progress` | Progress in an interactive video, keyed by the video's own id. | `id` | `user_id` → `academy_users` *(by convention)*<br>`lesson_id` → `academy_lessons` *(by convention)* | `user_id`, `lesson_id`, `video_id`, `position`, `watched`, `completed`<br>*unique (user_id, video_id)* |
| `academy_exercise_progress` | Progress in an interactive exercise, keyed by the exercise's own id. | `id` | `user_id` → `academy_users` *(by convention)*<br>`lesson_id` → `academy_lessons` *(by convention)* | `user_id`, `lesson_id`, `exercise_id`, `attempts`, `best_score`, `completed`<br>*unique (user_id, lesson_id, exercise_id)* |
| `certificates` | Public certificate record (name, course, issue date) used for verification. | `id` | — | `student_name`, `course_name`, `issue_date`, `status` |
| `academy_user_certificates` | Link of a learner to an issued certificate, with credential id and signature (the live certificate path). | `id` | `user_id` → `academy_users.id`<br>`certificate_id` → `certificates.id`<br>`course_id` → `academy_courses.id`<br>`quiz_attempt_id` → `academy_quiz_attempts.id` | `user_id`, `certificate_id`, `course_id`, `credential_id`, `signature` |
| `academy_certificates` | Second, newer certificate table (certificate_number, pdf_url, revoked_at). No code reads it. | `id` | `user_id` → `academy_users.id`<br>`course_id` → `academy_courses.id` | `user_id`, `course_id`, `certificate_number`, `revoked_at` |
| `academy_badges` | Badge definitions. | `id` | — | `slug`, `title` |
| `academy_user_badges` | Badges a learner earned. | `id` | `user_id` → `academy_users.id`<br>`badge_id` → `academy_badges.id` | `user_id`, `badge_id`, `awarded_at`<br>*unique (user_id, badge_id)* |
| `academy_streaks` | Daily learning streak per user. | `user_id` | `user_id` → `academy_users.id` | `user_id`, `current_streak`, `longest_streak`, `last_active_date` |

### 7. Payments, coupons, referrals and wallet

Purchases go through `academy_orders` (Stripe/Razorpay). Referral commissions become credits in the user's wallet (`credit_balance`), which can be spent or redeemed.

Legend: solid line = foreign key declared in SQL; dotted line = relationship by convention only (nothing enforces it).

```mermaid
erDiagram
    academy_users ||--o{ academy_payments : "user_id"
    academy_courses ||--o{ academy_payments : "course_id"
    academy_coupons ||..o{ academy_payments : "coupon_code"
    academy_users ||--o{ academy_referral_credits : "beneficiary_id"
    academy_users ||--o{ academy_referral_credits : "source_user_id"
    academy_orders ||..o{ academy_referral_credits : "payment_id"
    academy_users ||--o{ academy_credit_redemptions : "user_id"
    academy_courses ||--o{ academy_credit_redemptions : "course_id"
    academy_users ||--o{ academy_orders : "user_id"
    academy_courses ||--o{ academy_orders : "course_id"
    academy_coupons ||--o{ academy_orders : "coupon_id"
    academy_coupons {
        TEXT id PK
        TEXT code
        TEXT discount_type
        INTEGER discount_amount
        INTEGER max_uses
        INTEGER uses
        TEXT expires_at
    }
    academy_orders {
        TEXT id PK
        TEXT user_id FK
        TEXT course_id FK
        TEXT coupon_id FK
        INTEGER amount_cents
        TEXT provider
        TEXT provider_order_id
        INTEGER credits_applied_cents
        TEXT status
    }
    academy_payments {
        TEXT id PK
        TEXT user_id FK
        TEXT course_id FK
        TEXT coupon_code FK
        INTEGER amount
        TEXT gateway
        TEXT gateway_order_id
        TEXT status
    }
    academy_referral_credits {
        TEXT id PK
        TEXT beneficiary_id FK
        TEXT source_user_id FK
        TEXT payment_id FK
        INTEGER referral_level
        INTEGER credits_earned
        TEXT status
    }
    academy_credit_redemptions {
        TEXT id PK
        TEXT user_id FK
        TEXT course_id FK
        INTEGER amount
        TEXT redemption_type
        TEXT status
    }
    academy_referral_settings {
        TEXT id PK
        REAL l1_rate
        REAL l2_rate
        INTEGER min_payout_cents
    }
    academy_users {
        TEXT id PK
        TEXT referred_by FK
        TEXT email
        TEXT role
        TEXT referral_code
        INTEGER credit_balance
        INTEGER points
        TEXT instructor_status
        INTEGER totp_enabled
    }
    academy_courses {
        TEXT id PK
        TEXT instructor_id FK
        TEXT title
        TEXT status
        INTEGER is_published
        INTEGER price_usd
        INTEGER price_inr
        TEXT draft_json
        TEXT page_json
    }
```

| Table | Purpose | Primary key | Foreign keys | Key columns |
|---|---|---|---|---|
| `academy_coupons` | Discount codes. | `id` | — | `code`, `discount_type`, `discount_amount`, `max_uses`, `uses`, `expires_at` |
| `academy_orders` | A purchase of a course through Stripe or Razorpay (the live payment table). | `id` | `user_id` → `academy_users.id`<br>`course_id` → `academy_courses.id`<br>`coupon_id` → `academy_coupons.id` | `user_id`, `course_id`, `amount_cents`, `provider`, `provider_order_id`, `coupon_id`, `credits_applied_cents`, `status` |
| `academy_payments` | Original payment table. Not used by any code now. | `id` | `user_id` → `academy_users.id`<br>`course_id` → `academy_courses.id`<br>`coupon_code` → `academy_coupons` *(by convention by code)* | `user_id`, `course_id`, `amount`, `gateway`, `gateway_order_id`, `coupon_code`, `status` |
| `academy_referral_credits` | Commission credit earned by a referrer when someone they brought buys. | `id` | `beneficiary_id` → `academy_users.id`<br>`source_user_id` → `academy_users.id`<br>`payment_id` → `academy_orders` *(by convention)* | `beneficiary_id`, `source_user_id`, `referral_level`, `credits_earned`, `status`, `payment_id` |
| `academy_credit_redemptions` | A request to turn credits into a course or a payout. | `id` | `user_id` → `academy_users.id`<br>`course_id` → `academy_courses.id` | `user_id`, `amount`, `redemption_type`, `status`, `course_id` |
| `academy_referral_settings` | Single row: commission rates and minimum payout. | `id` | — | `id='default'`, `l1_rate`, `l2_rate`, `min_payout_cents` |

### 8. Course discovery, briefs and AI jobs

Before a course exists a creator builds a plan (the discovery). Changes to the plan wait for approval, and the AI works through a job queue that the Modal runner drains. Studio only.

Legend: solid line = foreign key declared in SQL; dotted line = relationship by convention only (nothing enforces it).

```mermaid
erDiagram
    academy_courses ||..o{ academy_course_briefs : "course_id"
    academy_lessons ||..o{ academy_course_briefs : "lesson_id"
    academy_courses ||..o{ academy_discovery : "course_id"
    academy_discovery ||..o{ academy_discovery_resources : "discovery_id"
    academy_discovery ||..o{ academy_plan_changes : "discovery_id"
    academy_discovery ||..o{ academy_plan_log : "discovery_id"
    academy_plan_changes ||..o{ academy_plan_log : "change_id"
    academy_discovery ||..o{ academy_discovery_extras : "discovery_id"
    academy_discovery ||..o{ academy_plan_templates : "from_discovery"
    academy_discovery {
        TEXT id PK
        TEXT course_id FK
        TEXT title
        TEXT status
        TEXT doc
        INTEGER version
    }
    academy_discovery_resources {
        TEXT id PK
        TEXT discovery_id FK
        TEXT kind
        TEXT url
        TEXT r2_key
        TEXT analysis
        TEXT analysis_hash
    }
    academy_discovery_extras {
        TEXT id PK
        TEXT discovery_id FK
        TEXT name
        TEXT content
        TEXT status
    }
    academy_template_sections {
        TEXT key PK
        TEXT title
        TEXT help
    }
    academy_plan_templates {
        TEXT id PK
        TEXT from_discovery FK
        TEXT name
        TEXT doc
    }
    academy_plan_changes {
        TEXT id PK
        TEXT discovery_id FK
        TEXT source
        INTEGER base_version
        TEXT changes
        TEXT status
        TEXT decided_by
    }
    academy_plan_log {
        TEXT id PK
        TEXT discovery_id FK
        TEXT change_id FK
        TEXT kind
        INTEGER version
    }
    academy_course_briefs {
        TEXT id PK
        TEXT course_id FK
        TEXT lesson_id FK
        TEXT qkey
        TEXT answer
        INTEGER skipped
    }
    academy_ai_jobs {
        TEXT id PK
        TEXT type
        TEXT status
        TEXT payload
        TEXT progress
        TEXT result
        INTEGER attempts
        TEXT locked_until
        TEXT run_after
    }
    academy_courses {
        TEXT id PK
        TEXT instructor_id FK
        TEXT title
        TEXT status
        INTEGER is_published
        INTEGER price_usd
        INTEGER price_inr
        TEXT draft_json
        TEXT page_json
    }
    academy_lessons {
        TEXT id PK
        TEXT module_id FK
        TEXT content_type
        INTEGER sort_order
        INTEGER is_preview
        INTEGER is_published
        TEXT draft_json
    }
```

| Table | Purpose | Primary key | Foreign keys | Key columns |
|---|---|---|---|---|
| `academy_discovery` | A course plan (JSON `doc`), versioned; `course_id` is set once the course is created. | `id` | `course_id` → `academy_courses` *(by convention)* | `title`, `status`, `doc`, `version`, `course_id` |
| `academy_discovery_resources` | Documents, links and files attached to a plan, with the AI's analysis of each. | `id` | `discovery_id` → `academy_discovery` *(by convention)* | `discovery_id`, `kind`, `url`, `r2_key`, `analysis`, `analysis_hash` |
| `academy_discovery_extras` | Extra template sections a filled template brought that no field holds yet. | `id` | `discovery_id` → `academy_discovery` *(by convention)* | `discovery_id`, `name`, `content`, `status` |
| `academy_template_sections` | Permanent sections admins added to the discovery template. | `key` | — | `key`, `title`, `help` |
| `academy_plan_templates` | Saved plan skeletons a new discovery can start from. | `id` | `from_discovery` → `academy_discovery` *(by convention)* | `name`, `doc`, `from_discovery` |
| `academy_plan_changes` | A proposed change to a plan, waiting for an admin's yes. | `id` | `discovery_id` → `academy_discovery` *(by convention)* | `discovery_id`, `source`, `base_version`, `changes`, `status`, `decided_by` |
| `academy_plan_log` | Every decision and edit on a plan. | `id` | `discovery_id` → `academy_discovery` *(by convention)*<br>`change_id` → `academy_plan_changes` *(by convention)* | `discovery_id`, `kind`, `change_id`, `version` |
| `academy_course_briefs` | The creator's answers to the AI's briefing questions (lesson_id '' = course-wide). | `id` | `course_id` → `academy_courses` *(by convention)*<br>`lesson_id` → `academy_lessons` *(by convention)* | `course_id`, `lesson_id`, `qkey`, `answer`, `skipped`<br>*unique (course_id, lesson_id, qkey)* |
| `academy_ai_jobs` | Queue of long AI jobs; the Modal runner claims and processes them. | `id` | — | `type`, `status`, `payload`, `progress`, `result`, `attempts`, `locked_until`, `run_after` |

### 9. Video studio and publish packages

Script → review → render → publish for lesson videos, extra-language audio tracks, and the locked snapshot of a course sent from the studio (dev) database to the school (prod) database.

Legend: solid line = foreign key declared in SQL; dotted line = relationship by convention only (nothing enforces it).

```mermaid
erDiagram
    academy_courses ||..o{ academy_video_drafts : "course_id"
    academy_lessons ||..o{ academy_video_drafts : "lesson_id"
    academy_ai_jobs ||..o{ academy_video_drafts : "job_id"
    academy_courses ||..o{ academy_content_feedback : "course_id"
    academy_lessons ||..o{ academy_content_feedback : "lesson_id"
    academy_users ||..o{ academy_content_feedback : "user_id"
    academy_video_drafts ||..o{ academy_content_feedback : "draft_id"
    academy_video_drafts ||..o{ academy_video_locales : "draft_id"
    academy_lessons ||..o{ academy_video_locales : "lesson_id"
    academy_ai_jobs ||..o{ academy_video_locales : "job_id"
    academy_courses ||..o{ academy_publish_packages : "course_id"
    academy_courses ||..o{ academy_publish_log : "course_id"
    academy_courses ||..o{ academy_course_assets : "course_id"
    academy_lessons ||..o{ academy_video_button_suggestions : "lesson_id"
    academy_courses ||..o| academy_course_voice : "course_id"
    academy_video_drafts {
        TEXT id PK
        TEXT course_id FK
        TEXT lesson_id FK
        TEXT job_id FK
        INTEGER version
        TEXT status
        TEXT script
        TEXT plan
        TEXT video_id
    }
    academy_video_locales {
        TEXT id PK
        TEXT lesson_id FK
        TEXT draft_id FK
        TEXT job_id FK
        TEXT locale
        TEXT status
        TEXT lines
        TEXT audio_src
        TEXT captions_src
    }
    academy_content_feedback {
        TEXT id PK
        TEXT course_id FK
        TEXT lesson_id FK
        TEXT user_id FK
        TEXT draft_id FK
        TEXT video_id
        TEXT category
        TEXT message
        TEXT status
    }
    academy_video_button_suggestions {
        TEXT id PK
        TEXT lesson_id FK
        TEXT video_id
        TEXT button
        TEXT status
    }
    academy_course_voice {
        TEXT course_id PK,FK
        TEXT voice
        TEXT style
        TEXT pronunciations
        TEXT locked_draft
    }
    academy_course_assets {
        TEXT id PK
        TEXT course_id FK
        TEXT kind
        TEXT ref
        TEXT content
        TEXT status
    }
    academy_publish_packages {
        TEXT id PK
        TEXT course_id FK
        INTEGER version
        TEXT direction
        TEXT status
        TEXT package
        TEXT checksum
        TEXT findings
        TEXT go_live_at
    }
    academy_publish_log {
        TEXT id PK
        TEXT course_id FK
        INTEGER version
        TEXT action
        TEXT actor
    }
    academy_preview_hits {
        TEXT visitor PK
        TEXT hour PK
        INTEGER opens
    }
    academy_courses {
        TEXT id PK
        TEXT instructor_id FK
        TEXT title
        TEXT status
        INTEGER is_published
        INTEGER price_usd
        INTEGER price_inr
        TEXT draft_json
        TEXT page_json
    }
    academy_lessons {
        TEXT id PK
        TEXT module_id FK
        TEXT content_type
        INTEGER sort_order
        INTEGER is_preview
        INTEGER is_published
        TEXT draft_json
    }
    academy_ai_jobs {
        TEXT id PK
        TEXT type
        TEXT status
        TEXT payload
        TEXT progress
        TEXT result
        INTEGER attempts
        TEXT locked_until
        TEXT run_after
    }
    academy_users {
        TEXT id PK
        TEXT referred_by FK
        TEXT email
        TEXT role
        TEXT referral_code
        INTEGER credit_balance
        INTEGER points
        TEXT instructor_status
        INTEGER totp_enabled
    }
```

| Table | Purpose | Primary key | Foreign keys | Key columns |
|---|---|---|---|---|
| `academy_video_drafts` | One row per version of a lesson video script (writing → review → approved → rendering → published). | `id` | `course_id` → `academy_courses` *(by convention)*<br>`lesson_id` → `academy_lessons` *(by convention)*<br>`job_id` → `academy_ai_jobs` *(by convention)* | `course_id`, `lesson_id`, `version`, `status`, `script`, `plan`, `job_id`, `video_id` |
| `academy_video_locales` | A lesson video in another language (voice + captions). | `id` | `draft_id` → `academy_video_drafts` *(by convention)*<br>`lesson_id` → `academy_lessons` *(by convention)*<br>`job_id` → `academy_ai_jobs` *(by convention)* | `lesson_id`, `draft_id`, `locale`, `status`, `lines`, `audio_src`, `captions_src`<br>*unique (lesson_id, locale)* |
| `academy_content_feedback` | What learners tell us from the video viewer. | `id` | `course_id` → `academy_courses` *(by convention)*<br>`lesson_id` → `academy_lessons` *(by convention)*<br>`user_id` → `academy_users` *(by convention)*<br>`draft_id` → `academy_video_drafts` *(by convention)* | `course_id`, `lesson_id`, `video_id`, `category`, `message`, `user_id`, `status`, `draft_id` |
| `academy_video_button_suggestions` | Suggested timed video buttons waiting for approval. | `id` | `lesson_id` → `academy_lessons` *(by convention)* | `lesson_id`, `video_id`, `button`, `status` |
| `academy_course_voice` | One narrator voice, style and pronunciation list per course. | `course_id` | `course_id` → `academy_courses` *(by convention)* | `course_id`, `voice`, `style`, `pronunciations`, `locked_draft` |
| `academy_course_assets` | Asset pack of a course (cover, thumbnails, SEO text ...), one row per piece. | `id` | `course_id` → `academy_courses` *(by convention)* | `course_id`, `kind`, `ref`, `content`, `status`<br>*unique (course_id, kind, ref)* |
| `academy_publish_packages` | Locked snapshot of a course, built in dev and sent to prod (same table in both databases). | `id` | `course_id` → `academy_courses` *(by convention)* | `course_id`, `version`, `direction`, `status`, `package`, `checksum`, `findings`, `go_live_at`<br>*unique (course_id, version, direction)* |
| `academy_publish_log` | Log of publish actions on a course. | `id` | `course_id` → `academy_courses` *(by convention)* | `course_id`, `version`, `action`, `actor` |
| `academy_preview_hits` | Per-visitor hourly counter that rate-limits free preview lessons (hashed address). | `visitor` + `hour` | — | `visitor` + hour, `opens` |

### 10. AI engine console

Which AI provider accounts are connected, their encrypted keys, usage and the pause switches. Studio only.

Legend: solid line = foreign key declared in SQL; dotted line = relationship by convention only (nothing enforces it).

```mermaid
erDiagram
    academy_ai_accounts ||..o{ academy_ai_keys : "provider"
    academy_ai_jobs ||..o{ academy_engine_events : "job_id"
    academy_modal_workspaces ||..o| academy_modal_billing : "name"
    academy_ai_accounts {
        TEXT id PK
        TEXT provider
        INTEGER slot
        INTEGER enabled
        INTEGER daily_calls_cap
    }
    academy_ai_keys {
        TEXT id PK
        TEXT provider FK
        INTEGER slot
        TEXT ciphertext
        TEXT iv
        TEXT last4
        INTEGER last_test_ok
    }
    academy_ai_engine_state {
        INTEGER id PK
        TEXT snapshot
    }
    academy_ai_usage_daily {
        TEXT key PK
        TEXT day PK
        INTEGER calls
        INTEGER tokens
    }
    academy_ai_quota {
        TEXT key PK
        TEXT day
        INTEGER calls
        INTEGER tokens
        TEXT cooldown_until
    }
    academy_ai_usage {
        TEXT day PK
        TEXT kind PK
        INTEGER calls
    }
    academy_engine_switches {
        TEXT key PK
        TEXT value
        TEXT reason
    }
    academy_engine_events {
        TEXT id PK
        TEXT job_id FK
        TEXT kind
        TEXT level
        TEXT course_id
        TEXT lesson_id
        TEXT text
    }
    academy_modal_workspaces {
        TEXT name PK
        TEXT address
        TEXT ciphertext
        TEXT iv
    }
    academy_modal_billing {
        TEXT name PK,FK
        TEXT status
        TEXT apps
        TEXT fetched_at
    }
    academy_ai_jobs {
        TEXT id PK
        TEXT type
        TEXT status
        TEXT payload
        TEXT progress
        TEXT result
        INTEGER attempts
        TEXT locked_until
        TEXT run_after
    }
```

| Table | Purpose | Primary key | Foreign keys | Key columns |
|---|---|---|---|---|
| `academy_ai_accounts` | A connected provider account (name and limits only, never a key). | `id` | — | `provider`, `slot`, `enabled`, `daily_calls_cap`<br>*unique (provider, slot)* |
| `academy_ai_keys` | Encrypted provider keys (AES-256-GCM) with last-test result. | `id` | `provider` → `academy_ai_accounts` *(by convention provider+slot)* | `provider`, `slot`, `ciphertext`, `iv`, `last4`, `last_test_ok`<br>*unique (provider, slot)* |
| `academy_ai_engine_state` | Single row: snapshot a worker last reported about itself. | `id` | — | `id=1`, `snapshot` |
| `academy_ai_usage_daily` | Calls and tokens per account per day, for charts. | `key` + `day` | — | `key` + day, `calls`, `tokens` |
| `academy_ai_quota` | Today's use and cool-down per provider/model. | `key` | — | `key`, `day`, `calls`, `tokens`, `cooldown_until` |
| `academy_ai_usage` | Daily counter that caps the free prompt-improver helper. | `day` + `kind` | — | `day` + kind, `calls` |
| `academy_engine_switches` | Pause switches (all, or one course). | `key` | — | `key`, `value`, `reason` |
| `academy_engine_events` | Feed of what the engine did while nobody was looking. | `id` | `job_id` → `academy_ai_jobs` *(by convention)* | `kind`, `level`, `course_id`, `lesson_id`, `job_id`, `text` |
| `academy_modal_workspaces` | Modal workspaces with encrypted wake/deploy tokens. | `name` | — | `name`, `address`, `ciphertext`, `iv` |
| `academy_modal_billing` | Real Modal spend per workspace, replaced on each read. | `name` | `name` → `academy_modal_workspaces` *(by convention)* | `name`, `status`, `apps`, `fetched_at` |

### 11. Notifications, discussions and reviews

What learners say to each other and about courses.

Legend: solid line = foreign key declared in SQL; dotted line = relationship by convention only (nothing enforces it).

```mermaid
erDiagram
    academy_users ||--o{ academy_notifications : "user_id"
    academy_courses ||--o{ academy_discussions : "course_id"
    academy_lessons ||--o{ academy_discussions : "lesson_id"
    academy_users ||--o{ academy_discussions : "user_id"
    academy_discussions ||--o{ academy_discussions : "parent_id"
    academy_courses ||--o{ academy_course_reviews : "course_id"
    academy_users ||--o{ academy_course_reviews : "user_id"
    academy_discussions ||--o{ academy_discussion_upvotes : "discussion_id"
    academy_users ||--o{ academy_discussion_upvotes : "user_id"
    academy_notifications {
        TEXT id PK
        TEXT user_id FK
        TEXT title
        INTEGER is_read
        TEXT action_url
    }
    academy_discussions {
        TEXT id PK
        TEXT course_id FK
        TEXT lesson_id FK
        TEXT user_id FK
        TEXT parent_id FK
        INTEGER upvote_count
        INTEGER is_best_answer
        REAL video_time
    }
    academy_discussion_upvotes {
        TEXT id PK
        TEXT discussion_id FK
        TEXT user_id FK
    }
    academy_course_reviews {
        TEXT id PK
        TEXT course_id FK
        TEXT user_id FK
        INTEGER rating
    }
    academy_users {
        TEXT id PK
        TEXT referred_by FK
        TEXT email
        TEXT role
        TEXT referral_code
        INTEGER credit_balance
        INTEGER points
        TEXT instructor_status
        INTEGER totp_enabled
    }
    academy_courses {
        TEXT id PK
        TEXT instructor_id FK
        TEXT title
        TEXT status
        INTEGER is_published
        INTEGER price_usd
        INTEGER price_inr
        TEXT draft_json
        TEXT page_json
    }
    academy_lessons {
        TEXT id PK
        TEXT module_id FK
        TEXT content_type
        INTEGER sort_order
        INTEGER is_preview
        INTEGER is_published
        TEXT draft_json
    }
```

| Table | Purpose | Primary key | Foreign keys | Key columns |
|---|---|---|---|---|
| `academy_notifications` | In-app notification for a user. | `id` | `user_id` → `academy_users.id` | `user_id`, `title`, `is_read`, `action_url` |
| `academy_discussions` | Lesson Q&A thread post (replies via parent_id; can point at a video moment). | `id` | `course_id` → `academy_courses.id`<br>`lesson_id` → `academy_lessons.id`<br>`user_id` → `academy_users.id`<br>`parent_id` → `academy_discussions.id` | `course_id`, `lesson_id`, `user_id`, `parent_id`, `upvote_count`, `is_best_answer`, `video_time` |
| `academy_discussion_upvotes` | One upvote per user per post. | `id` | `discussion_id` → `academy_discussions.id`<br>`user_id` → `academy_users.id` | `discussion_id`, `user_id`<br>*unique (discussion_id, user_id)* |
| `academy_course_reviews` | A learner's 1-5 rating and text for a course (one per user and course). | `id` | `course_id` → `academy_courses.id`<br>`user_id` → `academy_users.id` | `course_id`, `user_id`, `rating`<br>*unique (course_id, user_id)* |


## Table index

Every table, the migration that created it, migrations that added columns to it later, and which database holds it.

| Table | Domain | Created in | Added later | Database |
|---|---|---|---|---|
| `academy_admin_seen` | Learner accounts and sign-in | 0048 | — | studio only |
| `academy_ai_accounts` | AI engine console | 0040 | — | studio only |
| `academy_ai_engine_state` | AI engine console | 0040 | — | studio only |
| `academy_ai_jobs` | Course discovery, briefs and AI jobs | 0030 | 0042 | studio only |
| `academy_ai_keys` | AI engine console | 0041 | — | studio only |
| `academy_ai_quota` | AI engine console | 0033 | — | studio only |
| `academy_ai_usage` | AI engine console | 0032 | — | studio only |
| `academy_ai_usage_daily` | AI engine console | 0040 | — | studio only |
| `academy_assets` | Courses, modules, lessons and sections | 0019 (rebuilt in 0021) | — | studio + school |
| `academy_assignment_submissions` | Quizzes, assignments and grading | 0007 | — | studio + school |
| `academy_assignment_templates` | Courses, modules, lessons and sections | 0022 | — | studio + school |
| `academy_assignments` | Quizzes, assignments and grading | 0007 | — | studio + school |
| `academy_audit_log` | Learner accounts and sign-in | 0003 | — | studio + school |
| `academy_badges` | Enrolment, progress and certificates | 0025 | — | studio + school |
| `academy_certificates` | Enrolment, progress and certificates | 0007 | — | studio + school |
| `academy_content_feedback` | Video studio and publish packages | 0037 | — | studio + school |
| `academy_coupons` | Payments, coupons, referrals and wallet | 0011 | — | studio + school |
| `academy_course_assets` | Video studio and publish packages | 0046 | — | studio + school |
| `academy_course_briefs` | Course discovery, briefs and AI jobs | 0037 | — | both databases, empty in school |
| `academy_course_prerequisites` | Courses, modules, lessons and sections | 0026 | — | studio + school |
| `academy_course_reviews` | Notifications, discussions and reviews | 0020 | — | studio + school |
| `academy_course_rules` | Lesson review, versions and authoring guard-rails | 0045 | — | studio only |
| `academy_course_voice` | Video studio and publish packages | 0060 | — | studio only |
| `academy_courses` | Courses, modules, lessons and sections | 0003 | 0009, 0018, 0047 | studio + school |
| `academy_credit_redemptions` | Payments, coupons, referrals and wallet | 0003 | — | studio + school |
| `academy_discovery` | Course discovery, briefs and AI jobs | 0038 | — | studio only |
| `academy_discovery_extras` | Course discovery, briefs and AI jobs | 0054 | — | studio only |
| `academy_discovery_resources` | Course discovery, briefs and AI jobs | 0038 | 0039 | studio only |
| `academy_discussion_upvotes` | Notifications, discussions and reviews | 0024 | — | studio + school |
| `academy_discussions` | Notifications, discussions and reviews | 0018 | 0024, 0036 | studio + school |
| `academy_edit_presence` | Lesson review, versions and authoring guard-rails | 0056 | — | studio only |
| `academy_engine_events` | AI engine console | 0048 | — | studio only |
| `academy_engine_switches` | AI engine console | 0048 | — | studio only |
| `academy_enrollments` | Enrolment, progress and certificates | 0003 | — | studio + school |
| `academy_exercise_progress` | Enrolment, progress and certificates | 0035 | — | studio + school |
| `academy_learning_path_courses` | Courses, modules, lessons and sections | 0026 | — | studio + school |
| `academy_learning_paths` | Courses, modules, lessons and sections | 0026 | — | studio + school |
| `academy_lesson_knowledge_check_responses` | Quizzes, assignments and grading | 0006 | — | studio + school |
| `academy_lesson_knowledge_checks` | Quizzes, assignments and grading | 0006 | — | studio + school |
| `academy_lesson_notes` | Enrolment, progress and certificates | 0006 | — | studio + school |
| `academy_lesson_progress` | Enrolment, progress and certificates | 0003 | — | studio + school |
| `academy_lesson_reviews` | Lesson review, versions and authoring guard-rails | 0034 | — | studio only |
| `academy_lesson_sections` | Courses, modules, lessons and sections | 0019 | — | studio + school |
| `academy_lesson_sources` | Lesson review, versions and authoring guard-rails | 0058 | — | studio only |
| `academy_lesson_versions` | Lesson review, versions and authoring guard-rails | 0034 | 0055 | studio only |
| `academy_lessons` | Courses, modules, lessons and sections | 0003 | 0009, 0018 | studio + school |
| `academy_modal_billing` | AI engine console | 0051 | — | studio only |
| `academy_modal_workspaces` | AI engine console | 0050 | — | studio only |
| `academy_modules` | Courses, modules, lessons and sections | 0003 | 0009, 0018 | studio + school |
| `academy_notifications` | Notifications, discussions and reviews | 0012 | — | studio + school |
| `academy_orders` | Payments, coupons, referrals and wallet | 0011 | 0029 | studio + school |
| `academy_overrides` | Lesson review, versions and authoring guard-rails | 0049 | — | studio only |
| `academy_payments` | Payments, coupons, referrals and wallet | 0003 | — | studio + school |
| `academy_peer_reviews` | Quizzes, assignments and grading | 0026 | — | studio + school |
| `academy_plan_changes` | Course discovery, briefs and AI jobs | 0044 | — | studio only |
| `academy_plan_log` | Course discovery, briefs and AI jobs | 0044 | — | studio only |
| `academy_plan_templates` | Course discovery, briefs and AI jobs | 0059 | — | studio only |
| `academy_preview_hits` | Video studio and publish packages | 0052 | — | studio + school |
| `academy_publish_log` | Video studio and publish packages | 0046 | — | studio + school |
| `academy_publish_packages` | Video studio and publish packages | 0046 | — | studio + school |
| `academy_question_goals` | Lesson review, versions and authoring guard-rails | 0057 | — | studio only |
| `academy_quiz_attempts` | Quizzes, assignments and grading | 0003 | 0008 | studio + school |
| `academy_quiz_questions` | Quizzes, assignments and grading | 0003 | — | studio + school |
| `academy_quiz_sessions` | Quizzes, assignments and grading | 0008 | — | studio + school |
| `academy_quiz_short_answer_submissions` | Quizzes, assignments and grading | 0023 | — | studio + school |
| `academy_quiz_templates` | Courses, modules, lessons and sections | 0022 | — | studio + school |
| `academy_quizzes` | Quizzes, assignments and grading | 0003 | — | studio + school |
| `academy_referral_credits` | Payments, coupons, referrals and wallet | 0003 | 0028 | studio + school |
| `academy_referral_settings` | Payments, coupons, referrals and wallet | 0028 | — | studio + school |
| `academy_refresh_tokens` | Learner accounts and sign-in | 0013 | — | studio + school |
| `academy_rejections` | Lesson review, versions and authoring guard-rails | 0045 | — | studio only |
| `academy_stale` | Lesson review, versions and authoring guard-rails | 0044 | — | studio only |
| `academy_streaks` | Enrolment, progress and certificates | 0025 | — | studio + school |
| `academy_template_sections` | Course discovery, briefs and AI jobs | 0054 | — | studio only |
| `academy_user_badges` | Enrolment, progress and certificates | 0025 | — | studio + school |
| `academy_user_certificates` | Enrolment, progress and certificates | 0003 | 0010 | studio + school |
| `academy_user_preferences` | Learner accounts and sign-in | 0006 | — | studio + school |
| `academy_users` | Learner accounts and sign-in | 0003 | 0015, 0025, 0028 | studio + school |
| `academy_vendor_versions` | Lesson review, versions and authoring guard-rails | 0058 | — | studio only |
| `academy_video_button_suggestions` | Video studio and publish packages | 0053 | — | studio only |
| `academy_video_drafts` | Video studio and publish packages | 0037 | — | both databases, empty in school |
| `academy_video_locales` | Video studio and publish packages | 0043 | — | studio only |
| `academy_video_progress` | Enrolment, progress and certificates | 0031 | — | studio + school |
| `activity_events` | Marketing site and studio admin | 0001 | — | studio + school |
| `admin_audit_log` | Marketing site and studio admin | 0001 | — | studio + school |
| `admin_users` | Marketing site and studio admin | 0001 | — | studio + school |
| `assessment_submissions` | Marketing site and studio admin | 0001 | — | studio + school |
| `certificates` | Enrolment, progress and certificates | 0003 | — | studio + school |
| `chat_messages` | Marketing site and studio admin | 0001 | — | studio + school |
| `chat_sessions` | Marketing site and studio admin | 0001 | — | studio + school |
| `email_audit` | Marketing site and studio admin | 0001 | — | studio + school |
| `email_templates` | Marketing site and studio admin | 0001 | — | studio + school |
| `enquiry_submissions` | Marketing site and studio admin | 0001 | — | studio + school |
| `service_api_keys` | Marketing site and studio admin | 0027 | — | studio + school |
| `subscribers` | Marketing site and studio admin | 0002 | — | studio + school |
| `system_settings` | Marketing site and studio admin | 0001 | — | studio + school |
| `user_sessions` | Marketing site and studio admin | 0001 | — | studio + school |


## Known quirks

Found while reading the migrations and checking them against `functions/`. Nothing here was changed; they are things to know before touching the data.

### Overlapping or duplicate columns

1. **`academy_courses.status` and `is_published`.** Both exist (`status` default `'draft'`, `is_published` default 0). Code reads them together, for example `status = 'published' OR is_published = 1`, so a course counts as live if either says so. Nothing in SQL keeps them in step.
2. **Draft/publish is stored at three levels.** `academy_courses`, `academy_modules` and `academy_lessons` each have `draft_json` and `published_at` (0009) next to their own `is_published` flag (default 1 for modules and lessons, 0 for courses). A lesson's real content is its rows in `academy_lesson_sections`; `content_body`, `video_url`, `pdf_url` and `video_duration_minutes` on `academy_lessons` are the older single-block fields.
3. **Denormalised counters** are kept by code, not by triggers, and can drift from the truth: `academy_courses.enrollment_count`, `avg_rating`, `total_modules`, `total_lessons`; `academy_enrollments.progress_percent`; `academy_discussions.upvote_count`; `academy_users.credit_balance`, `total_credits_earned`, `points`.
4. **Two payment tables.** `academy_payments` (0003) is not read or written by any code under `functions/`; the live purchase flow, both webhooks and the referral code use `academy_orders` (0011). A comment in `functions/api/academy/_referrals.ts` records that an older path checked `academy_payments` and so paid no commissions. `academy_enrollments.payment_id` and `academy_referral_credits.payment_id` have no foreign key; they hold an order id in practice.
5. **Three certificate tables.** `certificates` (0003) is the public record used to verify a credential; `academy_user_certificates` (0003, extended in 0010) links a learner to it and is the live path (`quizzes/[id].ts`, `utils/certificates.ts`); `academy_certificates` (0007) has the nicer shape (`certificate_number`, `pdf_url`, `revoked_at`) but nothing reads or writes it.
6. **Three AI usage counters.** `academy_ai_usage` (0032, per day and kind, caps the free prompt improver), `academy_ai_quota` (0033, today's use and cool-down per provider/model) and `academy_ai_usage_daily` (0040, history for charts) overlap in purpose.
7. **Mixed date formats.** Older tables store ISO text written by code (`TEXT`), newer-style tables from 0007, 0018 to 0022 use `DATETIME DEFAULT CURRENT_TIMESTAMP` (`YYYY-MM-DD HH:MM:SS`, no `T`, no zone). Comparing or sorting across the two formats as text misorders rows on the same day.

### Columns that hold an id but declare no foreign key

8. **The whole authoring, video, publish and engine side (0030 to 0060) has no foreign keys.** `course_id`, `lesson_id`, `discovery_id`, `draft_id`, `job_id`, `change_id` and similar are plain `TEXT`. Deleting a course or lesson leaves its briefs, drafts, versions, reviews, sources and logs behind. The rows connect only by the dotted lines in the diagrams.
9. **Declared foreign keys that were left out of newer learner tables.** `academy_video_progress` and `academy_exercise_progress` (`user_id`, `lesson_id`), and `academy_lesson_reviews` / `academy_lesson_versions` (`lesson_id`) have none, while the older `academy_lesson_progress` does.
10. **`academy_users.referred_by` holds a referral code, not a user id.** The join is `academy_users.referral_code = referred_by`, so it is a self-reference by `referral_code` (which is unique), and it is not declared. `academy_payments.coupon_code` likewise holds a coupon *code*, where `academy_orders.coupon_id` holds the coupon id.
11. **Provider accounts and keys share a logical key** `(provider, slot)` but are separate tables with no link. `academy_modal_billing.name` is the same name as `academy_modal_workspaces.name` and likewise unlinked.

### Two identity stores, and people stored as text

12. **`admin_users` is a different population from `academy_users`.** `academy_courses.instructor_id` points at `academy_users`, but the instructor file library (`academy_assets.instructor_id`, fixed in 0021 after every upload violated the old key), `academy_quiz_templates.instructor_id` and `academy_assignment_templates.instructor_id` point at `admin_users`. The name is the same; the table is not.
13. **Studio staff are recorded by email text, not by id**: `created_by`, `updated_by`, `reviewed_by`, `approved_by`, `decided_by`, `graded_by_admin_email`, `by_who`, `rejected_by`, `admin_email` and similar, in almost every studio table. A person whose email changes loses the link to their history.

### Sentinels, keys and unusual shapes

14. **`lesson_id = ''` means "whole course"** in `academy_course_briefs` and `academy_overrides` (empty string, not NULL, so the unique key `(course_id, lesson_id, qkey)` works: NULLs are never equal in SQLite).
15. **Progress is keyed by an id inside the content JSON, not by the section row.** `academy_video_progress.video_id` and `academy_exercise_progress.exercise_id` are ids inside `academy_lesson_sections.content`, because the admin save path replaces a lesson's section rows with fresh ids every time. For the same reason `academy_question_goals` keeps a goal by its text.
16. **Single-row tables:** `academy_referral_settings` (`id = 'default'`) and `academy_ai_engine_state` (`id = 1`, enforced by `CHECK (id = 1)`).
17. **Short-lived rows:** `academy_edit_presence` (rows older than a few minutes mean nothing) and `academy_preview_hits` (cleaned as they age) are throwaway by design; treat them as a cache, not as history.
18. **`academy_publish_packages` exists in both databases.** `direction` is `out` (built on dev) or `in` (arrived on prod); the unique key is `(course_id, version, direction)`. Reading the table without the database in mind gives the wrong half of the story.
19. **Cascades are inconsistent.** Newer tables mostly say `ON DELETE CASCADE`; the oldest learner tables (`academy_enrollments`, `academy_lesson_progress`, `academy_quizzes`, `academy_payments`, `academy_orders`, `academy_user_certificates`) do not, so deleting a user or course that has them is refused by the foreign key.
20. **0037 is a mixed migration** (see `deploy/migrations.json`): it creates `academy_content_feedback` (used by both builds) together with the two studio-only authoring tables, so all three exist in the school database and two of them stay empty there.
21. **Marketing tables sit in the same database** (`user_sessions`, `activity_events`, `enquiry_submissions`, `chat_*`, `email_*`, `subscribers`): they come from the original admin site (0001, 0002), are unrelated to the academy tables, and link to each other only through `session_id` (undeclared on most) and `email` text.

## What was and was not verified

- Schema above comes from replaying the SQL in `migrations/` in order, using a script that parses `CREATE TABLE`, `ALTER TABLE ... ADD COLUMN` and the 0021 rebuild. Indexes (`CREATE INDEX`) and seed `INSERT`s were not documented.
- "Used by code" statements (quirks 4, 5, 6) come from searching `functions/` for the table name; they were not checked against `src/`, `oracle-runner/` or the MCP servers.
- **Table and column names were cross-checked against the live dev database** (`spotclm-admin`, dev account, read-only query on `sqlite_master` and `pragma_table_info`, 2026-12-17): all 97 tables and every column listed here exist there, and nothing exists there that the migrations do not create (apart from wrangler's own `d1_migrations` table). Column types, defaults, indexes and foreign keys were **not** compared: `pragma_foreign_key_list` is refused by D1 (`SQLITE_AUTH`), so the declared foreign keys come from the SQL only. The production (school) database was not touched.
- The Mermaid diagrams were validated with the Mermaid CLI.

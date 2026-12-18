# API reference: `functions/api/**`

The backend is Cloudflare Pages Functions: one TypeScript file per route under [`functions/api/`](../functions/api), where the file path is the URL (`[id]` is a path parameter, `[[path]]` a catch-all, `index.ts` is the folder's own route). Each file exports one handler per method (`onRequestGet`, `onRequestPost`, ...). This page lists all 159 routes that export a handler. Files whose name starts with `_` are shared helpers, not routes, and are not listed.

> This table is generated from the source tree, not hand-written: route, methods, build and auth come from the file path, its exports, `deploy/targets.json` and which guard function the file calls. Request and response shapes are **not** documented here; open the source file. Re-generate it when routes change.

## How requests are authenticated

| Guard | Used by | What it checks |
|---|---|---|
| none (*public*) | site forms, course catalogue, certificate verification, media | Nothing, or an optional session. Some "public" routes also work with a signed-in learner. |
| `verifyAcademyUser` | learner routes | A learner token (HS256, secret `ACADEMY_JWT_SECRET`, read from a cookie or `Authorization` header) for a row in `academy_users`; `requireRole` narrows by role. |
| `requireInstructor` | `/api/academy/instructor/*` | A learner session whose user is an approved instructor. |
| `verifyAdminRequest` | everything under `/api/admin/` | Either a Cloudflare Access JWT (`Cf-Access-Jwt-Assertion`, checked against `CF_ACCESS_TEAM_DOMAIN` and `ADMIN_JWT_AUDIENCE`) that maps to an active row in `admin_users`, or a service key sent as `Authorization: Bearer sk_...` that is looked up by hash in `service_api_keys` (used by the Modal workers and the MCP connector). Fail-closed when the team domain is not set. |
| webhook signature | `/api/webhooks/*` | Stripe, Razorpay and Tawk.to signatures with their own secrets. |

## Studio and school builds

The same tree is built twice (see [`deploy/README.md`](../deploy/README.md)). The *Build* column says which build ships a route: `both`, `studio` (authoring and AI engine, dev account) or `school` (only in the production school). `school (variant)` rows are the school's own `name.school.ts` replacing `name.ts` at the same address. Database tables a route touches come from a text search of the file for table names, so a route that reaches a table only through a shared `_helper.ts` can show fewer tables than it really uses.

## Public site and webhooks

11 routes.

| Route | Methods | Build | Auth | Tables touched | Source |
|---|---|---|---|---|---|
| `/api/assess` | POST | both | public | `assessment_submissions` | [assess.ts](../functions/api/assess.ts) |
| `/api/assets/*` | HEAD GET | both | public | — | [assets/[[path]].ts](../functions/api/assets/%5B%5Bpath%5D%5D.ts) |
| `/api/assets/*` | HEAD GET | school (variant) | public | — | [assets/[[path]].school.ts](../functions/api/assets/%5B%5Bpath%5D%5D.school.ts) |
| `/api/certificates/download/:credentialId` | GET | both | public | `academy_user_certificates`, `academy_courses`, `academy_users` | [certificates/download/[credentialId].ts](../functions/api/certificates/download/%5BcredentialId%5D.ts) |
| `/api/certificates/verify/:credentialId` | GET | both | public | `academy_user_certificates`, `academy_courses`, `academy_users`, `certificates` | [certificates/verify/[credentialId].ts](../functions/api/certificates/verify/%5BcredentialId%5D.ts) |
| `/api/enquiry` | POST | both | public | `enquiry_submissions` | [enquiry.ts](../functions/api/enquiry.ts) |
| `/api/subscribe` | POST | both | public | `subscribers` | [subscribe.ts](../functions/api/subscribe.ts) |
| `/api/track` | POST | both | public | `activity_events`, `user_sessions` | [track.ts](../functions/api/track.ts) |
| `/api/webhooks/razorpay` | POST | both | webhook signature | `academy_enrollments`, `academy_coupons`, `academy_orders`, `academy_users` | [webhooks/razorpay.ts](../functions/api/webhooks/razorpay.ts) |
| `/api/webhooks/stripe` | POST | both | webhook signature | `academy_enrollments`, `academy_coupons`, `academy_orders`, `academy_users` | [webhooks/stripe.ts](../functions/api/webhooks/stripe.ts) |
| `/api/webhooks/tawkto` | POST | both | webhook signature | `enquiry_submissions`, `chat_sessions`, `chat_messages` | [webhooks/tawkto.ts](../functions/api/webhooks/tawkto.ts) |

## Learner API (`/api/academy/...`)

58 routes.

| Route | Methods | Build | Auth | Tables touched | Source |
|---|---|---|---|---|---|
| `/api/academy/ai/ask` | POST | both | learner session | `academy_lesson_sections`, `academy_quiz_attempts`, `academy_enrollments`, `academy_courses`, `academy_modules`, `academy_lessons` | [academy/ai/ask.ts](../functions/api/academy/ai/ask.ts) |
| `/api/academy/assignments/:id` | GET POST | both | learner session | `academy_assignment_submissions`, `academy_peer_reviews`, `academy_enrollments`, `academy_assignments`, `academy_modules`, `academy_lessons` | [academy/assignments/[id].ts](../functions/api/academy/assignments/%5Bid%5D.ts) |
| `/api/academy/auth/change-password` | POST | both | learner session | `academy_users` | [academy/auth/change-password.ts](../functions/api/academy/auth/change-password.ts) |
| `/api/academy/auth/forgot-password` | POST | both | public | `academy_users` | [academy/auth/forgot-password.ts](../functions/api/academy/auth/forgot-password.ts) |
| `/api/academy/auth/login` | POST | both | public | `academy_users` | [academy/auth/login.ts](../functions/api/academy/auth/login.ts) |
| `/api/academy/auth/logout` | POST | both | public | — | [academy/auth/logout.ts](../functions/api/academy/auth/logout.ts) |
| `/api/academy/auth/me` | GET PATCH | both | learner session | `academy_users` | [academy/auth/me.ts](../functions/api/academy/auth/me.ts) |
| `/api/academy/auth/preferences` | GET POST | both | learner session | `academy_user_preferences` | [academy/auth/preferences.ts](../functions/api/academy/auth/preferences.ts) |
| `/api/academy/auth/refresh` | POST | both | public | `academy_users` | [academy/auth/refresh.ts](../functions/api/academy/auth/refresh.ts) |
| `/api/academy/auth/register` | POST | both | public | `academy_users` | [academy/auth/register.ts](../functions/api/academy/auth/register.ts) |
| `/api/academy/auth/reset-password` | POST | both | public | `academy_users` | [academy/auth/reset-password.ts](../functions/api/academy/auth/reset-password.ts) |
| `/api/academy/auth/setup-2fa` | POST | both | learner session | `academy_users` | [academy/auth/setup-2fa.ts](../functions/api/academy/auth/setup-2fa.ts) |
| `/api/academy/auth/verify-2fa` | POST | both | public | `academy_users` | [academy/auth/verify-2fa.ts](../functions/api/academy/auth/verify-2fa.ts) |
| `/api/academy/certificates` | GET | both | learner session | `academy_user_certificates`, `academy_courses`, `certificates` | [academy/certificates/index.ts](../functions/api/academy/certificates/index.ts) |
| `/api/academy/courses` | GET | both | public | `academy_course_prerequisites`, `academy_course_reviews`, `academy_courses`, `academy_users` | [academy/courses/index.ts](../functions/api/academy/courses/index.ts) |
| `/api/academy/courses/:id` | GET | both | learner session | `academy_course_prerequisites`, `academy_lesson_progress`, `academy_course_reviews`, `academy_courses`, `academy_modules`, `academy_lessons`, `academy_users` | [academy/courses/[id].ts](../functions/api/academy/courses/%5Bid%5D.ts) |
| `/api/academy/courses/:id/progress` | GET | both | learner session | `academy_enrollments` | [academy/courses/[id]/progress.ts](../functions/api/academy/courses/%5Bid%5D/progress.ts) |
| `/api/academy/courses/:id/reviews` | GET POST | both | learner session | `academy_course_reviews`, `academy_enrollments`, `academy_courses`, `academy_users` | [academy/courses/[id]/reviews.ts](../functions/api/academy/courses/%5Bid%5D/reviews.ts) |
| `/api/academy/courses/:id/start` | GET | both | learner session | `academy_lesson_progress`, `academy_enrollments`, `academy_modules`, `academy_lessons` | [academy/courses/[id]/start.ts](../functions/api/academy/courses/%5Bid%5D/start.ts) |
| `/api/academy/discussions` | GET POST | both | learner session | `academy_discussion_upvotes`, `academy_notifications`, `academy_enrollments`, `academy_discussions`, `academy_modules`, `academy_lessons`, `academy_users` | [academy/discussions/index.ts](../functions/api/academy/discussions/index.ts) |
| `/api/academy/discussions/:id/best-answer` | POST | both | learner session | `academy_discussions` | [academy/discussions/[id]/best-answer.ts](../functions/api/academy/discussions/%5Bid%5D/best-answer.ts) |
| `/api/academy/discussions/:id/upvote` | POST | both | learner session | `academy_discussion_upvotes`, `academy_discussions` | [academy/discussions/[id]/upvote.ts](../functions/api/academy/discussions/%5Bid%5D/upvote.ts) |
| `/api/academy/enrollments` | GET POST | both | learner session | `academy_enrollments`, `academy_courses` | [academy/enrollments/index.ts](../functions/api/academy/enrollments/index.ts) |
| `/api/academy/feedback` | GET POST | both | learner session | `academy_content_feedback`, `academy_enrollments`, `academy_modules`, `academy_lessons` | [academy/feedback.ts](../functions/api/academy/feedback.ts) |
| `/api/academy/gamification/leaderboard` | GET | both | learner session | `academy_users` | [academy/gamification/leaderboard.ts](../functions/api/academy/gamification/leaderboard.ts) |
| `/api/academy/gamification/me` | GET | both | learner session | `academy_user_badges`, `academy_streaks`, `academy_badges`, `academy_users` | [academy/gamification/me.ts](../functions/api/academy/gamification/me.ts) |
| `/api/academy/instructor/apply` | POST GET | studio | learner session | `academy_users` | [academy/instructor/apply.ts](../functions/api/academy/instructor/apply.ts) |
| `/api/academy/instructor/assignments` | POST | studio | instructor | `academy_assignments` | [academy/instructor/assignments.ts](../functions/api/academy/instructor/assignments.ts) |
| `/api/academy/instructor/courses` | GET POST PUT | studio | instructor | `academy_enrollments`, `academy_courses` | [academy/instructor/courses.ts](../functions/api/academy/instructor/courses.ts) |
| `/api/academy/instructor/courses/:id/duplicate` | POST | studio | instructor | `academy_lesson_sections`, `academy_quiz_questions`, `academy_assignments`, `academy_courses`, `academy_modules`, `academy_lessons`, `academy_quizzes` | [academy/instructor/courses/[id]/duplicate.ts](../functions/api/academy/instructor/courses/%5Bid%5D/duplicate.ts) |
| `/api/academy/instructor/courses/:id/structure` | GET | studio | instructor | `academy_lesson_sections`, `academy_courses`, `academy_modules`, `academy_lessons` | [academy/instructor/courses/[id]/structure.ts](../functions/api/academy/instructor/courses/%5Bid%5D/structure.ts) |
| `/api/academy/instructor/grading` | GET POST | studio | instructor | `academy_quiz_short_answer_submissions`, `academy_assignment_submissions`, `academy_quiz_questions`, `academy_assignments`, `academy_courses`, `academy_modules`, `academy_lessons`, `academy_quizzes`, +1 more | [academy/instructor/grading.ts](../functions/api/academy/instructor/grading.ts) |
| `/api/academy/instructor/lessons` | GET POST PUT DELETE | studio | instructor | `academy_lessons` | [academy/instructor/lessons.ts](../functions/api/academy/instructor/lessons.ts) |
| `/api/academy/instructor/lessons/:id/sections` | PUT | studio | instructor | `academy_lesson_sections` | [academy/instructor/lessons/[id]/sections.ts](../functions/api/academy/instructor/lessons/%5Bid%5D/sections.ts) |
| `/api/academy/instructor/modules` | POST PUT DELETE | studio | instructor | `academy_modules` | [academy/instructor/modules.ts](../functions/api/academy/instructor/modules.ts) |
| `/api/academy/instructor/quiz-questions` | POST DELETE | studio | instructor | `academy_quiz_questions` | [academy/instructor/quiz-questions.ts](../functions/api/academy/instructor/quiz-questions.ts) |
| `/api/academy/instructor/quizzes` | GET POST | studio | instructor | `academy_quiz_questions`, `academy_quizzes` | [academy/instructor/quizzes.ts](../functions/api/academy/instructor/quizzes.ts) |
| `/api/academy/instructor/upload` | POST | studio | instructor | — | [academy/instructor/upload.ts](../functions/api/academy/instructor/upload.ts) |
| `/api/academy/lessons/:id` | GET | both | learner session | `academy_lesson_progress`, `academy_lesson_sections`, `academy_enrollments`, `academy_modules`, `academy_lessons` | [academy/lessons/[id].ts](../functions/api/academy/lessons/%5Bid%5D.ts) |
| `/api/academy/lessons/exercise-progress` | GET POST | both | learner session | `academy_exercise_progress`, `academy_lesson_sections`, `academy_enrollments`, `academy_modules`, `academy_lessons` | [academy/lessons/exercise-progress.ts](../functions/api/academy/lessons/exercise-progress.ts) |
| `/api/academy/lessons/knowledge-check` | GET POST | both | learner session | `academy_lesson_knowledge_check_responses`, `academy_lesson_knowledge_checks` | [academy/lessons/knowledge-check.ts](../functions/api/academy/lessons/knowledge-check.ts) |
| `/api/academy/lessons/notes` | GET POST | both | learner session | `academy_lesson_notes` | [academy/lessons/notes.ts](../functions/api/academy/lessons/notes.ts) |
| `/api/academy/lessons/progress` | POST | both | learner session | `academy_lesson_progress`, `academy_enrollments`, `academy_modules`, `academy_lessons`, `certificates` | [academy/lessons/progress.ts](../functions/api/academy/lessons/progress.ts) |
| `/api/academy/lessons/video-progress` | GET POST | both | learner session | `academy_lesson_sections`, `academy_video_progress`, `academy_enrollments`, `academy_modules`, `academy_lessons` | [academy/lessons/video-progress.ts](../functions/api/academy/lessons/video-progress.ts) |
| `/api/academy/media/*` | HEAD GET | both | public | — | [academy/media/[[path]].ts](../functions/api/academy/media/%5B%5Bpath%5D%5D.ts) |
| `/api/academy/notifications` | GET | both | learner session | `academy_notifications` | [academy/notifications/index.ts](../functions/api/academy/notifications/index.ts) |
| `/api/academy/notifications/mark-read` | POST | both | learner session | `academy_notifications` | [academy/notifications/mark-read.ts](../functions/api/academy/notifications/mark-read.ts) |
| `/api/academy/payments/create-order` | POST | both | learner session | `academy_enrollments`, `academy_courses`, `academy_coupons`, `academy_orders`, `academy_users` | [academy/payments/create-order.ts](../functions/api/academy/payments/create-order.ts) |
| `/api/academy/payments/verify` | POST | both | learner session | `academy_enrollments`, `academy_coupons`, `academy_orders`, `academy_users` | [academy/payments/verify.ts](../functions/api/academy/payments/verify.ts) |
| `/api/academy/peer-reviews` | GET | both | learner session | `academy_assignment_submissions`, `academy_peer_reviews`, `academy_assignments`, `academy_users` | [academy/peer-reviews/index.ts](../functions/api/academy/peer-reviews/index.ts) |
| `/api/academy/peer-reviews/:id` | POST | both | learner session | `academy_peer_reviews` | [academy/peer-reviews/[id].ts](../functions/api/academy/peer-reviews/%5Bid%5D.ts) |
| `/api/academy/preview/lessons/:id` | GET | both | public | `academy_lesson_sections`, `academy_preview_hits`, `academy_courses`, `academy_modules`, `academy_lessons` | [academy/preview/lessons/[id].ts](../functions/api/academy/preview/lessons/%5Bid%5D.ts) |
| `/api/academy/quizzes/:id` | GET POST | both | learner session | `academy_quiz_short_answer_submissions`, `academy_user_certificates`, `academy_quiz_questions`, `academy_quiz_attempts`, `academy_quiz_sessions`, `academy_enrollments`, `academy_courses`, `academy_quizzes`, +2 more | [academy/quizzes/[id].ts](../functions/api/academy/quizzes/%5Bid%5D.ts) |
| `/api/academy/quizzes/:id/start` | POST | both | learner session | `academy_quiz_attempts`, `academy_quiz_sessions`, `academy_enrollments`, `academy_quizzes` | [academy/quizzes/[id]/start.ts](../functions/api/academy/quizzes/%5Bid%5D/start.ts) |
| `/api/academy/referrals/apply-partner` | POST | both | learner session | `academy_users` | [academy/referrals/apply-partner.ts](../functions/api/academy/referrals/apply-partner.ts) |
| `/api/academy/referrals/credits` | GET | both | learner session | `academy_referral_credits` | [academy/referrals/credits.ts](../functions/api/academy/referrals/credits.ts) |
| `/api/academy/referrals/redeem` | GET POST | both | learner session | `academy_credit_redemptions`, `academy_referral_settings`, `academy_users` | [academy/referrals/redeem.ts](../functions/api/academy/referrals/redeem.ts) |
| `/api/academy/referrals/tree` | GET | both | learner session | `academy_enrollments`, `academy_users` | [academy/referrals/tree.ts](../functions/api/academy/referrals/tree.ts) |

## Studio admin API (`/api/admin/...`)

10 routes.

| Route | Methods | Build | Auth | Tables touched | Source |
|---|---|---|---|---|---|
| `/api/admin/audit` | GET | both | admin (Access JWT or service key) | `admin_audit_log` | [admin/audit.ts](../functions/api/admin/audit.ts) |
| `/api/admin/dashboard` | GET | both | admin (Access JWT or service key) | `assessment_submissions`, `enquiry_submissions`, `activity_events`, `user_sessions`, `chat_sessions` | [admin/dashboard.ts](../functions/api/admin/dashboard.ts) |
| `/api/admin/email` | POST GET | both | admin (Access JWT or service key) | `enquiry_submissions`, `email_templates`, `email_audit` | [admin/email.ts](../functions/api/admin/email.ts) |
| `/api/admin/export` | GET | both | admin (Access JWT or service key) | `assessment_submissions`, `enquiry_submissions`, `admin_audit_log`, `user_sessions`, `chat_sessions`, `chat_messages` | [admin/export.ts](../functions/api/admin/export.ts) |
| `/api/admin/me` | GET | both | admin (Access JWT or service key) | — | [admin/me.ts](../functions/api/admin/me.ts) |
| `/api/admin/service-keys` | GET POST DELETE | both | admin (Access JWT or service key) | `service_api_keys` | [admin/service-keys.ts](../functions/api/admin/service-keys.ts) |
| `/api/admin/settings` | GET PATCH | both | admin (Access JWT or service key) | `system_settings` | [admin/settings.ts](../functions/api/admin/settings.ts) |
| `/api/admin/submissions` | GET PATCH | both | admin (Access JWT or service key) | `assessment_submissions`, `enquiry_submissions` | [admin/submissions.ts](../functions/api/admin/submissions.ts) |
| `/api/admin/tracking` | GET | both | admin (Access JWT or service key) | `activity_events`, `user_sessions` | [admin/tracking.ts](../functions/api/admin/tracking.ts) |
| `/api/admin/users` | GET POST PATCH | both | admin (Access JWT or service key) | `admin_users` | [admin/users.ts](../functions/api/admin/users.ts) |

## Studio admin API: academy authoring (`/api/admin/academy/...`) and `/api/academy/admin`

80 routes.

| Route | Methods | Build | Auth | Tables touched | Source |
|---|---|---|---|---|---|
| `/api/academy/admin/users` | GET | both | learner session | `academy_users` | [academy/admin/users.ts](../functions/api/academy/admin/users.ts) |
| `/api/academy/admin/users/:id` | PUT DELETE | both | learner session | `academy_users` | [academy/admin/users/[id].ts](../functions/api/academy/admin/users/%5Bid%5D.ts) |
| `/api/admin/academy/ai-engine` | GET POST | studio | admin (Access JWT or service key) | `academy_ai_engine_state`, `academy_ai_usage_daily`, `academy_video_drafts`, `academy_ai_accounts`, `academy_ai_quota`, `academy_ai_jobs`, `academy_ai_keys` | [admin/academy/ai-engine.ts](../functions/api/admin/academy/ai-engine.ts) |
| `/api/admin/academy/ai-jobs` | GET POST | studio | admin (Access JWT or service key) | `academy_lesson_sections`, `academy_modules`, `academy_lessons`, `academy_ai_jobs` | [admin/academy/ai-jobs.ts](../functions/api/admin/academy/ai-jobs.ts) |
| `/api/admin/academy/ai-jobs/:id` | PATCH | studio | admin (Access JWT or service key) | `academy_lessons`, `academy_ai_jobs` | [admin/academy/ai-jobs/[id].ts](../functions/api/admin/academy/ai-jobs/%5Bid%5D.ts) |
| `/api/admin/academy/ai-jobs/claim` | POST | studio | admin (Access JWT or service key) | `academy_engine_switches`, `academy_ai_jobs` | [admin/academy/ai-jobs/claim.ts](../functions/api/admin/academy/ai-jobs/claim.ts) |
| `/api/admin/academy/ai-quota` | GET POST | studio | admin (Access JWT or service key) | `academy_ai_usage_daily`, `academy_ai_quota` | [admin/academy/ai-quota.ts](../functions/api/admin/academy/ai-quota.ts) |
| `/api/admin/academy/ai-workspaces` | GET POST | studio | admin (Access JWT or service key) | `academy_modal_billing`, `academy_lessons`, `academy_ai_jobs` | [admin/academy/ai-workspaces.ts](../functions/api/admin/academy/ai-workspaces.ts) |
| `/api/admin/academy/assets` | GET POST DELETE | studio | admin (Access JWT or service key) | `academy_assets` | [admin/academy/assets.ts](../functions/api/admin/academy/assets.ts) |
| `/api/admin/academy/assignment-templates` | GET POST DELETE | studio | admin (Access JWT or service key) | `academy_assignment_templates` | [admin/academy/assignment-templates.ts](../functions/api/admin/academy/assignment-templates.ts) |
| `/api/admin/academy/assignments` | GET POST PUT DELETE | studio | admin (Access JWT or service key) | `academy_assignments` | [admin/academy/assignments.ts](../functions/api/admin/academy/assignments.ts) |
| `/api/admin/academy/certificates` | GET | both | admin (Access JWT or service key) | `academy_user_certificates`, `academy_courses`, `academy_users`, `certificates` | [admin/academy/certificates.ts](../functions/api/admin/academy/certificates.ts) |
| `/api/admin/academy/content-feedback` | GET PATCH | studio | admin (Access JWT or service key) | `academy_content_feedback`, `academy_lessons`, `academy_users` | [admin/academy/content-feedback.ts](../functions/api/admin/academy/content-feedback.ts) |
| `/api/admin/academy/coupons` | GET POST PATCH | both | admin (Access JWT or service key) | `academy_coupons` | [admin/academy/coupons.ts](../functions/api/admin/academy/coupons.ts) |
| `/api/admin/academy/course-assets` | GET POST | studio | admin (Access JWT or service key) | `academy_course_assets`, `academy_discovery`, `academy_courses`, `academy_modules`, `academy_lessons` | [admin/academy/course-assets.ts](../functions/api/admin/academy/course-assets.ts) |
| `/api/admin/academy/course-brief` | GET PUT POST | studio | admin (Access JWT or service key) | `academy_discovery_resources`, `academy_lesson_sections`, `academy_course_briefs`, `academy_discovery`, `academy_courses`, `academy_modules`, `academy_lessons` | [admin/academy/course-brief.ts](../functions/api/admin/academy/course-brief.ts) |
| `/api/admin/academy/course-checklist` | GET POST | studio | admin (Access JWT or service key) | `academy_lesson_sections`, `academy_lesson_reviews`, `academy_courses`, `academy_modules`, `academy_lessons` | [admin/academy/course-checklist.ts](../functions/api/admin/academy/course-checklist.ts) |
| `/api/admin/academy/course-memory` | GET POST | studio | admin (Access JWT or service key) | `academy_content_feedback`, `academy_course_rules`, `academy_lessons` | [admin/academy/course-memory.ts](../functions/api/admin/academy/course-memory.ts) |
| `/api/admin/academy/course-prerequisites` | GET POST DELETE | studio | admin (Access JWT or service key) | `academy_course_prerequisites`, `academy_courses` | [admin/academy/course-prerequisites.ts](../functions/api/admin/academy/course-prerequisites.ts) |
| `/api/admin/academy/course-preview` | GET POST | both | admin (Access JWT or service key) | `academy_lesson_sections`, `academy_courses`, `academy_modules`, `academy_lessons` | [admin/academy/course-preview.ts](../functions/api/admin/academy/course-preview.ts) |
| `/api/admin/academy/courses` | GET PUT | school (variant) | admin (Access JWT or service key) | `academy_notifications`, `academy_enrollments`, `academy_courses`, `academy_users` | [admin/academy/courses.school.ts](../functions/api/admin/academy/courses.school.ts) |
| `/api/admin/academy/courses` | GET POST PUT | studio | admin (Access JWT or service key) | `academy_notifications`, `academy_enrollments`, `academy_courses`, `academy_users` | [admin/academy/courses.ts](../functions/api/admin/academy/courses.ts) |
| `/api/admin/academy/courses/:id/duplicate` | POST | studio | admin (Access JWT or service key) | `academy_lesson_sections`, `academy_quiz_questions`, `academy_assignments`, `academy_courses`, `academy_modules`, `academy_lessons`, `academy_quizzes` | [admin/academy/courses/[id]/duplicate.ts](../functions/api/admin/academy/courses/%5Bid%5D/duplicate.ts) |
| `/api/admin/academy/courses/:id/import-zip` | POST | studio | admin (Access JWT or service key) | `academy_lesson_sections`, `academy_quiz_questions`, `academy_assignments`, `academy_courses`, `academy_modules`, `academy_lessons`, `academy_quizzes`, `academy_assets` | [admin/academy/courses/[id]/import-zip.ts](../functions/api/admin/academy/courses/%5Bid%5D/import-zip.ts) |
| `/api/admin/academy/courses/:id/structure` | GET | studio | admin (Access JWT or service key) | `academy_lesson_sections`, `academy_courses`, `academy_modules`, `academy_lessons` | [admin/academy/courses/[id]/structure.ts](../functions/api/admin/academy/courses/%5Bid%5D/structure.ts) |
| `/api/admin/academy/discovery` | GET POST PUT DELETE | studio | admin (Access JWT or service key) | `academy_discovery_resources`, `academy_lesson_sections`, `academy_course_briefs`, `academy_discovery`, `academy_courses`, `academy_modules`, `academy_lessons` | [admin/academy/discovery.ts](../functions/api/admin/academy/discovery.ts) |
| `/api/admin/academy/discovery-agent` | POST | studio | admin (Access JWT or service key) | `academy_discovery_resources`, `academy_discovery` | [admin/academy/discovery-agent.ts](../functions/api/admin/academy/discovery-agent.ts) |
| `/api/admin/academy/discovery-draft` | GET POST | studio | admin (Access JWT or service key) | `academy_discovery_resources`, `academy_discovery`, `academy_ai_jobs` | [admin/academy/discovery-draft.ts](../functions/api/admin/academy/discovery-draft.ts) |
| `/api/admin/academy/discovery-resources` | GET POST PATCH DELETE | studio | admin (Access JWT or service key) | `academy_discovery_resources`, `academy_discovery` | [admin/academy/discovery-resources.ts](../functions/api/admin/academy/discovery-resources.ts) |
| `/api/admin/academy/discovery-template` | GET POST | studio | admin (Access JWT or service key) | `academy_template_sections`, `academy_discovery_extras`, `academy_discovery` | [admin/academy/discovery-template.ts](../functions/api/admin/academy/discovery-template.ts) |
| `/api/admin/academy/discovery-zip` | GET POST | studio | admin (Access JWT or service key) | `academy_discovery_resources`, `academy_discovery` | [admin/academy/discovery-zip.ts](../functions/api/admin/academy/discovery-zip.ts) |
| `/api/admin/academy/failures` | GET POST | studio | admin (Access JWT or service key) | `academy_lesson_sections`, `academy_engine_events`, `academy_video_drafts`, `academy_admin_seen`, `academy_modules`, `academy_lessons`, `academy_ai_jobs` | [admin/academy/failures.ts](../functions/api/admin/academy/failures.ts) |
| `/api/admin/academy/job-queue` | GET POST | studio | admin (Access JWT or service key; a service key can only list and offer) | `academy_ai_jobs`, `academy_job_proposals`, `academy_video_drafts`, `academy_engine_switches`, `admin_audit_log` | [admin/academy/job-queue.ts](../functions/api/admin/academy/job-queue.ts) |
| `/api/admin/academy/gemini-beautify` | POST | studio | admin (Access JWT or service key) | — | [admin/academy/gemini-beautify.ts](../functions/api/admin/academy/gemini-beautify.ts) |
| `/api/admin/academy/gemini-check` | POST | studio | admin (Access JWT or service key) | — | [admin/academy/gemini-check.ts](../functions/api/admin/academy/gemini-check.ts) |
| `/api/admin/academy/gemini-generate` | POST | studio | admin (Access JWT or service key) | — | [admin/academy/gemini-generate.ts](../functions/api/admin/academy/gemini-generate.ts) |
| `/api/admin/academy/gemini-generate-course` | POST | studio | admin (Access JWT or service key) | — | [admin/academy/gemini-generate-course.ts](../functions/api/admin/academy/gemini-generate-course.ts) |
| `/api/admin/academy/gemini-models` | GET | studio | admin (Access JWT or service key) | — | [admin/academy/gemini-models.ts](../functions/api/admin/academy/gemini-models.ts) |
| `/api/admin/academy/goal-coverage` | GET POST | studio | admin (Access JWT or service key) | `academy_question_goals` | [admin/academy/goal-coverage.ts](../functions/api/admin/academy/goal-coverage.ts) |
| `/api/admin/academy/grading` | GET POST | both | admin (Access JWT or service key) | `academy_quiz_short_answer_submissions`, `academy_assignment_submissions`, `academy_quiz_questions`, `academy_quiz_attempts`, `academy_assignments`, `academy_quizzes`, `academy_users` | [admin/academy/grading.ts](../functions/api/admin/academy/grading.ts) |
| `/api/admin/academy/improve-prompt` | POST | studio | admin (Access JWT or service key) | — | [admin/academy/improve-prompt.ts](../functions/api/admin/academy/improve-prompt.ts) |
| `/api/admin/academy/instructor-applications` | GET POST | studio | admin (Access JWT or service key) | `academy_enrollments`, `academy_courses`, `academy_users` | [admin/academy/instructor-applications.ts](../functions/api/admin/academy/instructor-applications.ts) |
| `/api/admin/academy/learner-stats` | GET | both | admin (Access JWT or service key) | `academy_lesson_progress`, `academy_lesson_sections`, `academy_quiz_questions`, `academy_video_progress`, `academy_quiz_attempts`, `academy_enrollments`, `academy_courses`, `academy_modules`, +2 more | [admin/academy/learner-stats.ts](../functions/api/admin/academy/learner-stats.ts) |
| `/api/admin/academy/learning-paths` | GET POST PUT DELETE | studio | admin (Access JWT or service key) | `academy_learning_path_courses`, `academy_learning_paths`, `academy_courses` | [admin/academy/learning-paths.ts](../functions/api/admin/academy/learning-paths.ts) |
| `/api/admin/academy/lesson-ai-edit` | POST | studio | admin (Access JWT or service key) | — | [admin/academy/lesson-ai-edit.ts](../functions/api/admin/academy/lesson-ai-edit.ts) |
| `/api/admin/academy/lesson-board` | GET | studio | admin (Access JWT or service key) | `academy_content_feedback`, `academy_lesson_sections`, `academy_video_drafts`, `academy_discovery`, `academy_modules`, `academy_lessons`, `academy_stale` | [admin/academy/lesson-board.ts](../functions/api/admin/academy/lesson-board.ts) |
| `/api/admin/academy/lesson-presence` | POST DELETE | studio | admin (Access JWT or service key) | `academy_edit_presence`, `admin_users` | [admin/academy/lesson-presence.ts](../functions/api/admin/academy/lesson-presence.ts) |
| `/api/admin/academy/lesson-record` | GET | studio | admin (Access JWT or service key) | `academy_discovery` | [admin/academy/lesson-record.ts](../functions/api/admin/academy/lesson-record.ts) |
| `/api/admin/academy/lesson-restructure` | POST | studio | admin (Access JWT or service key) | `academy_lesson_knowledge_checks`, `academy_exercise_progress`, `academy_content_feedback`, `academy_lesson_progress`, `academy_lesson_sections`, `academy_video_progress`, `academy_video_locales`, `academy_lesson_notes`, +7 more | [admin/academy/lesson-restructure.ts](../functions/api/admin/academy/lesson-restructure.ts) |
| `/api/admin/academy/lesson-reviews` | GET POST | studio | admin (Access JWT or service key) | `academy_lesson_sections`, `academy_lesson_reviews`, `academy_modules`, `academy_lessons` | [admin/academy/lesson-reviews.ts](../functions/api/admin/academy/lesson-reviews.ts) |
| `/api/admin/academy/lesson-sources` | GET POST | studio | admin (Access JWT or service key) | `academy_lesson_sections`, `academy_vendor_versions`, `academy_lesson_sources`, `academy_modules`, `academy_lessons` | [admin/academy/lesson-sources.ts](../functions/api/admin/academy/lesson-sources.ts) |
| `/api/admin/academy/lesson-timeline` | GET | studio | admin (Access JWT or service key) | — | [admin/academy/lesson-timeline.ts](../functions/api/admin/academy/lesson-timeline.ts) |
| `/api/admin/academy/lesson-versions` | GET POST | studio | admin (Access JWT or service key) | `academy_lesson_sections`, `academy_lesson_versions` | [admin/academy/lesson-versions.ts](../functions/api/admin/academy/lesson-versions.ts) |
| `/api/admin/academy/lesson-videos` | PATCH POST | studio | admin (Access JWT or service key) | `academy_lesson_sections`, `academy_lessons` | [admin/academy/lesson-videos.ts](../functions/api/admin/academy/lesson-videos.ts) |
| `/api/admin/academy/lessons` | GET POST PUT DELETE | studio | admin (Access JWT or service key) | `academy_lessons` | [admin/academy/lessons.ts](../functions/api/admin/academy/lessons.ts) |
| `/api/admin/academy/lessons/:id/sections` | PUT | studio | admin (Access JWT or service key) | `academy_lesson_sections`, `academy_lesson_versions` | [admin/academy/lessons/[id]/sections.ts](../functions/api/admin/academy/lessons/%5Bid%5D/sections.ts) |
| `/api/admin/academy/modules` | GET POST PUT DELETE | studio | admin (Access JWT or service key) | `academy_modules` | [admin/academy/modules.ts](../functions/api/admin/academy/modules.ts) |
| `/api/admin/academy/notifications` | POST | both | admin (Access JWT or service key) | `academy_notifications`, `academy_enrollments`, `academy_courses`, `academy_users` | [admin/academy/notifications.ts](../functions/api/admin/academy/notifications.ts) |
| `/api/admin/academy/partners` | GET POST | both | admin (Access JWT or service key) | `academy_users` | [admin/academy/partners.ts](../functions/api/admin/academy/partners.ts) |
| `/api/admin/academy/peer-reviews` | GET POST DELETE | both | admin (Access JWT or service key) | `academy_peer_reviews`, `academy_users` | [admin/academy/peer-reviews.ts](../functions/api/admin/academy/peer-reviews.ts) |
| `/api/admin/academy/plan-changes` | GET POST | studio | admin (Access JWT or service key) | `academy_plan_changes`, `academy_discovery`, `academy_plan_log`, `academy_lessons`, `academy_stale` | [admin/academy/plan-changes.ts](../functions/api/admin/academy/plan-changes.ts) |
| `/api/admin/academy/plan-templates` | GET POST | studio | admin (Access JWT or service key) | `academy_plan_templates`, `academy_discovery` | [admin/academy/plan-templates.ts](../functions/api/admin/academy/plan-templates.ts) |
| `/api/admin/academy/publish` | GET POST | studio | admin (Access JWT or service key) | `academy_publish_packages`, `academy_discovery_extras`, `academy_lesson_sections`, `academy_course_assets`, `academy_plan_changes`, `academy_discovery`, `academy_modules`, `academy_lessons`, +1 more | [admin/academy/publish.ts](../functions/api/admin/academy/publish.ts) |
| `/api/admin/academy/publish-intake` | POST GET | school | admin (Access JWT or service key) | `academy_publish_packages` | [admin/academy/publish-intake.ts](../functions/api/admin/academy/publish-intake.ts) |
| `/api/admin/academy/publish-intake-media` | PUT | school | admin (Access JWT or service key) | `academy_publish_packages` | [admin/academy/publish-intake-media.ts](../functions/api/admin/academy/publish-intake-media.ts) |
| `/api/admin/academy/publish-review` | GET POST | school | admin (Access JWT or service key) | `academy_publish_packages` | [admin/academy/publish-review.ts](../functions/api/admin/academy/publish-review.ts) |
| `/api/admin/academy/quiz-ai-edit` | POST | studio | admin (Access JWT or service key) | `academy_quiz_questions` | [admin/academy/quiz-ai-edit.ts](../functions/api/admin/academy/quiz-ai-edit.ts) |
| `/api/admin/academy/quiz-questions` | POST PUT DELETE | studio | admin (Access JWT or service key) | `academy_quiz_questions` | [admin/academy/quiz-questions.ts](../functions/api/admin/academy/quiz-questions.ts) |
| `/api/admin/academy/quiz-templates` | GET POST DELETE | studio | admin (Access JWT or service key) | `academy_quiz_templates` | [admin/academy/quiz-templates.ts](../functions/api/admin/academy/quiz-templates.ts) |
| `/api/admin/academy/quizzes` | GET POST PUT DELETE | studio | admin (Access JWT or service key) | `academy_quiz_questions`, `academy_quizzes` | [admin/academy/quizzes.ts](../functions/api/admin/academy/quizzes.ts) |
| `/api/admin/academy/redemptions` | GET POST | both | admin (Access JWT or service key) | `academy_credit_redemptions`, `academy_users` | [admin/academy/redemptions.ts](../functions/api/admin/academy/redemptions.ts) |
| `/api/admin/academy/referral-settings` | GET PUT | both | admin (Access JWT or service key) | `academy_referral_settings` | [admin/academy/referral-settings.ts](../functions/api/admin/academy/referral-settings.ts) |
| `/api/admin/academy/sections` | POST PUT DELETE | studio | admin (Access JWT or service key) | `academy_lesson_sections` | [admin/academy/sections.ts](../functions/api/admin/academy/sections.ts) |
| `/api/admin/academy/stream-upload` | POST | studio | admin (Access JWT or service key) | — | [admin/academy/stream-upload.ts](../functions/api/admin/academy/stream-upload.ts) |
| `/api/admin/academy/students` | GET POST | both | admin (Access JWT or service key) | `academy_users` | [admin/academy/students.ts](../functions/api/admin/academy/students.ts) |
| `/api/admin/academy/upload` | POST | studio | admin (Access JWT or service key) | — | [admin/academy/upload.ts](../functions/api/admin/academy/upload.ts) |
| `/api/admin/academy/video-buttons` | GET POST | studio | admin (Access JWT or service key) | `academy_video_button_suggestions`, `academy_lesson_sections`, `academy_assignments`, `academy_modules`, `academy_lessons`, `academy_quizzes` | [admin/academy/video-buttons.ts](../functions/api/admin/academy/video-buttons.ts) |
| `/api/admin/academy/video-captions` | POST | studio | admin (Access JWT or service key) | `academy_lesson_sections`, `academy_modules`, `academy_lessons` | [admin/academy/video-captions.ts](../functions/api/admin/academy/video-captions.ts) |
| `/api/admin/academy/video-drafts` | GET POST PATCH | studio | admin (Access JWT or service key) | `academy_content_feedback`, `academy_lesson_sections`, `academy_course_briefs`, `academy_video_drafts`, `academy_rejections`, `academy_discovery`, `academy_modules`, `academy_lessons`, +1 more | [admin/academy/video-drafts.ts](../functions/api/admin/academy/video-drafts.ts) |
| `/api/admin/academy/video-locales` | GET POST PATCH | studio | admin (Access JWT or service key) | `academy_lesson_sections`, `academy_video_locales`, `academy_video_drafts`, `academy_modules`, `academy_lessons`, `academy_ai_jobs` | [admin/academy/video-locales.ts](../functions/api/admin/academy/video-locales.ts) |
| `/api/admin/academy/video-voice` | GET POST | studio | admin (Access JWT or service key) | `academy_course_voice`, `academy_courses` | [admin/academy/video-voice.ts](../functions/api/admin/academy/video-voice.ts) |

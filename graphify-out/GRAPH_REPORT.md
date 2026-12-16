# Graph Report - engine-course-rules-2b0640  (2026-12-16)

## Corpus Check
- 767 files · ~700,674 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 30 file(s) not represented in the graph (top: (none) 12, .ttf 7, .stackdump 3)

## Summary
- 5434 nodes · 15420 edges · 215 communities (179 shown, 36 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 81 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `eb8cf42f`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- ai-workspaces.ts
- prune
- Courses.tsx
- notes.ts
- App.tsx
- corsOptionsResponse
- mcp-server/package.json
- NotFound.tsx
- _exercises.ts
- dependencies
- errorResponse
- register.ts
- package.json
- repair.mjs
- academy/grading.ts
- errorResponse
- 0003_academy_schema.sql
- 0001_initial_schema.sql
- CurriculumBuilder.tsx
- corsOptionsResponse
- discovery.test.mjs
- progress.ts
- DiscoveryWorkspacePage.tsx
- AdminLayout.tsx
- InstructorCourseBuilder.tsx
- CourseWizardPage.tsx
- compilerOptions
- Env
- import-zip.ts
- compilerOptions
- academy_users
- academy_lessons
- adminFetch
- vitest
- modal_app.py
- 0026_learning_paths.sql
- scripts
- engineApi.ts
- service-keys.ts
- ai-engine.ts
- assess.ts
- write-chunked.mjs
- LessonPath.tsx
- academy_audit_log
- academy_discussions
- motion
- InteractiveVideoPlayer.tsx
- gemini-generate.ts
- render.mjs
- _quizEdit.ts
- academy_orders
- VideoAiEditPanel.tsx
- ai.mjs
- lucide-react
- enquiry.ts
- subscribe.ts
- track.ts
- 0007_lms_expanded.sql
- 0019_course_builder_modules.sql
- lesson-to-script.mjs
- CoursePlayer.tsx
- server.mjs
- _planChange.ts
- [[path]].ts
- tawkto.ts
- academy_quiz_sessions
- academy_notifications
- academy_refresh_tokens
- academy_quiz_short_answer_submissions
- ai-quota.ts
- scene.test.mjs
- ApiError
- 0027_service_api_keys.sql
- failures.ts
- video/scene.mjs
- 0002_subscribers.sql
- 0028_instructor_and_referral_v2.sql
- web
- videoWorkflowApi.ts
- react
- DiscussionPanel.tsx
- oracle-runner/package.json
- ai-jobs.ts
- voice-demo.mjs
- prerender.mjs
- ModalTab.tsx
- video-edit.mjs
- _courseChecklist.ts
- sfx.mjs
- robot.mjs
- scripts/batch.mjs
- courseMemoryEndpoint.test.ts
- video-locales.ts
- CORS_HEADERS
- _discovery.ts
- _videoWorkflow.ts
- classroom.py
- LessonReader.tsx
- discovery-resources.ts
- 0030_ai_jobs.sql
- 0031_video_progress.sql
- 0032_ai_usage.sql
- stage/cards.mjs
- _publishFlow.ts
- stage.mjs
- modal
- lesson-restructure.ts
- studio_tts.py
- studio3d/cards.mjs
- build_page.py
- course-rules.test.mjs
- read
- 0033_ai_quota.sql
- compose.mjs
- discoveryApi.ts
- targets.mjs
- exercise-progress.ts
- ref_node_fs
- 0034_lesson_reviews_versions.sql
- QuizRunner.tsx
- 0035_exercise_progress.sql
- readingPrefs.ts
- render.py
- VideoQuestionsEditor.tsx
- voice_lab.py
- 0037_video_workflow.sql
- course-assets.ts
- paper.test.mjs
- manifest.json
- captions.mjs
- CourseBuilderPage.tsx
- newLesson
- 0038_course_discovery.sql
- make-video.mjs
- download/[credentialId].ts
- server.ts
- _interactiveVideo.ts
- handler.ts
- i18n.ts
- 0040_ai_engine_console.sql
- tools/structure.ts
- src/server.ts
- 0041_ai_key_vault.sql
- locale.mjs
- video-drafts.ts
- tool.ts
- TawkWidget.tsx
- voice.mjs
- provider-bench.mjs
- PublishTab.tsx
- run.mjs
- reviewpass.test.mjs
- steps
- admin/middleware.ts
- _publishPackage.ts
- _plan.ts
- publish.ts
- mcp-remote/package.json
- _scriptEdit.ts
- planPanel.test.tsx
- _legalSafety.ts
- plan.ts
- course-checklist.ts
- publishEndToEnd.test.ts
- assets.ts
- academy/lessons.ts
- paper.mjs
- label.mjs
- _aiBudget.ts
- lesson-ai-edit.ts
- compilerOptions
- test-live.mjs
- steps
- AcademyClient
- queue.test.mjs
- vite.config.ts
- ref_node_child_process
- modal_billing.py
- deploy
- voice_check.py
- 0044_plan_changes.sql
- timeline.mjs
- deploy-modal.yml
- 0046_publish.sql
- schemas.ts
- 0045_course_memory.sql
- 0048_engine_switches.sql
- modal-workspaces.mjs
- cloudflareWorkers.ts
- test
- env
- jobs
- on
- 0043_video_locales.sql
- 0049_overrides.sql
- env
- 0050_modal_workspaces.sql
- 0051_modal_billing.sql
- _account_name
- _deployed_at
- zod@^4.4.3

## God Nodes (most connected - your core abstractions)
1. `verifyAdminRequest()` - 237 edges
2. `corsResponse()` - 231 edges
3. `errorResponse()` - 225 edges
4. `hasPermission()` - 196 edges
5. `corsOptionsResponse()` - 157 edges
6. `logAdminAction()` - 150 edges
7. `react` - 149 edges
8. `errorResponse()` - 138 edges
9. `lucide-react` - 131 edges
10. `verifyAcademyUser()` - 129 edges

## Surprising Connections (you probably didn't know these)
- `Props` --references--> `DiscoveryDoc`  [EXTRACTED]
  src/admin/components/discovery/BriefUpload.tsx → functions/api/admin/academy/_discovery.ts
- `base()` --calls--> `emptyDoc()`  [EXTRACTED]
  src/test/discoveryDraftApply.test.ts → functions/api/admin/academy/_discovery.ts
- `session()` --calls--> `readiness()`  [EXTRACTED]
  src/test/discoveryScreens.test.tsx → functions/api/admin/academy/_discovery.ts
- `QuizAiPanel()` --indirect_call--> `toQuizQ()`  [INFERRED]
  src/admin/components/builder/QuizAiPanel.tsx → functions/api/admin/academy/_quizEdit.ts
- `put()` --calls--> `onRequestPut()`  [EXTRACTED]
  src/test/connectorPlanProposals.test.ts → functions/api/admin/academy/discovery.ts

## Import Cycles
- None detected.

## Communities (215 total, 36 thin omitted)

### Community 0 - "ai-workspaces.ts"
Cohesion: 0.08
Nodes (61): Env, loadBillings(), onRequestGet(), onRequestPost(), baseOf(), classifyProbe(), FREE_CREDIT_DEFAULT, freeCredit() (+53 more)

### Community 1 - "prune"
Cohesion: 0.21
Nodes (4): prune(), _size(), PruneTest, scene()

### Community 2 - "Courses.tsx"
Cohesion: 0.06
Nodes (60): @headlessui/react, react-helmet-async, academyAPI, API_BASE, APIError, fetchAPI(), AuthDialogApi, AuthDialogContext (+52 more)

### Community 3 - "notes.ts"
Cohesion: 0.50
Nodes (3): onRequestGet(), onRequestOptions(), onRequestPost()

### Community 4 - "App.tsx"
Cohesion: 0.08
Nodes (40): AuthDialogProvider(), AcademyProvider(), AcademyHomeComponent, AdminAppComponent, App(), AppLayout(), BARE_LAYOUT_ROUTES, CertificationsComponent (+32 more)

### Community 5 - "corsOptionsResponse"
Cohesion: 0.04
Nodes (46): onRequestOptions(), onRequestOptions(), onRequestOptions(), Env, onRequestGet(), onRequestOptions(), onRequestOptions(), Env (+38 more)

### Community 6 - "mcp-server/package.json"
Cohesion: 0.10
Nodes (22): bin, spotclm-academy-mcp, dependencies, @modelcontextprotocol/sdk@^1.12.0, zod@^3.23.8, description, devDependencies, @types/node@^20.14.0 (+14 more)

### Community 7 - "NotFound.tsx"
Cohesion: 0.08
Nodes (45): AssessmentTool(), AssessmentToolProps, Button(), ButtonProps, Size, sizes, Variant, variants (+37 more)

### Community 8 - "_exercises.ts"
Cohesion: 0.05
Nodes (71): addDays(), Base, calcDiscount(), calcRenewal(), choiceLetter(), clamp(), CLOSING_SOON_DAYS, DiscountResult (+63 more)

### Community 9 - "dependencies"
Cohesion: 0.05
Nodes (42): dependencies, bcryptjs@^3.0.3, canvas-confetti@^1.9.4, dompurify@^3.4.11, @headlessui/react@^2.2.10, @hookform/resolvers@^5.4.0, jose@^6.2.3, jszip@^3.10.1 (+34 more)

### Community 10 - "errorResponse"
Cohesion: 0.10
Nodes (58): onRequestPost(), onRequestGet(), onRequestPost(), corsResponse(), errorResponse(), requireRole(), verifyAcademyUser(), onRequestGet() (+50 more)

### Community 11 - "register.ts"
Cohesion: 0.11
Nodes (27): onRequestOptions(), onRequestPost(), handleFailedLogin(), onRequestOptions(), onRequestPost(), onRequestGet(), onRequestOptions(), onRequestPatch() (+19 more)

### Community 12 - "package.json"
Cohesion: 0.07
Nodes (41): devDependencies, autoprefixer@^10.4.21, @cloudflare/workers-types@^4.20260629.1, esbuild@^0.25.0, jsdom@^29.1.1, @playwright/test@^1.61.1, tailwindcss@^4.1.14, @testing-library/jest-dom@^6.9.1 (+33 more)

### Community 13 - "repair.mjs"
Cohesion: 0.07
Nodes (55): auditScript(), keyTerms(), onScreen(), REPEATS_WELCOME, screenText(), SHOW_NAMES, SKIP_ACRONYMS, stem() (+47 more)

### Community 14 - "academy/grading.ts"
Cohesion: 0.40
Nodes (5): Env, onRequestGet(), onRequestOptions(), onRequestPost(), recomputeQuizAttemptScore()

### Community 15 - "errorResponse"
Cohesion: 0.05
Nodes (125): j(), onRequestGet(), parseJob(), Env, onRequestDelete(), onRequestGet(), onRequestPost(), onRequestPut() (+117 more)

### Community 16 - "0003_academy_schema.sql"
Cohesion: 0.14
Nodes (24): academy_courses, academy_credit_redemptions, academy_enrollments, academy_modules, academy_payments, academy_quiz_attempts, academy_quiz_questions, academy_quizzes (+16 more)

### Community 17 - "0001_initial_schema.sql"
Cohesion: 0.12
Nodes (22): activity_events, admin_audit_log, admin_users, assessment_submissions, chat_messages, chat_sessions, email_audit, email_templates (+14 more)

### Community 18 - "CurriculumBuilder.tsx"
Cohesion: 0.09
Nodes (32): CourseVideosBar(), DraftLite, LessonLite, lessonsNeedingVideo(), MIN_TEXT, ModuleLite, Row, summarise() (+24 more)

### Community 19 - "corsOptionsResponse"
Cohesion: 0.05
Nodes (48): GeneratedQuestion, onRequestOptions(), onRequestOptions(), onRequestOptions(), onRequestPost(), onRequestOptions(), onRequestPost(), AcademyContext (+40 more)

### Community 20 - "discovery.test.mjs"
Cohesion: 0.05
Nodes (88): analyzeResource(), arr(), CHUNK_CHARS, cleanPiece(), dedupe(), fnv(), line(), MAX_CHUNKS (+80 more)

### Community 21 - "progress.ts"
Cohesion: 0.18
Nodes (20): awardBadge(), awardPoints(), BADGE_SLUGS, onCertificateIssued(), onCourseCompleted(), onLessonCompleted(), onQuizPassed(), POINTS (+12 more)

### Community 22 - "DiscoveryWorkspacePage.tsx"
Cohesion: 0.06
Nodes (83): DiscoveryDoc, LIMITS, sourceProblems(), PlanCompare, PullResult, SyncResult, ApplyResult, AgentStore (+75 more)

### Community 23 - "AdminLayout.tsx"
Cohesion: 0.14
Nodes (17): academyNavItems, AdminLayout(), navItems, PermissionGate(), RoleGate(), AdminAuthContext, AdminAuthProvider(), AdminAuthValue (+9 more)

### Community 24 - "InstructorCourseBuilder.tsx"
Cohesion: 0.13
Nodes (17): react-router-dom, instructorAPI, getSessionId(), useTracking(), Block, BlockType, Course, InstructorAssignmentBlock() (+9 more)

### Community 25 - "CourseWizardPage.tsx"
Cohesion: 0.07
Nodes (50): CloudCourseBuild(), CourseJob, KIND, mins(), RecentBuilds(), BriefFields, BriefStrength, briefStrength() (+42 more)

### Community 26 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, allowImportingTsExtensions, allowJs, experimentalDecorators, isolatedModules, jsx, lib, module (+8 more)

### Community 27 - "Env"
Cohesion: 0.19
Nodes (12): onRequestDelete(), onRequestOptions(), onRequestPut(), Env, onRequestGet(), onRequestOptions(), onRequestOptions(), onRequestPost() (+4 more)

### Community 28 - "import-zip.ts"
Cohesion: 0.22
Nodes (10): CONTENT_TYPES, Env, extOf(), IMAGE_EXT, onRequestOptions(), onRequestPost(), parsePrefixed(), PendingSection (+2 more)

### Community 29 - "compilerOptions"
Cohesion: 0.15
Nodes (12): compilerOptions, declaration, esModuleInterop, module, moduleResolution, outDir, resolveJsonModule, rootDir (+4 more)

### Community 30 - "academy_users"
Cohesion: 0.21
Nodes (11): academy_users, idx_academy_users_email, idx_academy_users_referral_code, idx_academy_users_referred_by, idx_academy_users_role, academy_course_reviews, idx_reviews_course, academy_badges (+3 more)

### Community 31 - "academy_lessons"
Cohesion: 0.26
Nodes (11): academy_lesson_progress, academy_lessons, idx_lessons_module, academy_lesson_knowledge_check_responses, academy_lesson_knowledge_checks, academy_lesson_notes, academy_user_preferences, idx_check_responses_user (+3 more)

### Community 32 - "adminFetch"
Cohesion: 0.06
Nodes (68): FailureItem, Summary, AiStudioTab(), GeneratedQuestion, LessonOption, Mode, Module, AiTextChange() (+60 more)

### Community 33 - "vitest"
Cohesion: 0.05
Nodes (52): Board, BoardCounts, BoardRow, buildBoard(), clip(), FilterKey, filterRows(), nextStep() (+44 more)

### Community 34 - "modal_app.py"
Cohesion: 0.07
Nodes (24): build_from_script(), _build_from_script(), build_lesson(), _build_stage(), build_stage_from_script(), step(), _claimable_types(), _deploy_sha() (+16 more)

### Community 35 - "0026_learning_paths.sql"
Cohesion: 0.36
Nodes (8): academy_course_prerequisites, academy_learning_path_courses, academy_learning_paths, academy_peer_reviews, idx_lp_courses_path, idx_peer_reviews_reviewer, idx_peer_reviews_submission, idx_prereqs_course

### Community 36 - "scripts"
Cohesion: 0.17
Nodes (12): scripts, build, build:pages, check:split, clean, deploy:dev, deploy:prod, dev (+4 more)

### Community 37 - "engineApi.ts"
Cohesion: 0.08
Nodes (41): AccountCapacity, AccountInput, AccountRow, Capacity, daysToClear(), EntryReport, GPUS_PER_VIDEO, LESSON (+33 more)

### Community 38 - "service-keys.ts"
Cohesion: 0.32
Nodes (7): Env, generateApiKey(), hashApiKey(), onRequestDelete(), onRequestGet(), onRequestOptions(), onRequestPost()

### Community 39 - "ai-engine.ts"
Cohesion: 0.09
Nodes (45): CHECK_JOB, day(), Env, isService(), j(), onRequestGet(), onRequestPost(), budgetState() (+37 more)

### Community 40 - "assess.ts"
Cohesion: 0.29
Nodes (6): CORS, Env, generateLocalMockAssessment(), onRequestPost(), @google/genai@^2.4.0, @google/genai

### Community 41 - "write-chunked.mjs"
Cohesion: 0.05
Nodes (79): thinkingFor(), reviewDraftJob(), applyScene(), courseRulesBlock(), lengthScale(), scaleWords(), rulesBlock(), aggregatePanel() (+71 more)

### Community 42 - "LessonPath.tsx"
Cohesion: 0.26
Nodes (11): activeStepAt(), buildPath(), doneCount(), PathInput, PathStep, STEP_LABEL, StepId, StepState (+3 more)

### Community 43 - "academy_audit_log"
Cohesion: 0.29
Nodes (6): academy_audit_log, idx_audit_action, idx_audit_actor, idx_audit_created_at, idx_courses_published, idx_users_created_at

### Community 44 - "academy_discussions"
Cohesion: 0.31
Nodes (6): academy_discussions, idx_discussions_course, idx_discussions_lesson, academy_discussion_upvotes, idx_discussion_upvotes_discussion, idx_discussions_lesson_time

### Community 45 - "motion"
Cohesion: 0.07
Nodes (21): sonner@^2.0.7, motion, react-dom, sonner, ActivityFeed(), Event, eventConfig, timeAgo() (+13 more)

### Community 46 - "InteractiveVideoPlayer.tsx"
Cohesion: 0.07
Nodes (48): IndooFace(), InteractiveVideoPlayer(), Props, SHORTCUTS, Side, SkipIcon(), useChirp(), captionAt() (+40 more)

### Community 47 - "gemini-generate.ts"
Cohesion: 0.40
Nodes (5): buildPrompt(), Env, Mode, onRequestOptions(), onRequestPost()

### Community 48 - "render.mjs"
Cohesion: 0.13
Nodes (23): args, opts, scriptPath, { timeline }, { item, opts }, [itemPath, cacheRoot], buildVideo(), ff() (+15 more)

### Community 49 - "_quizEdit.ts"
Cohesion: 0.06
Nodes (48): AiEnv, gemini(), GEMINI_MODELS, Messages, runAi(), takeSlot(), Env, Env (+40 more)

### Community 50 - "academy_orders"
Cohesion: 0.60
Nodes (5): academy_coupons, academy_orders, idx_coupons_code, idx_orders_provider_id, idx_orders_user

### Community 51 - "VideoAiEditPanel.tsx"
Cohesion: 0.31
Nodes (7): Field(), isWelcome(), Props, Scene, Script, setIn(), VideoScenesEditor()

### Community 52 - "ai.mjs"
Cohesion: 0.03
Nodes (111): args, est, probe, accountsFor(), adapters, addUsage(), AiError, attempt() (+103 more)

### Community 53 - "lucide-react"
Cohesion: 0.09
Nodes (29): ACADEMY_CERTIFICATIONS, ACADEMY_COURSES, Certification, Course, CertificateSheet(), Props, LIFECYCLE_STOPS, LifecycleLine() (+21 more)

### Community 57 - "0007_lms_expanded.sql"
Cohesion: 0.60
Nodes (4): academy_assignment_submissions, academy_assignments, academy_certificates, idx_cert_number

### Community 58 - "0019_course_builder_modules.sql"
Cohesion: 0.60
Nodes (4): academy_assets, academy_lesson_sections, idx_assets_instructor, idx_sections_lesson

### Community 59 - "lesson-to-script.mjs"
Cohesion: 0.03
Nodes (95): candidates, dir, kept, labelled, latest, picked, unique, all (+87 more)

### Community 60 - "CoursePlayer.tsx"
Cohesion: 0.07
Nodes (60): parseExercise(), parseVideoContent(), Blocker, BlockerKind, canCompleteLesson(), firstOpenLesson(), isMandatory(), json() (+52 more)

### Community 61 - "server.mjs"
Cohesion: 0.09
Nodes (39): ACADEMY_BASE, academyConfigured(), body(), CACHE, createProject(), genJobs, HERE, jobs (+31 more)

### Community 62 - "_planChange.ts"
Cohesion: 0.09
Nodes (42): Env, onRequestGet(), onRequestPost(), SOURCES, AffectedLesson, Affects, affectsOf(), applyChanges() (+34 more)

### Community 63 - "[[path]].ts"
Cohesion: 0.67
Nodes (3): Env, onRequestGet(), onRequestHead()

### Community 65 - "academy_quiz_sessions"
Cohesion: 0.83
Nodes (3): academy_quiz_sessions, idx_quiz_sessions_expires, idx_quiz_sessions_user_quiz

### Community 66 - "academy_notifications"
Cohesion: 0.83
Nodes (3): academy_notifications, idx_notifications_is_read, idx_notifications_user_id

### Community 67 - "academy_refresh_tokens"
Cohesion: 0.83
Nodes (3): academy_refresh_tokens, idx_refresh_tokens_hash, idx_refresh_tokens_user

### Community 68 - "academy_quiz_short_answer_submissions"
Cohesion: 0.83
Nodes (3): academy_quiz_short_answer_submissions, idx_qsa_attempt, idx_qsa_status

### Community 69 - "ai-quota.ts"
Cohesion: 0.28
Nodes (12): Env, onRequestGet(), onRequestOptions(), onRequestPost(), dayFor(), MAX_COOLDOWN_MS, MAX_KEYS, parseKeys() (+4 more)

### Community 70 - "scene.test.mjs"
Cohesion: 0.17
Nodes (16): WAVE_POINTS, frameSvg(), HOLD, ART, stationName(), STATIONS, stationSvg(), clamp01() (+8 more)

### Community 73 - "failures.ts"
Cohesion: 0.08
Nodes (35): Env, onRequestOptions(), onRequestPatch(), addEvent(), ALLOW_PAID, getSwitches(), PAUSE_ALL, pauseCourseKey() (+27 more)

### Community 74 - "video/scene.mjs"
Cohesion: 0.23
Nodes (25): bullets(), clamp01(), compare(), ease(), esc(), fitFs(), fitList(), fitTitle() (+17 more)

### Community 87 - "videoWorkflowApi.ts"
Cohesion: 0.04
Nodes (82): DraftStatus, MAX_COMMENT, MAX_NOTE, CourseBriefPanel(), filled(), key(), CourseRestructure(), KIND (+74 more)

### Community 88 - "react"
Cohesion: 0.07
Nodes (67): lucide-react, react, AdminApp(), AdminAppInner(), AiEnginePage, CourseBuilderPage, CourseWizardPage, DiscoveryPage (+59 more)

### Community 89 - "DiscussionPanel.tsx"
Cohesion: 0.22
Nodes (13): cleanVideoId(), cleanVideoTime(), MAX_MESSAGE, MAX_VIDEO_SECONDS, nearMoment(), orderThreads(), postTiming(), ThreadOrder (+5 more)

### Community 90 - "oracle-runner/package.json"
Cohesion: 0.08
Nodes (30): dependencies, @dicebear/core@^9.4.3, @dicebear/open-peeps@^9.4.2, dictionary-en@^4.0.0, jszip@^3.10.1, kokoro-js@^1.2.1, mammoth@^1.8.0, nspell@^2.1.5 (+22 more)

### Community 91 - "ai-jobs.ts"
Cohesion: 0.11
Nodes (29): Env, onRequestOptions(), onRequestPost(), Env, JOB_TYPES, onRequestOptions(), onRequestPost(), onRequestPost() (+21 more)

### Community 92 - "voice-demo.mjs"
Cohesion: 0.16
Nodes (13): chunkText(), load(), synth(), SAMPLES, t0, [voice, out], CLEAN, pitch() (+5 more)

### Community 93 - "prerender.mjs"
Cohesion: 0.15
Nodes (12): content, lines, services, baseHtml, buildHtml(), distDir, indexPath, pages (+4 more)

### Community 94 - "ModalTab.tsx"
Cohesion: 0.06
Nodes (75): AccountsTab(), AddAccount(), CapField(), KeyCell(), KeyForm(), num(), SaveAccount, Steps() (+67 more)

### Community 95 - "video-edit.mjs"
Cohesion: 0.10
Nodes (27): estimateTokens(), generateJson(), generateText(), GROQ_DEVELOPER, reviewEnabled(), stripFences(), lessonPrompt(), outlinePrompt() (+19 more)

### Community 96 - "_courseChecklist.ts"
Cohesion: 0.12
Nodes (23): onRequestGet(), buildChecklist(), ChecklistItem, CourseFacts, isStarterText(), LessonFacts, MIN_LESSON_TEXT, ModuleFacts (+15 more)

### Community 97 - "sfx.mjs"
Cohesion: 0.23
Nodes (10): BUILD, mixSfx(), placeEvents(), RATE, rmsAt(), sceneEvents(), sound(), SOUNDS (+2 more)

### Community 98 - "robot.mjs"
Cohesion: 0.26
Nodes (12): clem(), GESTURES, indoo(), indooEye(), joint(), limb(), NAMES, reach() (+4 more)

### Community 99 - "scripts/batch.mjs"
Cohesion: 0.12
Nodes (27): [cmd, ...rest], course, dir, ids(), lessons, opt(), root, save() (+19 more)

### Community 100 - "courseMemoryEndpoint.test.ts"
Cohesion: 0.09
Nodes (33): Env, onRequestGet(), onRequestOptions(), onRequestPost(), Env, onRequestGet(), onRequestOptions(), planForRules() (+25 more)

### Community 101 - "video-locales.ts"
Cohesion: 0.11
Nodes (42): baseOf(), budgetChars(), canMoveLocale(), captionCues(), checkTranslation(), cleanLocale(), Cue, DEFAULT_CPS (+34 more)

### Community 102 - "CORS_HEADERS"
Cohesion: 0.10
Nodes (17): onRequestGet(), onRequestOptions(), CORS_HEADERS, onRequestGet(), onRequestOptions(), onRequestPost(), onRequestGet(), onRequestOptions() (+9 more)

### Community 103 - "_discovery.ts"
Cohesion: 0.06
Nodes (75): onRequestOptions(), onRequestPost(), AI_INSTRUCTIONS, applyOps(), BriefAnswer, briefAnswersFrom(), bullets(), Change (+67 more)

### Community 104 - "_videoWorkflow.ts"
Cohesion: 0.10
Nodes (37): FEEDBACK_CATEGORIES, FEEDBACK_PER_HOUR, MAX_FEEDBACK, validateFeedback(), batched(), seed(), discoveryFor(), lessonsOf() (+29 more)

### Community 105 - "classroom.py"
Cohesion: 0.14
Nodes (25): frame_ranges(), voice_groups(), _aim(), box(), build_indoo(), build_lights(), build_lily(), build_room() (+17 more)

### Community 106 - "LessonReader.tsx"
Cohesion: 0.07
Nodes (47): rehype-katex@^7.0.1, remark-math@^6.0.0, rehype-katex, remark-math, ChecklistRow, LessonChecklist(), Props, draw() (+39 more)

### Community 107 - "discovery-resources.ts"
Cohesion: 0.15
Nodes (23): Env, onRequestDelete(), onRequestGet(), onRequestPatch(), onRequestPost(), room(), str(), ACCEPT (+15 more)

### Community 111 - "stage/cards.mjs"
Cohesion: 0.32
Nodes (21): anatomy(), AVATAR, cast(), define(), hook(), idle(), quiz(), SHAPE (+13 more)

### Community 112 - "_publishFlow.ts"
Cohesion: 0.11
Nodes (39): Env, onRequestPost(), allowed(), Env, J(), onRequestGet(), onRequestOptions(), onRequestPost() (+31 more)

### Community 113 - "stage.mjs"
Cohesion: 0.17
Nodes (13): IDLE_CARD, clamp(), DIR, ease(), FONT_DIR, H, png(), seg() (+5 more)

### Community 114 - "modal"
Cohesion: 0.19
Nodes (4): main(), main(), main(), probe()

### Community 115 - "lesson-restructure.ts"
Cohesion: 0.09
Nodes (39): DLesson, blocksOf(), busy(), Env, lessonsIn(), marks(), onRequestOptions(), onRequestPost() (+31 more)

### Community 116 - "studio_tts.py"
Cohesion: 0.12
Nodes (12): _active_seconds(), _cut_pauses(), _frames(), _longest_pause(), main(), _similarity(), speak(), heard() (+4 more)

### Community 117 - "studio3d/cards.mjs"
Cohesion: 0.20
Nodes (20): BRAND, cometMark(), lockup(), anatomy(), badge(), C, cards, consoleTex() (+12 more)

### Community 118 - "build_page.py"
Cohesion: 0.10
Nodes (3): fetch_wiki_logo(), serve(), test()

### Community 119 - "course-rules.test.mjs"
Cohesion: 0.08
Nodes (38): activeChecks(), approvedNamesFrom(), checkScene(), checkScript(), clip(), COUNTRIES, DATES, esc() (+30 more)

### Community 120 - "read"
Cohesion: 0.05
Nodes (40): concurrency, cancel-in-progress, group, env, ACADEMY_ADMIN_BASE_URL, ACADEMY_SERVICE_API_KEY, CF_ACCESS_CLIENT_ID, CF_ACCESS_CLIENT_SECRET (+32 more)

### Community 122 - "compose.mjs"
Cohesion: 0.13
Nodes (17): cards, clamp(), ease(), FONTS, frame(), frames, here(), plateE (+9 more)

### Community 123 - "discoveryApi.ts"
Cohesion: 0.05
Nodes (54): DModule, DNote, Env, onRequestOptions(), DTerm, newId(), Op, uniqueId() (+46 more)

### Community 124 - "targets.mjs"
Cohesion: 0.11
Nodes (31): mig, problems, split, EXTS, importGraph(), listFunctionFiles(), outsideFiles(), resolveImport() (+23 more)

### Community 125 - "exercise-progress.ts"
Cohesion: 0.60
Nodes (5): lessonExercises(), onRequestGet(), onRequestOptions(), onRequestPost(), view()

### Community 126 - "ref_node_fs"
Cohesion: 0.10
Nodes (23): BASE, chapters, [dir, lessonId, name, replaceVideoId], assemble(), args, checked, outDir, per (+15 more)

### Community 127 - "0034_lesson_reviews_versions.sql"
Cohesion: 0.67
Nodes (3): academy_lesson_reviews, academy_lesson_versions, idx_lesson_versions_lesson

### Community 128 - "QuizRunner.tsx"
Cohesion: 0.25
Nodes (11): Answers, Props, QuizRunner(), Result, answeredCount(), isAnswered(), Q, QuizAnswer (+3 more)

### Community 130 - "readingPrefs.ts"
Cohesion: 0.13
Nodes (24): CaptionTrack, languageName(), parseCaptionFile(), pickTrack(), seconds(), TrackChoice, trackChoices(), IVCaption (+16 more)

### Community 131 - "render.py"
Cohesion: 0.24
Nodes (6): bubble(), finish(), font(), main(), make_textures(), render()

### Community 132 - "VideoQuestionsEditor.tsx"
Cohesion: 0.36
Nodes (9): QuestionCard(), VideoQuestionsEditor(), MAX_OPTIONS, MIN_OPTIONS, Question, questionProblems(), removeOption(), withQuestion() (+1 more)

### Community 133 - "voice_lab.py"
Cohesion: 0.16
Nodes (10): _seed(), speak_lang(), make(), _speech_seconds(), _seed(), chatterbox(), dia(), main() (+2 more)

### Community 134 - "0037_video_workflow.sql"
Cohesion: 0.33
Nodes (9): academy_content_feedback, academy_course_briefs, academy_video_drafts, idx_content_feedback_course, idx_content_feedback_lesson, idx_content_feedback_user, idx_course_briefs_course, idx_video_drafts_course (+1 more)

### Community 135 - "course-assets.ts"
Cohesion: 0.12
Nodes (36): checkText(), clip(), courseFieldsFrom(), draftText(), esc(), fnv(), IMAGE_KINDS, ImageResult (+28 more)

### Community 136 - "paper.test.mjs"
Cohesion: 0.15
Nodes (11): @resvg/resvg-js@^2.6.2, overflowsOfScene(), renderCard(), cache, collectOverflows(), FONT_DIR, FONT_FILES, FONTS (+3 more)

### Community 137 - "manifest.json"
Cohesion: 0.25
Nodes (7): indooSize, plate, h, screen, w, soomyFace, spriteSize

### Community 138 - "captions.mjs"
Cohesion: 0.71
Nodes (5): captionCues(), cuesForText(), deClm(), squash(), wrapLines()

### Community 139 - "CourseBuilderPage.tsx"
Cohesion: 0.17
Nodes (13): Checklist, Item, PublishChecklist(), Course, CourseBuilderPage(), CoursePrerequisitesEditor(), DEFAULT_GRADING_POLICY, GradingPolicy (+5 more)

### Community 140 - "newLesson"
Cohesion: 0.06
Nodes (46): cleanDoc(), emptyDoc(), newLesson(), newModule(), load(), doc(), lesson(), AS_PERSON (+38 more)

### Community 141 - "0038_course_discovery.sql"
Cohesion: 0.53
Nodes (5): academy_discovery, academy_discovery_resources, idx_discovery_course, idx_discovery_resources, idx_discovery_updated

### Community 142 - "make-video.mjs"
Cohesion: 0.33
Nodes (4): args, script, [scriptPath, outDir], started

### Community 143 - "download/[credentialId].ts"
Cohesion: 0.70
Nodes (3): onRequestGet(), escapeHtml(), generateCertificateHtml()

### Community 144 - "server.ts"
Cohesion: 0.17
Nodes (9): compression@^1.8.1, dotenv@^17.2.3, express@^5.2.1, helmet@^8.2.0, compression, dotenv, express, helmet (+1 more)

### Community 145 - "_interactiveVideo.ts"
Cohesion: 0.14
Nodes (27): buildVideoContent(), evaluate(), gradeAnswers(), GradedAnswers, isNum(), MAX_RANGES, mergeRanges(), MIN_WATCHED (+19 more)

### Community 146 - "handler.ts"
Cohesion: 0.11
Nodes (23): @cloudflare/workers-oauth-provider@^1.4.2, authorizeUrl(), b64url(), callbackUrl(), exchangeCode(), identityFrom(), randomToken(), s256() (+15 more)

### Community 147 - "i18n.ts"
Cohesion: 0.25
Nodes (7): i18next@^26.3.4, i18next-browser-languagedetector@^8.2.1, react-i18next@^17.0.8, i18next, i18next-browser-languagedetector, react-i18next, resources

### Community 148 - "0040_ai_engine_console.sql"
Cohesion: 0.50
Nodes (4): academy_ai_accounts, academy_ai_engine_state, academy_ai_usage_daily, idx_ai_usage_daily_day

### Community 149 - "tools/structure.ts"
Cohesion: 0.09
Nodes (30): analyzeCourse(), checkQuiz(), CourseFacts, Finding, isStarterText(), markdownOf(), MIN_LESSON_TEXT, PLACEHOLDERS (+22 more)

### Community 150 - "src/server.ts"
Cohesion: 0.08
Nodes (26): configFromEnv(), GUIDE, TOPICS, buildServer(), nodeFiles, ALL_TOOLS, buildServer(), SERVER_VERSION (+18 more)

### Community 152 - "locale.mjs"
Cohesion: 0.15
Nodes (31): assembleStep(), BASE, detailOf(), failStep(), patchLocale(), planStep(), publishStep(), translateStep() (+23 more)

### Community 153 - "video-drafts.ts"
Cohesion: 0.12
Nodes (27): scriptParts(), withLegalFlags(), briefGate(), busyLesson(), Env, full(), groundText(), J() (+19 more)

### Community 154 - "tool.ts"
Cohesion: 0.14
Nodes (21): ApiError, ClientConfig, q(), REDIRECTS, sleep(), baseName(), FileAccess, fileBytes() (+13 more)

### Community 156 - "voice.mjs"
Cohesion: 0.14
Nodes (26): BASE_CPS, MAX_TEMPO, MIN_TEMPO, PAUSE_CAP, TARGET_CPS, VOICE_SPEED, endsSentence(), forVoice() (+18 more)

### Community 158 - "provider-bench.mjs"
Cohesion: 0.12
Nodes (26): runPlan(), args, BENCH_SPECS, compare(), GATES, kindOf(), median(), opt() (+18 more)

### Community 159 - "PublishTab.tsx"
Cohesion: 0.13
Nodes (20): Finding, PackageDiff, AssetPack(), KIND_NAME, PublishTab(), STATUS_TEXT, when(), errorText() (+12 more)

### Community 160 - "run.mjs"
Cohesion: 0.13
Nodes (24): avg(), f1(), here, judgeOnce(), label, lessons, level(), [mode, ...rest] (+16 more)

### Community 161 - "reviewpass.test.mjs"
Cohesion: 0.14
Nodes (25): CAST_NOTE, assessedBeforeTaught(), clip(), countOf(), coverageIssues(), ISSUE_TYPES, issuesFromText(), MAX_DROPS (+17 more)

### Community 162 - "steps"
Cohesion: 0.07
Nodes (27): env, runs-on, steps, ACADEMY_ADMIN_BASE_URL, ACADEMY_SERVICE_API_KEY, CF_ACCESS_CLIENT_ID, CF_ACCESS_CLIENT_SECRET, GH_TOKEN (+19 more)

### Community 163 - "admin/middleware.ts"
Cohesion: 0.10
Nodes (19): Env, onRequestGet(), onRequestOptions(), onRequestPost(), AdminContext, AdminUser, CORS_HEADERS, Env (+11 more)

### Community 164 - "_publishPackage.ts"
Cohesion: 0.13
Nodes (22): ASSIGNMENT_COLS, BLOCK_COLS, BuildOptions, buildPackage(), canonical(), checksumOf(), COURSE_COLS, diffPackages() (+14 more)

### Community 165 - "_plan.ts"
Cohesion: 0.16
Nodes (21): ReviewState, ACTIVE_DRAFT, clip(), comparePlan(), courseToPlan(), Drift, LessonFact, lessonStage() (+13 more)

### Community 166 - "publish.ts"
Cohesion: 0.20
Nodes (21): approvedAssets(), contentHash(), currentCheck(), Env, J(), mediaInfoFrom(), onRequestGet(), onRequestOptions() (+13 more)

### Community 167 - "mcp-remote/package.json"
Cohesion: 0.11
Nodes (23): dependencies, jose@^6.3.1, @modelcontextprotocol/sdk@^1.29.0, zod@^3.25.76, description, devDependencies, @cloudflare/workers-types@^5.20261209.1, typescript@^7.0.2 (+15 more)

### Community 168 - "_scriptEdit.ts"
Cohesion: 0.16
Nodes (20): applyScriptEdit(), applyToScene(), cleanEdit(), clone(), Cue, EditResult, has(), LILY_FACES (+12 more)

### Community 169 - "planPanel.test.tsx"
Cohesion: 0.14
Nodes (17): LEVELS, Readiness, applyFill(), BRIEF, BriefUpload(), fillRows(), LISTS, Props (+9 more)

### Community 170 - "_legalSafety.ts"
Cohesion: 0.14
Nodes (16): ADVICE, CITES, JURIS, LegalFlag, legalFlags(), LegalKind, norm(), Check (+8 more)

### Community 171 - "plan.ts"
Cohesion: 0.16
Nodes (19): applyDraft(), applyOps(), at(), blankLesson(), blankModule(), clone(), findLesson(), findModule() (+11 more)

### Community 172 - "course-checklist.ts"
Cohesion: 0.14
Nodes (16): Env, onRequestOptions(), onRequestPost(), reviewState(), Env, onRequestGet(), onRequestOptions(), onRequestPost() (+8 more)

### Community 173 - "publishEndToEnd.test.ts"
Cohesion: 0.12
Nodes (14): onRequestGet(), d1(), freshDb(), ctx, PERSON, RUNNER, call(), ctx (+6 more)

### Community 174 - "assets.ts"
Cohesion: 0.16
Nodes (16): Env, onRequestDelete(), onRequestGet(), onRequestOptions(), onRequestPost(), Env, onRequestDelete(), onRequestGet() (+8 more)

### Community 175 - "academy/lessons.ts"
Cohesion: 0.15
Nodes (16): Env, onRequestOptions(), onRequestPost(), archiveLessonVideos(), COPY_POLICY, copyCourseRules(), MAX_SOURCE_FILE, SourceFile (+8 more)

### Community 176 - "paper.mjs"
Cohesion: 0.25
Nodes (17): fitLine(), noteOverflow(), textWidth(), wrapPx(), BOILER, contractPage(), greek(), P (+9 more)

### Community 177 - "label.mjs"
Cohesion: 0.23
Nodes (13): files, here, [mode, ...rest], cohensKappa(), compareWithHuman(), fmt(), parseCsv(), pct() (+5 more)

### Community 178 - "_aiBudget.ts"
Cohesion: 0.25
Nodes (13): Budget, budgetFrom(), BudgetState, DEFAULT_FREE_CREDIT_USD, EffectiveBudget, effectiveBudget(), estimateUsd(), freeCreditMessage() (+5 more)

### Community 179 - "lesson-ai-edit.ts"
Cohesion: 0.27
Nodes (11): onRequestOptions(), onRequestPost(), buildEditMessages(), LessonEdit, MAX_CONTENT, MAX_INSTRUCTION, norm(), parseEdit() (+3 more)

### Community 180 - "compilerOptions"
Cohesion: 0.15
Nodes (12): compilerOptions, esModuleInterop, lib, module, moduleResolution, noEmit, skipLibCheck, strict (+4 more)

### Community 181 - "test-live.mjs"
Cohesion: 0.15
Nodes (9): [a, b], asset, assign, client, dir, keep, png, server (+1 more)

### Community 182 - "steps"
Cohesion: 0.23
Nodes (12): steps, steps, id, name, run, uses, with, working-directory (+4 more)

### Community 184 - "queue.test.mjs"
Cohesion: 0.20
Nodes (10): REVIEW_JOB, VIDEO_JOBS, draft(), ENV, groqReply(), job, LESSON, lessonAnswer (+2 more)

### Community 185 - "vite.config.ts"
Cohesion: 0.18
Nodes (8): @tailwindcss/vite@^4.1.14, vite@^6.2.3, @vitejs/plugin-react@^5.0.4, vite@^6.2.3, @tailwindcss/vite, vite, @vitejs/plugin-react, runnerSha

### Community 186 - "ref_node_child_process"
Cohesion: 0.20
Nodes (6): IMAGE, rows, urls, children, shutdown(), start()

### Community 187 - "modal_billing.py"
Cohesion: 0.31
Nodes (4): aggregate(), classify(), main(), run_report()

### Community 188 - "deploy"
Cohesion: 0.22
Nodes (9): if, needs, runs-on, strategy, timeout-minutes, deploy, fail-fast, matrix (+1 more)

### Community 189 - "voice_check.py"
Cohesion: 0.33
Nodes (4): cv(), f0(), load(), rng()

### Community 190 - "0044_plan_changes.sql"
Cohesion: 0.39
Nodes (7): academy_plan_changes, academy_plan_log, academy_stale, idx_plan_changes_discovery, idx_plan_log_discovery, idx_stale_course, idx_stale_lesson

### Community 191 - "timeline.mjs"
Cohesion: 0.32
Nodes (7): buildTimeline(), clamp(), parts(), SENT_GAP, TAIL, THINK, ZOOM

### Community 192 - "deploy-modal.yml"
Cohesion: 0.29
Nodes (6): concurrency, cancel-in-progress, group, name, permissions, contents

### Community 193 - "0046_publish.sql"
Cohesion: 0.43
Nodes (6): academy_course_assets, academy_publish_log, academy_publish_packages, idx_course_assets, idx_publish_course, idx_publish_log

### Community 194 - "schemas.ts"
Cohesion: 0.29
Nodes (6): Course, CourseSchema, Enrollment, EnrollmentSchema, User, UserSchema

### Community 195 - "0045_course_memory.sql"
Cohesion: 0.53
Nodes (5): academy_course_rules, academy_rejections, idx_course_rules, idx_rejections_course, idx_rejections_lesson

### Community 196 - "0048_engine_switches.sql"
Cohesion: 0.47
Nodes (5): academy_admin_seen, academy_engine_events, academy_engine_switches, idx_engine_events_at, idx_engine_events_course

### Community 197 - "modal-workspaces.mjs"
Cohesion: 0.33
Nodes (3): [cmd, arg, file], missing, need

### Community 198 - "cloudflareWorkers.ts"
Cohesion: 0.33
Nodes (3): DurableObject, env, WorkerEntrypoint

### Community 199 - "test"
Cohesion: 0.40
Nodes (5): run, test, working-directory, defaults, runs-on

### Community 200 - "env"
Cohesion: 0.40
Nodes (5): env, ACADEMY_ADMIN_BASE_URL, ACADEMY_SERVICE_API_KEY, CF_ACCESS_CLIENT_ID, CF_ACCESS_CLIENT_SECRET

### Community 201 - "jobs"
Cohesion: 0.40
Nodes (5): jobs, plan, matrix, outputs, runs-on

### Community 202 - "on"
Cohesion: 0.40
Nodes (5): on, push, workflow_dispatch, branches, paths

### Community 203 - "0043_video_locales.sql"
Cohesion: 0.83
Nodes (3): academy_video_locales, idx_video_locales_course, idx_video_locales_draft

### Community 204 - "0049_overrides.sql"
Cohesion: 0.83
Nodes (3): academy_overrides, idx_overrides_course, idx_overrides_lesson

### Community 205 - "env"
Cohesion: 0.67
Nodes (3): ACADEMY_MODAL_ACCOUNT, PYTHONUTF8, env

## Knowledge Gaps
- **36 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `vitest` to `ai-workspaces.ts`, `QuizRunner.tsx`, `readingPrefs.ts`, `Courses.tsx`, `VideoQuestionsEditor.tsx`, `course-assets.ts`, `_exercises.ts`, `package.json`, `newLesson`, `_interactiveVideo.ts`, `CurriculumBuilder.tsx`, `handler.ts`, `discovery.test.mjs`, `src/server.ts`, `CourseWizardPage.tsx`, `video-drafts.ts`, `PublishTab.tsx`, `admin/middleware.ts`, `_publishPackage.ts`, `engineApi.ts`, `_plan.ts`, `ai-engine.ts`, `_scriptEdit.ts`, `planPanel.test.tsx`, `_legalSafety.ts`, `course-checklist.ts`, `publishEndToEnd.test.ts`, `InteractiveVideoPlayer.tsx`, `academy/lessons.ts`, `_quizEdit.ts`, `_aiBudget.ts`, `lesson-ai-edit.ts`, `VideoAiEditPanel.tsx`, `vite.config.ts`, `CoursePlayer.tsx`, `_planChange.ts`, `ai-quota.ts`, `failures.ts`, `videoWorkflowApi.ts`, `DiscussionPanel.tsx`, `ai-jobs.ts`, `ModalTab.tsx`, `_courseChecklist.ts`, `courseMemoryEndpoint.test.ts`, `video-locales.ts`, `_discovery.ts`, `_videoWorkflow.ts`, `LessonReader.tsx`, `discovery-resources.ts`, `lesson-restructure.ts`, `targets.mjs`?**
  _High betweenness centrality (0.276) - this node is a cross-community bridge._
- **Should `ai-workspaces.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.07914970601537766 - nodes in this community are weakly interconnected._
- **Why does `react` connect `react` to `QuizRunner.tsx`, `Courses.tsx`, `readingPrefs.ts`, `VideoQuestionsEditor.tsx`, `App.tsx`, `NotFound.tsx`, `_exercises.ts`, `dependencies`, `CourseBuilderPage.tsx`, `package.json`, `CurriculumBuilder.tsx`, `DiscoveryWorkspacePage.tsx`, `AdminLayout.tsx`, `InstructorCourseBuilder.tsx`, `CourseWizardPage.tsx`, `TawkWidget.tsx`, `PublishTab.tsx`, `adminFetch`, `vitest`, `engineApi.ts`, `_scriptEdit.ts`, `planPanel.test.tsx`, `LessonPath.tsx`, `motion`, `InteractiveVideoPlayer.tsx`, `VideoAiEditPanel.tsx`, `lucide-react`, `CoursePlayer.tsx`, `videoWorkflowApi.ts`, `DiscussionPanel.tsx`, `ModalTab.tsx`, `LessonReader.tsx`, `lesson-restructure.ts`, `discoveryApi.ts`?**
  _High betweenness centrality (0.066) - this node is a cross-community bridge._
- **Should `Courses.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.06070175438596491 - nodes in this community are weakly interconnected._
- **Why does `lucide-react` connect `react` to `QuizRunner.tsx`, `Courses.tsx`, `VideoQuestionsEditor.tsx`, `App.tsx`, `NotFound.tsx`, `_exercises.ts`, `dependencies`, `CourseBuilderPage.tsx`, `package.json`, `CurriculumBuilder.tsx`, `DiscoveryWorkspacePage.tsx`, `AdminLayout.tsx`, `InstructorCourseBuilder.tsx`, `CourseWizardPage.tsx`, `PublishTab.tsx`, `adminFetch`, `vitest`, `planPanel.test.tsx`, `LessonPath.tsx`, `motion`, `InteractiveVideoPlayer.tsx`, `VideoAiEditPanel.tsx`, `lucide-react`, `CoursePlayer.tsx`, `videoWorkflowApi.ts`, `DiscussionPanel.tsx`, `ModalTab.tsx`, `LessonReader.tsx`, `lesson-restructure.ts`, `discoveryApi.ts`?**
  _High betweenness centrality (0.034) - this node is a cross-community bridge._
- **Should `App.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.08181818181818182 - nodes in this community are weakly interconnected._
- **Should `corsOptionsResponse` be split into smaller, more focused modules?**
  _Cohesion score 0.04220779220779221 - nodes in this community are weakly interconnected._
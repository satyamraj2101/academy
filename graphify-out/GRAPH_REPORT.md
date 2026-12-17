# Graph Report - engine-course-rules-2b0640  (2026-12-16)

## Corpus Check
- 769 files · ~705,703 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 30 file(s) not represented in the graph (top: (none) 12, .ttf 7, .stackdump 3)

## Summary
- 5462 nodes · 15482 edges · 217 communities (182 shown, 35 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 82 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `7886c8c9`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- ai-workspaces.ts
- prune
- Courses.tsx
- engineApi.ts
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
- courseMemoryEndpoint.test.ts
- errorResponse
- 0003_academy_schema.sql
- 0001_initial_schema.sql
- CurriculumBuilder.tsx
- errorResponse
- discovery.test.mjs
- progress.ts
- DiscoveryWorkspacePage.tsx
- AdminLayout.tsx
- toast.ts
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
- _keyVault.ts
- assess.ts
- write-chunked.mjs
- LessonPath.tsx
- academy_audit_log
- academy_discussions
- main.tsx
- InteractiveVideoPlayer.tsx
- gemini-generate.ts
- render.mjs
- improve-prompt.ts
- academy_orders
- VideoAiEditPanel.tsx
- ai.mjs
- Certifications.tsx
- enquiry.ts
- subscribe.ts
- track.ts
- 0007_lms_expanded.sql
- 0019_course_builder_modules.sql
- lesson-to-script.mjs
- CoursePlayer.tsx
- server.mjs
- discovery.ts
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
- _videoEdit.ts
- voice-demo.mjs
- prerender.mjs
- ModalTab.tsx
- parse.mjs
- _courseChecklist.ts
- sfx.mjs
- robot.mjs
- scripts/batch.mjs
- courseMemoryEndpoint.test.ts
- video-locales.ts
- enrollments/index.ts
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
- ai-jobs.ts
- ref_node_fs
- 0034_lesson_reviews_versions.sql
- QuizRunner.tsx
- 0035_exercise_progress.sql
- discovery-zip.ts
- render.py
- LessonBlockEditor.tsx
- voice_lab.py
- 0037_video_workflow.sql
- course-assets.ts
- stage.test.mjs
- manifest.json
- captions.mjs
- _quizEdit.ts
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
- academy/api.ts
- _publishPackage.ts
- _videoFirst.ts
- publish.ts
- mcp-remote/package.json
- _scriptEdit.ts
- _publishCheck.ts
- _legalSafety.ts
- plan.ts
- course-checklist.ts
- legalDrafts.test.ts
- aiEngineLayout.test.tsx
- academy/lessons.ts
- paper.mjs
- label.mjs
- _aiBudget.ts
- course-brief.ts
- compilerOptions
- test-live.mjs
- steps
- AcademyClient
- ref_node_assert
- vite.config.ts
- ref_node_child_process
- modal_billing.py
- deploy
- voice_check.py
- 0044_plan_changes.sql
- publishEndToEnd.test.ts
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
- _orderCheck.ts
- scripts/resources.mjs
- feedback.ts

## God Nodes (most connected - your core abstractions)
1. `verifyAdminRequest()` - 237 edges
2. `corsResponse()` - 231 edges
3. `errorResponse()` - 225 edges
4. `hasPermission()` - 196 edges
5. `corsOptionsResponse()` - 157 edges
6. `react` - 151 edges
7. `logAdminAction()` - 150 edges
8. `errorResponse()` - 138 edges
9. `lucide-react` - 131 edges
10. `verifyAcademyUser()` - 129 edges

## Surprising Connections (you probably didn't know these)
- `base()` --calls--> `emptyDoc()`  [EXTRACTED]
  src/test/discoveryDraftApply.test.ts → functions/api/admin/academy/_discovery.ts
- `list()` --indirect_call--> `onRequestGet()`  [INFERRED]
  src/test/planChangesEndpoint.test.ts → functions/api/admin/academy/plan-changes.ts
- `QuizAiPanel()` --indirect_call--> `toQuizQ()`  [INFERRED]
  src/admin/components/builder/QuizAiPanel.tsx → functions/api/admin/academy/_quizEdit.ts
- `Props` --references--> `DiscoveryDoc`  [EXTRACTED]
  src/admin/components/discovery/AgentTab.tsx → functions/api/admin/academy/_discovery.ts
- `Props` --references--> `DiscoveryDoc`  [EXTRACTED]
  src/admin/components/discovery/BriefUpload.tsx → functions/api/admin/academy/_discovery.ts

## Import Cycles
- None detected.

## Communities (217 total, 35 thin omitted)

### Community 0 - "ai-workspaces.ts"
Cohesion: 0.08
Nodes (60): Env, loadBillings(), onRequestGet(), onRequestOptions(), onRequestPost(), baseOf(), classifyProbe(), FREE_CREDIT_DEFAULT (+52 more)

### Community 1 - "prune"
Cohesion: 0.21
Nodes (4): prune(), _size(), PruneTest, scene()

### Community 2 - "Courses.tsx"
Cohesion: 0.06
Nodes (60): @headlessui/react@^2.2.10, @headlessui/react, AuthDialogApi, AuthDialogContext, AuthDialogProvider(), AuthForm(), AuthMode, AuthRoute() (+52 more)

### Community 3 - "engineApi.ts"
Cohesion: 0.10
Nodes (32): Capacity, Provider, PROVIDERS, SetupStep, Snapshot, KeyField, KeyMeta, OpenKey (+24 more)

### Community 4 - "App.tsx"
Cohesion: 0.09
Nodes (37): AcademyProvider(), AcademyHomeComponent, AdminAppComponent, App(), AppLayout(), BARE_LAYOUT_ROUTES, CertificationsComponent, CheckoutComponent (+29 more)

### Community 5 - "corsOptionsResponse"
Cohesion: 0.03
Nodes (62): onRequestOptions(), onRequestOptions(), Env, onRequestGet(), onRequestOptions(), onRequestOptions(), Env, onRequestGet() (+54 more)

### Community 6 - "mcp-server/package.json"
Cohesion: 0.10
Nodes (22): bin, spotclm-academy-mcp, dependencies, @modelcontextprotocol/sdk@^1.12.0, zod@^3.23.8, description, devDependencies, @types/node@^20.14.0 (+14 more)

### Community 7 - "NotFound.tsx"
Cohesion: 0.06
Nodes (59): motion, AssessmentTool(), AssessmentToolProps, Button(), ButtonProps, Size, sizes, Variant (+51 more)

### Community 8 - "_exercises.ts"
Cohesion: 0.05
Nodes (71): addDays(), Base, calcDiscount(), calcRenewal(), choiceLetter(), clamp(), CLOSING_SOON_DAYS, DiscountResult (+63 more)

### Community 9 - "dependencies"
Cohesion: 0.05
Nodes (44): dependencies, bcryptjs@^3.0.3, canvas-confetti@^1.9.4, dompurify@^3.4.11, @hookform/resolvers@^5.4.0, jose@^6.2.3, jszip@^3.10.1, katex@^0.17.0 (+36 more)

### Community 10 - "errorResponse"
Cohesion: 0.11
Nodes (38): corsResponse(), onRequestOptions(), onRequestPost(), onRequestOptions(), onRequestPost(), onRequestGet(), onRequestOptions(), onRequestGet() (+30 more)

### Community 11 - "register.ts"
Cohesion: 0.08
Nodes (39): GeneratedQuestion, onRequestOptions(), onRequestPost(), onRequestOptions(), onRequestPost(), handleFailedLogin(), onRequestOptions(), onRequestPost() (+31 more)

### Community 12 - "package.json"
Cohesion: 0.07
Nodes (41): devDependencies, autoprefixer@^10.4.21, @cloudflare/workers-types@^4.20260629.1, esbuild@^0.25.0, jsdom@^29.1.1, @playwright/test@^1.61.1, tailwindcss@^4.1.14, @testing-library/jest-dom@^6.9.1 (+33 more)

### Community 13 - "repair.mjs"
Cohesion: 0.07
Nodes (50): auditScript(), keyTerms(), onScreen(), REPEATS_WELCOME, screenText(), SHOW_NAMES, SKIP_ACRONYMS, stem() (+42 more)

### Community 14 - "courseMemoryEndpoint.test.ts"
Cohesion: 0.12
Nodes (12): Env, onRequestGet(), onRequestOptions(), onRequestPost(), Env, onRequestGet(), onRequestOptions(), planForRules() (+4 more)

### Community 15 - "errorResponse"
Cohesion: 0.05
Nodes (135): Env, onRequestDelete(), onRequestGet(), onRequestPost(), Env, onRequestDelete(), onRequestGet(), onRequestPost() (+127 more)

### Community 16 - "0003_academy_schema.sql"
Cohesion: 0.14
Nodes (24): academy_courses, academy_credit_redemptions, academy_enrollments, academy_modules, academy_payments, academy_quiz_attempts, academy_quiz_questions, academy_quizzes (+16 more)

### Community 17 - "0001_initial_schema.sql"
Cohesion: 0.12
Nodes (22): activity_events, admin_audit_log, admin_users, assessment_submissions, chat_messages, chat_sessions, email_audit, email_templates (+14 more)

### Community 18 - "CurriculumBuilder.tsx"
Cohesion: 0.07
Nodes (39): CourseRestructure(), KIND, Mod, Restructure, CourseVideosBar(), DraftLite, LessonLite, lessonsNeedingVideo() (+31 more)

### Community 19 - "errorResponse"
Cohesion: 0.05
Nodes (74): onRequestDelete(), onRequestOptions(), onRequestPut(), onRequestGet(), onRequestOptions(), onRequestGet(), onRequestOptions(), onRequestPost() (+66 more)

### Community 20 - "discovery.test.mjs"
Cohesion: 0.05
Nodes (86): analyzeResource(), arr(), CHUNK_CHARS, cleanPiece(), dedupe(), fnv(), line(), MAX_CHUNKS (+78 more)

### Community 21 - "progress.ts"
Cohesion: 0.18
Nodes (20): awardBadge(), awardPoints(), BADGE_SLUGS, onCertificateIssued(), onCourseCompleted(), onLessonCompleted(), onQuizPassed(), POINTS (+12 more)

### Community 22 - "DiscoveryWorkspacePage.tsx"
Cohesion: 0.04
Nodes (114): applyOps(), ASKER_LOOKS, DiscoveryDoc, DLesson, DWorld, lessonsOf(), LEVELS, LIMITS (+106 more)

### Community 23 - "AdminLayout.tsx"
Cohesion: 0.14
Nodes (17): academyNavItems, AdminLayout(), navItems, PermissionGate(), RoleGate(), AdminAuthContext, AdminAuthProvider(), AdminAuthValue (+9 more)

### Community 24 - "toast.ts"
Cohesion: 0.08
Nodes (33): FailureItem, Summary, react-helmet-async, react-router-dom, instructorAPI, AiTextChange(), Props, AssignmentBlockEditor() (+25 more)

### Community 25 - "CourseWizardPage.tsx"
Cohesion: 0.09
Nodes (40): CloudCourseBuild(), CourseJob, KIND, mins(), RecentBuilds(), BriefFields, BriefStrength, briefStrength() (+32 more)

### Community 26 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, allowImportingTsExtensions, allowJs, experimentalDecorators, isolatedModules, jsx, lib, module (+8 more)

### Community 27 - "Env"
Cohesion: 0.27
Nodes (9): Env, onRequestOptions(), onRequestPost(), onRequestOptions(), onRequestPost(), awardReferralCommission(), clawbackReferralCredits(), onRequestPost() (+1 more)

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
Nodes (55): QuizChange, QuizQ, AiStudioTab(), GeneratedQuestion, LessonOption, Mode, Module, Asset (+47 more)

### Community 33 - "vitest"
Cohesion: 0.09
Nodes (36): Board, BoardCounts, BoardRow, buildBoard(), clip(), FilterKey, filterRows(), nextStep() (+28 more)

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
Cohesion: 0.09
Nodes (42): CHECK_JOB, day(), Env, isService(), j(), onRequestGet(), onRequestOptions(), AccountCapacity (+34 more)

### Community 38 - "service-keys.ts"
Cohesion: 0.16
Nodes (14): Env, generateApiKey(), hashApiKey(), onRequestDelete(), onRequestGet(), onRequestOptions(), onRequestPost(), base64UrlDecodeJson() (+6 more)

### Community 39 - "_keyVault.ts"
Cohesion: 0.16
Nodes (20): BASE, KeyTest, scrub(), testKey(), testRequest(), aad(), b64(), dec (+12 more)

### Community 40 - "assess.ts"
Cohesion: 0.29
Nodes (6): CORS, Env, generateLocalMockAssessment(), onRequestPost(), @google/genai@^2.4.0, @google/genai

### Community 41 - "write-chunked.mjs"
Cohesion: 0.05
Nodes (93): PRICES, thinkingFor(), flagsOf(), reviewDraftJob(), applyScene(), checkScript(), courseRulesBlock(), forCourse() (+85 more)

### Community 42 - "LessonPath.tsx"
Cohesion: 0.26
Nodes (11): activeStepAt(), buildPath(), doneCount(), PathInput, PathStep, STEP_LABEL, StepId, StepState (+3 more)

### Community 43 - "academy_audit_log"
Cohesion: 0.29
Nodes (6): academy_audit_log, idx_audit_action, idx_audit_actor, idx_audit_created_at, idx_courses_published, idx_users_created_at

### Community 44 - "academy_discussions"
Cohesion: 0.31
Nodes (6): academy_discussions, idx_discussions_course, idx_discussions_lesson, academy_discussion_upvotes, idx_discussion_upvotes_discussion, idx_discussions_lesson_time

### Community 45 - "main.tsx"
Cohesion: 0.13
Nodes (9): @sentry/react@^10.63.0, sonner@^2.0.7, @sentry/react, sonner, ErrorBoundary, Props, State, Toast() (+1 more)

### Community 46 - "InteractiveVideoPlayer.tsx"
Cohesion: 0.05
Nodes (68): IndooFace(), InteractiveVideoPlayer(), OPEN_VIDEO_QUESTION, Props, SavePayload, SHORTCUTS, Side, SkipIcon() (+60 more)

### Community 47 - "gemini-generate.ts"
Cohesion: 0.40
Nodes (5): buildPrompt(), Env, Mode, onRequestOptions(), onRequestPost()

### Community 48 - "render.mjs"
Cohesion: 0.13
Nodes (23): args, opts, scriptPath, { timeline }, { item, opts }, [itemPath, cacheRoot], buildVideo(), ff() (+15 more)

### Community 49 - "improve-prompt.ts"
Cohesion: 0.16
Nodes (16): takeSlot(), Env, MODELS, onRequestOptions(), onRequestPost(), BRIEF_FIELDS, buildMessages(), Change (+8 more)

### Community 50 - "academy_orders"
Cohesion: 0.60
Nodes (5): academy_coupons, academy_orders, idx_coupons_code, idx_orders_provider_id, idx_orders_user

### Community 51 - "VideoAiEditPanel.tsx"
Cohesion: 0.13
Nodes (21): forgetModalAccounts(), loadAccounts(), ModalAccountSelect(), useModalAccounts(), Job, Props, QUICK, VideoAiEditPanel() (+13 more)

### Community 52 - "ai.mjs"
Cohesion: 0.03
Nodes (130): accountsFor(), adapters, addUsage(), AiError, attempt(), balanceAccounts(), breakerAfter(), breakerMs() (+122 more)

### Community 53 - "Certifications.tsx"
Cohesion: 0.16
Nodes (14): ACADEMY_CERTIFICATIONS, ACADEMY_COURSES, Certification, Course, PageBand(), CertificationCard(), CertificationsComponent(), Seal() (+6 more)

### Community 57 - "0007_lms_expanded.sql"
Cohesion: 0.60
Nodes (4): academy_assignment_submissions, academy_assignments, academy_certificates, idx_cert_number

### Community 58 - "0019_course_builder_modules.sql"
Cohesion: 0.60
Nodes (4): academy_assets, academy_lesson_sections, idx_assets_instructor, idx_sections_lesson

### Community 59 - "lesson-to-script.mjs"
Cohesion: 0.04
Nodes (88): candidates, dir, kept, labelled, latest, picked, unique, all (+80 more)

### Community 60 - "CoursePlayer.tsx"
Cohesion: 0.08
Nodes (52): parseExercise(), parseVideoContent(), Blocker, BlockerKind, canCompleteLesson(), firstOpenLesson(), isMandatory(), json() (+44 more)

### Community 61 - "server.mjs"
Cohesion: 0.16
Nodes (24): ACADEMY_BASE, academyConfigured(), body(), CACHE, createProject(), genJobs, HERE, jobs (+16 more)

### Community 62 - "discovery.ts"
Cohesion: 0.05
Nodes (80): batched(), seed(), ReviewState, Env, idOf(), keepLinks(), lessonBody(), onRequestGet() (+72 more)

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
Cohesion: 0.07
Nodes (41): Env, onRequestOptions(), onRequestPost(), Env, onRequestOptions(), onRequestPatch(), addEvent(), ALLOW_PAID (+33 more)

### Community 74 - "video/scene.mjs"
Cohesion: 0.23
Nodes (25): bullets(), clamp01(), compare(), ease(), esc(), fitFs(), fitList(), fitTitle() (+17 more)

### Community 87 - "videoWorkflowApi.ts"
Cohesion: 0.05
Nodes (81): BRIEF_BUDGET, commentsFromLearnerFeedback(), DraftStatus, MAX_ANSWER, CourseBriefPanel(), filled(), key(), cardLine() (+73 more)

### Community 88 - "react"
Cohesion: 0.06
Nodes (75): lucide-react, react, AdminApp(), AdminAppInner(), AiEnginePage, CourseBuilderPage, CourseWizardPage, DiscoveryPage (+67 more)

### Community 89 - "DiscussionPanel.tsx"
Cohesion: 0.14
Nodes (20): cleanVideoId(), cleanVideoTime(), MAX_MESSAGE, MAX_VIDEO_SECONDS, nearMoment(), orderThreads(), postTiming(), ThreadOrder (+12 more)

### Community 90 - "oracle-runner/package.json"
Cohesion: 0.08
Nodes (30): dependencies, @dicebear/core@^9.4.3, @dicebear/open-peeps@^9.4.2, dictionary-en@^4.0.0, jszip@^3.10.1, kokoro-js@^1.2.1, mammoth@^1.8.0, nspell@^2.1.5 (+22 more)

### Community 91 - "_videoEdit.ts"
Cohesion: 0.19
Nodes (11): COURSE_JOB_TYPES, kickConfig(), MAX_SCENES, MAX_SCRIPT_BYTES, MAX_VIDEO_REQUEST, ModalAccount, validateVideoEdit(), VIDEO_EDIT_JOB (+3 more)

### Community 92 - "voice-demo.mjs"
Cohesion: 0.16
Nodes (13): chunkText(), load(), synth(), SAMPLES, t0, [voice, out], CLEAN, pitch() (+5 more)

### Community 93 - "prerender.mjs"
Cohesion: 0.15
Nodes (12): content, lines, services, baseHtml, buildHtml(), distDir, indexPath, pages (+4 more)

### Community 94 - "ModalTab.tsx"
Cohesion: 0.07
Nodes (63): planBatch(), PROVIDER_INFO, versionState(), CapacityTab(), lim(), num(), cmp(), Column (+55 more)

### Community 95 - "parse.mjs"
Cohesion: 0.36
Nodes (4): clip(), decodeXml(), pptxText(), toText()

### Community 96 - "_courseChecklist.ts"
Cohesion: 0.23
Nodes (12): buildChecklist(), ChecklistItem, CourseFacts, LessonFacts, MIN_LESSON_TEXT, ModuleFacts, names(), plural() (+4 more)

### Community 97 - "sfx.mjs"
Cohesion: 0.23
Nodes (10): BUILD, mixSfx(), placeEvents(), RATE, rmsAt(), sceneEvents(), sound(), SOUNDS (+2 more)

### Community 98 - "robot.mjs"
Cohesion: 0.26
Nodes (12): clem(), GESTURES, indoo(), indooEye(), joint(), limb(), NAMES, reach() (+4 more)

### Community 99 - "scripts/batch.mjs"
Cohesion: 0.12
Nodes (25): [cmd, ...rest], course, dir, ids(), lessons, opt(), root, save() (+17 more)

### Community 100 - "courseMemoryEndpoint.test.ts"
Cohesion: 0.16
Nodes (21): BUDGET, cleanTags(), clip(), KEYS, MemoryPack, memoryPack(), mergeTimeline(), needsRework() (+13 more)

### Community 101 - "video-locales.ts"
Cohesion: 0.10
Nodes (43): baseOf(), budgetChars(), canMoveLocale(), captionCues(), checkTranslation(), cleanLocale(), Cue, DEFAULT_CPS (+35 more)

### Community 102 - "enrollments/index.ts"
Cohesion: 0.29
Nodes (7): onRequestGet(), onRequestOptions(), onRequestGet(), onRequestOptions(), onRequestPost(), getUnmetPrerequisites(), UnmetPrerequisite

### Community 103 - "_discovery.ts"
Cohesion: 0.07
Nodes (56): onRequestOptions(), onRequestPost(), AI_INSTRUCTIONS, BriefAnswer, briefAnswersFrom(), bullets(), Change, cleanDoc() (+48 more)

### Community 104 - "_videoWorkflow.ts"
Cohesion: 0.09
Nodes (29): FEEDBACK_CATEGORIES, FEEDBACK_PER_HOUR, MAX_FEEDBACK, briefGate(), blockingOf(), briefProgress(), BriefRow, canMove() (+21 more)

### Community 105 - "classroom.py"
Cohesion: 0.14
Nodes (25): frame_ranges(), voice_groups(), _aim(), box(), build_indoo(), build_lights(), build_lily(), build_room() (+17 more)

### Community 106 - "LessonReader.tsx"
Cohesion: 0.08
Nodes (44): react-dom@^19.0.1, react-dom, ChecklistRow, LessonChecklist(), Props, draw(), hydrateDiagrams(), MermaidDiagram() (+36 more)

### Community 107 - "discovery-resources.ts"
Cohesion: 0.22
Nodes (15): ACCEPT, AiBinding, cleanSubtitles(), decodeEntities(), docxText(), ENTITIES, extOf(), Extracted (+7 more)

### Community 111 - "stage/cards.mjs"
Cohesion: 0.23
Nodes (26): anatomy(), AVATAR, cast(), define(), hook(), idle(), quiz(), SHAPE (+18 more)

### Community 112 - "_publishFlow.ts"
Cohesion: 0.13
Nodes (33): allowed(), Env, J(), onRequestGet(), onRequestOptions(), onRequestPost(), blocking(), warnings() (+25 more)

### Community 113 - "stage.mjs"
Cohesion: 0.14
Nodes (16): IDLE_CARD, clamp(), DIR, ease(), FONT_DIR, H, png(), seg() (+8 more)

### Community 114 - "modal"
Cohesion: 0.19
Nodes (4): main(), main(), main(), probe()

### Community 115 - "lesson-restructure.ts"
Cohesion: 0.10
Nodes (37): blocksOf(), busy(), Env, lessonsIn(), marks(), onRequestOptions(), onRequestPost(), planItem() (+29 more)

### Community 116 - "studio_tts.py"
Cohesion: 0.12
Nodes (12): _active_seconds(), _cut_pauses(), _frames(), _longest_pause(), main(), _similarity(), speak(), heard() (+4 more)

### Community 117 - "studio3d/cards.mjs"
Cohesion: 0.23
Nodes (18): cometMark(), anatomy(), badge(), C, cards, consoleTex(), FONTS, frame() (+10 more)

### Community 118 - "build_page.py"
Cohesion: 0.10
Nodes (3): fetch_wiki_logo(), serve(), test()

### Community 119 - "course-rules.test.mjs"
Cohesion: 0.10
Nodes (35): activeChecks(), approvedNamesFrom(), checkScene(), clip(), COUNTRIES, DATES, DEFAULT_ASKER, esc() (+27 more)

### Community 120 - "read"
Cohesion: 0.05
Nodes (40): concurrency, cancel-in-progress, group, env, ACADEMY_ADMIN_BASE_URL, ACADEMY_SERVICE_API_KEY, CF_ACCESS_CLIENT_ID, CF_ACCESS_CLIENT_SECRET (+32 more)

### Community 122 - "compose.mjs"
Cohesion: 0.13
Nodes (17): cards, clamp(), ease(), FONTS, frame(), frames, here(), plateE (+9 more)

### Community 123 - "discoveryApi.ts"
Cohesion: 0.06
Nodes (54): DModule, DTerm, Op, APPROACHES, clamp(), cleanOptions(), DEPTH_FACTOR, DEPTHS (+46 more)

### Community 124 - "targets.mjs"
Cohesion: 0.11
Nodes (31): mig, problems, split, EXTS, importGraph(), listFunctionFiles(), outsideFiles(), resolveImport() (+23 more)

### Community 125 - "ai-jobs.ts"
Cohesion: 0.18
Nodes (17): onRequestPost(), Env, j(), JOB_TYPES, onRequestGet(), onRequestOptions(), onRequestPost(), parseJob() (+9 more)

### Community 126 - "ref_node_fs"
Cohesion: 0.10
Nodes (20): BASE, chapters, [dir, lessonId, name, replaceVideoId], args, checked, outDir, per, [scriptPath, outArg] (+12 more)

### Community 127 - "0034_lesson_reviews_versions.sql"
Cohesion: 0.67
Nodes (3): academy_lesson_reviews, academy_lesson_versions, idx_lesson_versions_lesson

### Community 128 - "QuizRunner.tsx"
Cohesion: 0.25
Nodes (11): Answers, Props, QuizRunner(), Result, answeredCount(), isAnswered(), Q, QuizAnswer (+3 more)

### Community 130 - "discovery-zip.ts"
Cohesion: 0.19
Nodes (16): resourceFilePath(), Env, onRequestDelete(), onRequestGet(), onRequestOptions(), onRequestPatch(), onRequestPost(), room() (+8 more)

### Community 131 - "render.py"
Cohesion: 0.24
Nodes (6): bubble(), finish(), font(), main(), make_textures(), render()

### Community 132 - "LessonBlockEditor.tsx"
Cohesion: 0.13
Nodes (21): BlockType, LessonBlock, LessonBlockEditorProps, QType, Question, QUESTION_TYPE_LABELS, QuestionForm(), QuestionRow() (+13 more)

### Community 133 - "voice_lab.py"
Cohesion: 0.16
Nodes (10): _seed(), speak_lang(), make(), _speech_seconds(), _seed(), chatterbox(), dia(), main() (+2 more)

### Community 134 - "0037_video_workflow.sql"
Cohesion: 0.33
Nodes (9): academy_content_feedback, academy_course_briefs, academy_video_drafts, idx_content_feedback_course, idx_content_feedback_lesson, idx_content_feedback_user, idx_course_briefs_course, idx_video_drafts_course (+1 more)

### Community 135 - "course-assets.ts"
Cohesion: 0.10
Nodes (40): checkText(), clip(), courseFieldsFrom(), draftText(), esc(), fnv(), IMAGE_KINDS, ImageResult (+32 more)

### Community 136 - "stage.test.mjs"
Cohesion: 0.25
Nodes (3): overflowsOfScene(), renderCard(), collectOverflows()

### Community 137 - "manifest.json"
Cohesion: 0.25
Nodes (7): indooSize, plate, h, screen, w, soomyFace, spriteSize

### Community 138 - "captions.mjs"
Cohesion: 0.71
Nodes (5): captionCues(), cuesForText(), deClm(), squash(), wrapLines()

### Community 139 - "_quizEdit.ts"
Cohesion: 0.21
Nodes (15): cleanQuestion(), extractJson(), MAX_QUESTIONS, MAX_REQUEST, parseQuizEdit(), planQuizChanges(), QType, QuizEdit (+7 more)

### Community 140 - "newLesson"
Cohesion: 0.06
Nodes (43): emptyDoc(), newLesson(), newModule(), @testing-library/react, vitest, doc(), lesson(), api (+35 more)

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
Nodes (23): busyLesson(), Env, full(), groundText(), J(), liveVideo(), onRequestGet(), onRequestOptions() (+15 more)

### Community 154 - "tool.ts"
Cohesion: 0.14
Nodes (21): ApiError, ClientConfig, q(), REDIRECTS, sleep(), baseName(), FileAccess, fileBytes() (+13 more)

### Community 156 - "voice.mjs"
Cohesion: 0.10
Nodes (38): assemble(), itemIds(), imageUri(), BASE_CPS, MAX_TEMPO, MIN_TEMPO, PAUSE_CAP, TARGET_CPS (+30 more)

### Community 158 - "provider-bench.mjs"
Cohesion: 0.08
Nodes (27): args, BENCH_SPECS, compare(), GATES, kindOf(), median(), opt(), outDir (+19 more)

### Community 159 - "PublishTab.tsx"
Cohesion: 0.13
Nodes (20): Finding, PackageDiff, AssetPack(), KIND_NAME, PublishTab(), STATUS_TEXT, when(), errorText() (+12 more)

### Community 160 - "run.mjs"
Cohesion: 0.08
Nodes (37): avg(), f1(), here, judgeOnce(), label, lessons, level(), [mode, ...rest] (+29 more)

### Community 161 - "reviewpass.test.mjs"
Cohesion: 0.14
Nodes (25): CAST_NOTE, assessedBeforeTaught(), clip(), countOf(), coverageIssues(), ISSUE_TYPES, issuesFromText(), MAX_DROPS (+17 more)

### Community 162 - "steps"
Cohesion: 0.07
Nodes (27): env, runs-on, steps, ACADEMY_ADMIN_BASE_URL, ACADEMY_SERVICE_API_KEY, CF_ACCESS_CLIENT_ID, CF_ACCESS_CLIENT_SECRET, GH_TOKEN (+19 more)

### Community 163 - "academy/api.ts"
Cohesion: 0.16
Nodes (12): react-markdown, remark-gfm, academyAPI, API_BASE, APIError, fetchAPI(), AcademyNotification, NotificationBell() (+4 more)

### Community 164 - "_publishPackage.ts"
Cohesion: 0.15
Nodes (14): ASSIGNMENT_COLS, BLOCK_COLS, BuildOptions, canonical(), COURSE_COLS, diffPackages(), LESSON_COLS, MODULE_COLS (+6 more)

### Community 165 - "_videoFirst.ts"
Cohesion: 0.22
Nodes (11): isStarterText(), realChars(), lessonInfo(), clean(), liveGate(), MIN_RECORD_GOALS, MIN_RECORD_POINTS, planRecordGate() (+3 more)

### Community 166 - "publish.ts"
Cohesion: 0.19
Nodes (23): approvedAssets(), contentHash(), currentCheck(), Env, J(), mediaInfoFrom(), onRequestGet(), onRequestOptions() (+15 more)

### Community 167 - "mcp-remote/package.json"
Cohesion: 0.11
Nodes (23): dependencies, jose@^6.3.1, @modelcontextprotocol/sdk@^1.29.0, zod@^3.25.76, description, devDependencies, @cloudflare/workers-types@^5.20261209.1, typescript@^7.0.2 (+15 more)

### Community 168 - "_scriptEdit.ts"
Cohesion: 0.15
Nodes (21): applyScriptEdit(), applyToScene(), cleanEdit(), clone(), Cue, EditResult, has(), isStageScript() (+13 more)

### Community 169 - "_publishCheck.ts"
Cohesion: 0.24
Nodes (10): checkPackage(), KNOWN_BLOCK_TYPES, Level, MIN_TEXT, names(), plain(), REQUIRED_ASSETS, SHORT_TEXT (+2 more)

### Community 170 - "_legalSafety.ts"
Cohesion: 0.14
Nodes (18): ADVICE, CITES, JURIS, LegalFlag, legalFlags(), LegalKind, norm(), scriptParts() (+10 more)

### Community 171 - "plan.ts"
Cohesion: 0.16
Nodes (19): applyDraft(), applyOps(), at(), blankLesson(), blankModule(), clone(), findLesson(), findModule() (+11 more)

### Community 172 - "course-checklist.ts"
Cohesion: 0.21
Nodes (10): Env, onRequestGet(), onRequestOptions(), onRequestPost(), reviewState(), Env, onRequestGet(), onRequestOptions() (+2 more)

### Community 173 - "legalDrafts.test.ts"
Cohesion: 0.13
Nodes (12): cleanReason(), Gate, GATE_NAMES, MAX_REASON, MIN_REASON, REASON_NEEDED, d1(), freshDb() (+4 more)

### Community 174 - "aiEngineLayout.test.tsx"
Cohesion: 0.22
Nodes (6): accounts, admin, engine(), entry(), R, soon

### Community 175 - "academy/lessons.ts"
Cohesion: 0.15
Nodes (16): Env, onRequestOptions(), onRequestPost(), archiveLessonVideos(), COPY_POLICY, copyCourseRules(), MAX_SOURCE_FILE, SourceFile (+8 more)

### Community 176 - "paper.mjs"
Cohesion: 0.17
Nodes (20): cache, fitLine(), FONT_DIR, FONT_FILES, FONTS, noteOverflow(), textWidth(), wrapPx() (+12 more)

### Community 177 - "label.mjs"
Cohesion: 0.23
Nodes (13): files, here, [mode, ...rest], cohensKappa(), compareWithHuman(), fmt(), parseCsv(), pct() (+5 more)

### Community 178 - "_aiBudget.ts"
Cohesion: 0.26
Nodes (13): Budget, budgetFrom(), BudgetState, budgetState(), DEFAULT_FREE_CREDIT_USD, EffectiveBudget, effectiveBudget(), estimateUsd() (+5 more)

### Community 179 - "course-brief.ts"
Cohesion: 0.09
Nodes (35): AiEnv, gemini(), GEMINI_MODELS, Messages, runAi(), discoveryFor(), Env, lessonsOf() (+27 more)

### Community 180 - "compilerOptions"
Cohesion: 0.15
Nodes (12): compilerOptions, esModuleInterop, lib, module, moduleResolution, noEmit, skipLibCheck, strict (+4 more)

### Community 181 - "test-live.mjs"
Cohesion: 0.14
Nodes (9): [a, b], asset, assign, client, dir, keep, png, server (+1 more)

### Community 182 - "steps"
Cohesion: 0.23
Nodes (12): steps, steps, id, name, run, uses, with, working-directory (+4 more)

### Community 184 - "ref_node_assert"
Cohesion: 0.10
Nodes (23): REVIEW_JOB, VIDEO_JOBS, applyChanges(), cleanTerms(), GESTURES, LAYOUTS, NOTE_KINDS, prompt() (+15 more)

### Community 185 - "vite.config.ts"
Cohesion: 0.18
Nodes (8): @tailwindcss/vite@^4.1.14, vite@^6.2.3, @vitejs/plugin-react@^5.0.4, vite@^6.2.3, @tailwindcss/vite, vite, @vitejs/plugin-react, runnerSha

### Community 186 - "ref_node_child_process"
Cohesion: 0.14
Nodes (8): DIR, python, IMAGE, rows, urls, children, shutdown(), start()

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

### Community 191 - "publishEndToEnd.test.ts"
Cohesion: 0.24
Nodes (8): call(), ctx, DEV_ADMIN, devEnv(), INTAKE_KEY, makeAssetPack(), PROD_ADMIN, TEXT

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

### Community 210 - "_orderCheck.ts"
Cohesion: 0.48
Nodes (6): has(), orderCheck(), OrderIssue, phrase(), STOP, words()

### Community 215 - "scripts/resources.mjs"
Cohesion: 0.29
Nodes (3): args, est, probe

### Community 216 - "feedback.ts"
Cohesion: 0.50
Nodes (4): onRequestGet(), onRequestOptions(), onRequestPost(), validateFeedback()

## Knowledge Gaps
- **35 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `newLesson` to `ai-workspaces.ts`, `QuizRunner.tsx`, `Courses.tsx`, `LessonBlockEditor.tsx`, `corsOptionsResponse`, `NotFound.tsx`, `course-assets.ts`, `_exercises.ts`, `_quizEdit.ts`, `package.json`, `courseMemoryEndpoint.test.ts`, `_interactiveVideo.ts`, `CurriculumBuilder.tsx`, `handler.ts`, `src/server.ts`, `CourseWizardPage.tsx`, `video-drafts.ts`, `PublishTab.tsx`, `vitest`, `engineApi.ts`, `_videoFirst.ts`, `_keyVault.ts`, `_scriptEdit.ts`, `_legalSafety.ts`, `legalDrafts.test.ts`, `aiEngineLayout.test.tsx`, `academy/lessons.ts`, `InteractiveVideoPlayer.tsx`, `improve-prompt.ts`, `_aiBudget.ts`, `course-brief.ts`, `VideoAiEditPanel.tsx`, `vite.config.ts`, `CoursePlayer.tsx`, `discovery.ts`, `publishEndToEnd.test.ts`, `ai-quota.ts`, `failures.ts`, `videoWorkflowApi.ts`, `DiscussionPanel.tsx`, `_videoEdit.ts`, `ModalTab.tsx`, `_courseChecklist.ts`, `courseMemoryEndpoint.test.ts`, `video-locales.ts`, `_discovery.ts`, `_videoWorkflow.ts`, `LessonReader.tsx`, `discovery-resources.ts`, `_publishFlow.ts`, `lesson-restructure.ts`, `discoveryApi.ts`, `targets.mjs`, `ai-jobs.ts`?**
  _High betweenness centrality (0.216) - this node is a cross-community bridge._
- **Should `ai-workspaces.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.08018648018648018 - nodes in this community are weakly interconnected._
- **Why does `react` connect `react` to `QuizRunner.tsx`, `Courses.tsx`, `engineApi.ts`, `LessonBlockEditor.tsx`, `App.tsx`, `NotFound.tsx`, `_exercises.ts`, `dependencies`, `package.json`, `newLesson`, `CurriculumBuilder.tsx`, `DiscoveryWorkspacePage.tsx`, `AdminLayout.tsx`, `toast.ts`, `CourseWizardPage.tsx`, `TawkWidget.tsx`, `PublishTab.tsx`, `adminFetch`, `vitest`, `academy/api.ts`, `_scriptEdit.ts`, `LessonPath.tsx`, `main.tsx`, `InteractiveVideoPlayer.tsx`, `VideoAiEditPanel.tsx`, `Certifications.tsx`, `CoursePlayer.tsx`, `videoWorkflowApi.ts`, `DiscussionPanel.tsx`, `ModalTab.tsx`, `LessonReader.tsx`, `lesson-restructure.ts`, `discoveryApi.ts`?**
  _High betweenness centrality (0.148) - this node is a cross-community bridge._
- **Should `Courses.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.06012176560121765 - nodes in this community are weakly interconnected._
- **Why does `lucide-react` connect `react` to `QuizRunner.tsx`, `Courses.tsx`, `engineApi.ts`, `LessonBlockEditor.tsx`, `App.tsx`, `NotFound.tsx`, `_exercises.ts`, `dependencies`, `package.json`, `CurriculumBuilder.tsx`, `DiscoveryWorkspacePage.tsx`, `AdminLayout.tsx`, `toast.ts`, `CourseWizardPage.tsx`, `PublishTab.tsx`, `adminFetch`, `vitest`, `academy/api.ts`, `LessonPath.tsx`, `main.tsx`, `InteractiveVideoPlayer.tsx`, `VideoAiEditPanel.tsx`, `Certifications.tsx`, `CoursePlayer.tsx`, `videoWorkflowApi.ts`, `DiscussionPanel.tsx`, `ModalTab.tsx`, `LessonReader.tsx`, `lesson-restructure.ts`, `discoveryApi.ts`?**
  _High betweenness centrality (0.045) - this node is a cross-community bridge._
- **Should `engineApi.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.0962566844919786 - nodes in this community are weakly interconnected._
- **Should `App.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.08826945412311266 - nodes in this community are weakly interconnected._
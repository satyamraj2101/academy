# Graph Report - academy-main  (2026-12-06)

## Corpus Check
- 547 files · ~461,513 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 24 file(s) not represented in the graph (top: (none) 10, .ttf 4, .stackdump 3)

## Summary
- 3582 nodes · 10108 edges · 155 communities (123 shown, 32 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 50 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `01b8e6e1`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- CoursePlayer.tsx
- prune
- HapticButton
- verifyAcademyUser
- App.tsx
- corsOptionsResponse
- src/index.ts
- NotFound.tsx
- _exercises.ts
- dependencies
- errorResponse
- register.ts
- package.json
- repair.mjs
- verifyAdminRequest
- errorResponse
- 0003_academy_schema.sql
- 0001_initial_schema.sql
- CurriculumBuilder.tsx
- corsOptionsResponse
- discovery.test.mjs
- progress.ts
- discoveryApi.ts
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
- Settings.tsx
- modal_app.py
- 0026_learning_paths.sql
- scripts
- jobs
- service-keys.ts
- ai-engine.ts
- assess.ts
- write-chunked.mjs
- LessonPath.tsx
- academy_audit_log
- academy_discussions
- main.tsx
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
- video-edit.mjs
- _interactiveVideo.ts
- server.mjs
- discovery-draft.ts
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
- lesson-to-script.mjs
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
- AiEnginePage.tsx
- video-edit.mjs
- _courseChecklist.ts
- sfx.mjs
- robot.mjs
- scripts/batch.mjs
- LessonFeedback.tsx
- ReaderProse.tsx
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
- discovery-resources.ts
- stage.mjs
- modal
- _lessonVersions.ts
- studio_tts.py
- studio3d/cards.mjs
- build_page.py
- auth/middleware.ts
- AIAssistantWidget.tsx
- 0033_ai_quota.sql
- compose.mjs
- DiscoveryWorkspacePage.tsx
- provider-test.mjs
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
- llm.py
- measure.mjs
- manifest.json
- captions.mjs
- CourseBuilderPage.tsx
- OutlineTab.tsx
- 0038_course_discovery.sql
- make-video.mjs
- download/[credentialId].ts
- server.ts
- lesson-videos.ts
- WatchTracker
- i18n.ts
- 0040_ai_engine_console.sql
- feedback.ts
- @sentry/react
- 0041_ai_key_vault.sql
- TawkWidget.tsx
- ContractLine.tsx

## God Nodes (most connected - your core abstractions)
1. `verifyAdminRequest()` - 196 edges
2. `corsResponse()` - 190 edges
3. `errorResponse()` - 183 edges
4. `hasPermission()` - 156 edges
5. `errorResponse()` - 138 edges
6. `verifyAcademyUser()` - 129 edges
7. `logAdminAction()` - 128 edges
8. `corsOptionsResponse()` - 127 edges
9. `react` - 125 edges
10. `corsOptionsResponse()` - 121 edges

## Surprising Connections (you probably didn't know these)
- `base()` --calls--> `emptyDoc()`  [EXTRACTED]
  src/test/discoveryDraftApply.test.ts → functions/api/admin/academy/_discovery.ts
- `session()` --calls--> `readiness()`  [EXTRACTED]
  src/test/discoveryScreens.test.tsx → functions/api/admin/academy/_discovery.ts
- `QuizAiPanel()` --indirect_call--> `toQuizQ()`  [INFERRED]
  src/admin/components/builder/QuizAiPanel.tsx → functions/api/admin/academy/_quizEdit.ts
- `CurriculumBuilder()` --calls--> `validateExercise()`  [EXTRACTED]
  src/admin/components/CurriculumBuilder.tsx → functions/api/academy/_exercises.ts
- `make()` --calls--> `validateExercise()`  [EXTRACTED]
  src/test/exerciseComponents.test.tsx → functions/api/academy/_exercises.ts

## Import Cycles
- None detected.

## Communities (155 total, 32 thin omitted)

### Community 0 - "CoursePlayer.tsx"
Cohesion: 0.20
Nodes (21): firstOpenLesson(), @headlessui/react@^2.2.10, dompurify, @headlessui/react, @tanstack/react-query, parseContent(), AIAssistantPanel(), CoursePlayerComponent() (+13 more)

### Community 1 - "prune"
Cohesion: 0.21
Nodes (4): prune(), _size(), PruneTest, scene()

### Community 2 - "HapticButton"
Cohesion: 0.11
Nodes (35): react-helmet-async, academyAPI, API_BASE, APIError, fetchAPI(), AcademyContext, AcademyContextType, useAcademy() (+27 more)

### Community 3 - "verifyAcademyUser"
Cohesion: 0.08
Nodes (27): onRequestDelete(), onRequestOptions(), onRequestPut(), verifyAcademyUser(), onRequestGet(), onRequestOptions(), onRequestPost(), onRequestOptions() (+19 more)

### Community 4 - "App.tsx"
Cohesion: 0.10
Nodes (34): AcademyProvider(), AcademyHomeComponent, AdminAppComponent, App(), AppLayout(), BARE_LAYOUT_ROUTES, CertificationsComponent, CheckoutComponent (+26 more)

### Community 5 - "corsOptionsResponse"
Cohesion: 0.03
Nodes (67): onRequestOptions(), Env, onRequestOptions(), onRequestPatch(), onRequestOptions(), Env, onRequestGet(), onRequestOptions() (+59 more)

### Community 6 - "src/index.ts"
Cohesion: 0.06
Nodes (45): bin, spotclm-academy-mcp, dependencies, @modelcontextprotocol/sdk@^1.12.0, zod@^3.23.8, description, devDependencies, @types/node@^20.14.0 (+37 more)

### Community 7 - "NotFound.tsx"
Cohesion: 0.09
Nodes (42): motion, AssessmentTool(), AssessmentToolProps, Button(), ButtonProps, Size, sizes, Variant (+34 more)

### Community 8 - "_exercises.ts"
Cohesion: 0.05
Nodes (77): addDays(), Base, calcDiscount(), calcRenewal(), choiceLetter(), clamp(), CLOSING_SOON_DAYS, DiscountResult (+69 more)

### Community 9 - "dependencies"
Cohesion: 0.04
Nodes (46): dependencies, bcryptjs@^3.0.3, canvas-confetti@^1.9.4, dompurify@^3.4.11, @hookform/resolvers@^5.4.0, jose@^6.2.3, jszip@^3.10.1, katex@^0.17.0 (+38 more)

### Community 10 - "errorResponse"
Cohesion: 0.12
Nodes (40): onRequestGet(), onRequestOptions(), onRequestPost(), corsResponse(), errorResponse(), onRequestGet(), onRequestOptions(), onRequestPost() (+32 more)

### Community 11 - "register.ts"
Cohesion: 0.11
Nodes (28): onRequestOptions(), onRequestPost(), handleFailedLogin(), onRequestOptions(), onRequestPost(), onRequestGet(), onRequestOptions(), onRequestPatch() (+20 more)

### Community 12 - "package.json"
Cohesion: 0.06
Nodes (43): devDependencies, autoprefixer@^10.4.21, @cloudflare/workers-types@^4.20260629.1, esbuild@^0.25.0, jsdom@^29.1.1, @playwright/test@^1.61.1, tailwindcss@^4.1.14, @testing-library/jest-dom@^6.9.1 (+35 more)

### Community 13 - "repair.mjs"
Cohesion: 0.07
Nodes (55): auditScript(), keyTerms(), onScreen(), REPEATS_WELCOME, screenText(), SHOW_NAMES, SKIP_ACRONYMS, stem() (+47 more)

### Community 14 - "verifyAdminRequest"
Cohesion: 0.06
Nodes (37): Env, onRequestDelete(), onRequestGet(), onRequestPost(), onRequestPut(), Env, onRequestGet(), onRequestOptions() (+29 more)

### Community 15 - "errorResponse"
Cohesion: 0.06
Nodes (97): Env, onRequestDelete(), onRequestGet(), onRequestOptions(), onRequestPost(), Env, onRequestDelete(), onRequestGet() (+89 more)

### Community 16 - "0003_academy_schema.sql"
Cohesion: 0.14
Nodes (24): academy_courses, academy_credit_redemptions, academy_enrollments, academy_modules, academy_payments, academy_quiz_attempts, academy_quiz_questions, academy_quizzes (+16 more)

### Community 17 - "0001_initial_schema.sql"
Cohesion: 0.12
Nodes (22): activity_events, admin_audit_log, admin_users, assessment_submissions, chat_messages, chat_sessions, email_audit, email_templates (+14 more)

### Community 18 - "CurriculumBuilder.tsx"
Cohesion: 0.08
Nodes (33): CourseVideosBar(), DraftLite, LessonLite, lessonsNeedingVideo(), MIN_TEXT, ModuleLite, Row, summarise() (+25 more)

### Community 19 - "corsOptionsResponse"
Cohesion: 0.06
Nodes (32): onRequestGet(), onRequestOptions(), onRequestOptions(), onRequestPost(), corsOptionsResponse(), onRequestGet(), onRequestOptions(), onRequestGet() (+24 more)

### Community 20 - "discovery.test.mjs"
Cohesion: 0.08
Nodes (57): analyzeResource(), arr(), CHUNK_CHARS, cleanPiece(), dedupe(), fnv(), line(), MAX_CHUNKS (+49 more)

### Community 21 - "progress.ts"
Cohesion: 0.18
Nodes (20): awardBadge(), awardPoints(), BADGE_SLUGS, onCertificateIssued(), onCourseCompleted(), onLessonCompleted(), onQuizPassed(), POINTS (+12 more)

### Community 22 - "discoveryApi.ts"
Cohesion: 0.07
Nodes (52): DiscoveryDoc, DLesson, DNote, DTerm, LEVELS, Op, Readiness, AgentStore (+44 more)

### Community 23 - "AdminLayout.tsx"
Cohesion: 0.13
Nodes (18): academyNavItems, AdminLayout(), bottomNavItems, navItems, PermissionGate(), RoleGate(), AdminAuthContext, AdminAuthProvider() (+10 more)

### Community 24 - "InstructorCourseBuilder.tsx"
Cohesion: 0.13
Nodes (16): instructorAPI, Block, BlockType, Course, InstructorAssignmentBlock(), InstructorCourseBuilderComponent(), InstructorLessonEditor(), InstructorQuizBlock() (+8 more)

### Community 25 - "CourseWizardPage.tsx"
Cohesion: 0.09
Nodes (40): CloudCourseBuild(), CourseJob, KIND, mins(), RecentBuilds(), BriefFields, BriefStrength, briefStrength() (+32 more)

### Community 26 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, allowImportingTsExtensions, allowJs, experimentalDecorators, isolatedModules, jsx, lib, module (+8 more)

### Community 27 - "Env"
Cohesion: 0.21
Nodes (11): Env, onRequestGet(), onRequestOptions(), onRequestOptions(), onRequestPost(), onRequestOptions(), onRequestPost(), awardReferralCommission() (+3 more)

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
Cohesion: 0.09
Nodes (43): AiTextChange(), Props, AssignmentBlockEditor(), AssignmentBlockEditorProps, AssignmentTemplate, BlockType, LessonBlockEditor(), LessonBlockEditorProps (+35 more)

### Community 33 - "Settings.tsx"
Cohesion: 0.27
Nodes (8): apply(), current, listeners, setTheme(), subscribe(), Theme, useTheme(), SettingsComponent()

### Community 34 - "modal_app.py"
Cohesion: 0.10
Nodes (18): build_from_script(), _build_from_script(), build_lesson(), _build_stage(), build_stage_from_script(), drain_video_jobs(), _local_node(), main() (+10 more)

### Community 35 - "0026_learning_paths.sql"
Cohesion: 0.36
Nodes (8): academy_course_prerequisites, academy_learning_path_courses, academy_learning_paths, academy_peer_reviews, idx_lp_courses_path, idx_peer_reviews_reviewer, idx_peer_reviews_submission, idx_prereqs_course

### Community 36 - "scripts"
Cohesion: 0.22
Nodes (9): scripts, build, build:pages, clean, deploy:dev, deploy:prod, dev, lint (+1 more)

### Community 38 - "service-keys.ts"
Cohesion: 0.32
Nodes (7): Env, generateApiKey(), hashApiKey(), onRequestDelete(), onRequestGet(), onRequestOptions(), onRequestPost()

### Community 39 - "ai-engine.ts"
Cohesion: 0.06
Nodes (78): CHECK_JOB, day(), Env, isService(), j(), onRequestGet(), onRequestPost(), AccountCapacity (+70 more)

### Community 40 - "assess.ts"
Cohesion: 0.29
Nodes (6): CORS, Env, generateLocalMockAssessment(), onRequestPost(), @google/genai@^2.4.0, @google/genai

### Community 41 - "write-chunked.mjs"
Cohesion: 0.07
Nodes (60): args, BENCH_SPECS, compare(), GATES, kindOf(), median(), opt(), outDir (+52 more)

### Community 42 - "LessonPath.tsx"
Cohesion: 0.25
Nodes (12): activeStepAt(), buildPath(), doneCount(), PathInput, PathStep, STEP_LABEL, StepId, StepState (+4 more)

### Community 43 - "academy_audit_log"
Cohesion: 0.29
Nodes (6): academy_audit_log, idx_audit_action, idx_audit_actor, idx_audit_created_at, idx_courses_published, idx_users_created_at

### Community 44 - "academy_discussions"
Cohesion: 0.31
Nodes (6): academy_discussions, idx_discussions_course, idx_discussions_lesson, academy_discussion_upvotes, idx_discussion_upvotes_discussion, idx_discussions_lesson_time

### Community 45 - "main.tsx"
Cohesion: 0.13
Nodes (9): react-dom, react-router-dom, ErrorBoundary, Props, State, Toast(), getSessionId(), useTracking() (+1 more)

### Community 46 - "InteractiveVideoPlayer.tsx"
Cohesion: 0.11
Nodes (35): IndooFace(), InteractiveVideoPlayer(), OPEN_VIDEO_QUESTION, Props, SavePayload, SHORTCUTS, Side, SkipIcon() (+27 more)

### Community 47 - "gemini-generate.ts"
Cohesion: 0.40
Nodes (5): buildPrompt(), Env, Mode, onRequestOptions(), onRequestPost()

### Community 48 - "render.mjs"
Cohesion: 0.13
Nodes (23): args, opts, scriptPath, { timeline }, { item, opts }, [itemPath, cacheRoot], buildVideo(), ff() (+15 more)

### Community 49 - "_quizEdit.ts"
Cohesion: 0.05
Nodes (59): AiEnv, gemini(), GEMINI_MODELS, Messages, runAi(), takeSlot(), Env, Env (+51 more)

### Community 50 - "academy_orders"
Cohesion: 0.60
Nodes (5): academy_coupons, academy_orders, idx_coupons_code, idx_orders_provider_id, idx_orders_user

### Community 51 - "VideoAiEditPanel.tsx"
Cohesion: 0.31
Nodes (7): Field(), isWelcome(), Props, Scene, Script, setIn(), VideoScenesEditor()

### Community 52 - "ai.mjs"
Cohesion: 0.05
Nodes (71): args, est, probe, accountsFor(), adapters, addUsage(), AiError, attempt() (+63 more)

### Community 53 - "lucide-react"
Cohesion: 0.11
Nodes (23): ACADEMY_CERTIFICATIONS, ACADEMY_COURSES, Certification, Course, CertificateSheet(), Props, LIFECYCLE_STOPS, LifecycleLine() (+15 more)

### Community 57 - "0007_lms_expanded.sql"
Cohesion: 0.60
Nodes (4): academy_assignment_submissions, academy_assignments, academy_certificates, idx_cert_number

### Community 58 - "0019_course_builder_modules.sql"
Cohesion: 0.60
Nodes (4): academy_assets, academy_lesson_sections, idx_assets_instructor, idx_sections_lesson

### Community 59 - "video-edit.mjs"
Cohesion: 0.07
Nodes (39): all, args, course, api(), apiBinary(), BASE, claimJob(), patchJob() (+31 more)

### Community 60 - "_interactiveVideo.ts"
Cohesion: 0.08
Nodes (52): evaluate(), gradeAnswers(), GradedAnswers, isNum(), MAX_RANGES, mergeRanges(), MIN_WATCHED, normaliseRanges() (+44 more)

### Community 61 - "server.mjs"
Cohesion: 0.19
Nodes (24): ACADEMY_BASE, academyConfigured(), body(), CACHE, createProject(), genJobs, HERE, jobs (+16 more)

### Community 62 - "discovery-draft.ts"
Cohesion: 0.18
Nodes (16): Env, onRequestOptions(), onRequestPost(), APPROACHES, clamp(), cleanOptions(), DEPTH_FACTOR, DEPTHS (+8 more)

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
Cohesion: 0.26
Nodes (12): Env, onRequestGet(), onRequestOptions(), onRequestPost(), today(), MAX_COOLDOWN_MS, MAX_KEYS, parseKeys() (+4 more)

### Community 70 - "scene.test.mjs"
Cohesion: 0.27
Nodes (12): WAVE_POINTS, HOLD, stationSvg(), clamp01(), routeCard(), ship(), smooth(), streaks() (+4 more)

### Community 73 - "lesson-to-script.mjs"
Cohesion: 0.06
Nodes (45): args, [courseId, lessonId, out], args, [courseId, outDir, ids], introAt, results, sleepMax, checkEditedScript() (+37 more)

### Community 74 - "video/scene.mjs"
Cohesion: 0.23
Nodes (26): bullets(), clamp01(), compare(), ease(), esc(), fitFs(), fitList(), fitTitle() (+18 more)

### Community 87 - "videoWorkflowApi.ts"
Cohesion: 0.09
Nodes (42): BRIEF_BUDGET, commentsFromLearnerFeedback(), DraftStatus, MAX_ANSWER, MAX_COMMENT, MAX_NOTE, CourseBriefPanel(), filled() (+34 more)

### Community 88 - "react"
Cohesion: 0.07
Nodes (63): lucide-react, react, AdminApp(), AdminAppInner(), ActivityFeed(), Event, eventConfig, timeAgo() (+55 more)

### Community 89 - "DiscussionPanel.tsx"
Cohesion: 0.22
Nodes (13): cleanVideoId(), cleanVideoTime(), MAX_MESSAGE, MAX_VIDEO_SECONDS, nearMoment(), orderThreads(), postTiming(), ThreadOrder (+5 more)

### Community 90 - "oracle-runner/package.json"
Cohesion: 0.08
Nodes (32): dependencies, @dicebear/core@^9.4.3, @dicebear/open-peeps@^9.4.2, dictionary-en@^4.0.0, jszip@^3.10.1, kokoro-js@^1.2.1, mammoth@^1.8.0, nspell@^2.1.5 (+24 more)

### Community 91 - "ai-jobs.ts"
Cohesion: 0.12
Nodes (21): Env, onRequestOptions(), onRequestPost(), Env, j(), JOB_TYPES, onRequestGet(), onRequestOptions() (+13 more)

### Community 92 - "voice-demo.mjs"
Cohesion: 0.16
Nodes (14): chunkText(), load(), synth(), wavBuffer(), SAMPLES, t0, [voice, out], CLEAN (+6 more)

### Community 93 - "prerender.mjs"
Cohesion: 0.15
Nodes (12): content, lines, services, baseHtml, buildHtml(), distDir, indexPath, pages (+4 more)

### Community 94 - "AiEnginePage.tsx"
Cohesion: 0.29
Nodes (16): Chip(), errorText(), AddAccount(), ago(), AiEnginePage(), CapField(), Jobs(), KeyCell() (+8 more)

### Community 95 - "video-edit.mjs"
Cohesion: 0.08
Nodes (35): complete(), estimateTokens(), generateJson(), generateText(), GROQ_DEVELOPER, reviewEnabled(), stripFences(), assertConfigured() (+27 more)

### Community 96 - "_courseChecklist.ts"
Cohesion: 0.14
Nodes (21): Env, onRequestGet(), onRequestOptions(), onRequestPost(), buildChecklist(), ChecklistItem, CourseFacts, LessonFacts (+13 more)

### Community 97 - "sfx.mjs"
Cohesion: 0.23
Nodes (10): BUILD, mixSfx(), placeEvents(), RATE, rmsAt(), sceneEvents(), sound(), SOUNDS (+2 more)

### Community 98 - "robot.mjs"
Cohesion: 0.26
Nodes (12): clem(), GESTURES, indoo(), indooEye(), joint(), limb(), NAMES, reach() (+4 more)

### Community 99 - "scripts/batch.mjs"
Cohesion: 0.12
Nodes (27): [cmd, ...rest], course, dir, ids(), lessons, opt(), root, save() (+19 more)

### Community 100 - "LessonFeedback.tsx"
Cohesion: 0.10
Nodes (20): FEEDBACK_CATEGORIES, MAX_FEEDBACK, chapterAt(), formatTime(), ASK_IN_QA, clearVideoClock(), idle, listeners (+12 more)

### Community 101 - "ReaderProse.tsx"
Cohesion: 0.17
Nodes (17): draw(), hydrateDiagrams(), MermaidDiagram(), renderMermaid(), themeFor(), useIsDark(), naturalSize(), normalizeMermaid() (+9 more)

### Community 102 - "enrollments/index.ts"
Cohesion: 0.29
Nodes (7): onRequestGet(), onRequestOptions(), onRequestGet(), onRequestOptions(), onRequestPost(), getUnmetPrerequisites(), UnmetPrerequisite

### Community 103 - "_discovery.ts"
Cohesion: 0.06
Nodes (76): onRequestOptions(), onRequestPost(), AI_INSTRUCTIONS, applyOps(), BriefAnswer, briefAnswersFrom(), bullets(), Change (+68 more)

### Community 104 - "_videoWorkflow.ts"
Cohesion: 0.08
Nodes (48): batched(), seed(), discoveryFor(), lessonsOf(), onRequestGet(), onRequestOptions(), onRequestPost(), onRequestPut() (+40 more)

### Community 105 - "classroom.py"
Cohesion: 0.18
Nodes (23): _aim(), box(), build_indoo(), build_lights(), build_lily(), build_room(), build_ship_lights(), build_ship_room() (+15 more)

### Community 106 - "LessonReader.tsx"
Cohesion: 0.14
Nodes (25): ChecklistRow, LessonChecklist(), Props, ProgressRing(), Props, Card, LessonReader(), loadRead() (+17 more)

### Community 107 - "discovery-resources.ts"
Cohesion: 0.19
Nodes (13): LIMITS, ACCEPT, AiBinding, cleanSubtitles(), decodeEntities(), docxText(), ENTITIES, Extracted (+5 more)

### Community 111 - "stage/cards.mjs"
Cohesion: 0.27
Nodes (24): anatomy(), AVATAR, cast(), define(), hook(), idle(), quiz(), SHAPE (+16 more)

### Community 112 - "discovery-resources.ts"
Cohesion: 0.32
Nodes (11): Env, onRequestDelete(), onRequestGet(), onRequestOptions(), onRequestPatch(), onRequestPost(), room(), str() (+3 more)

### Community 113 - "stage.mjs"
Cohesion: 0.13
Nodes (17): IDLE_CARD, clamp(), DIR, ease(), FONT_DIR, FONTS, H, png() (+9 more)

### Community 114 - "modal"
Cohesion: 0.19
Nodes (4): main(), main(), main(), probe()

### Community 115 - "_lessonVersions.ts"
Cohesion: 0.33
Nodes (10): describeSnapshot(), MAX_SNAPSHOT_CHARS, MAX_VERSIONS, norm(), replaceSections(), sameSnapshot(), SectionSnap, snapshotJson() (+2 more)

### Community 116 - "studio_tts.py"
Cohesion: 0.13
Nodes (9): main(), _seed(), _similarity(), speak(), heard(), make(), _speech_seconds(), _stretch() (+1 more)

### Community 117 - "studio3d/cards.mjs"
Cohesion: 0.21
Nodes (19): BRAND, cometMark(), anatomy(), badge(), C, cards, consoleTex(), FONTS (+11 more)

### Community 119 - "auth/middleware.ts"
Cohesion: 0.10
Nodes (19): GeneratedQuestion, onRequestOptions(), onRequestPost(), onRequestOptions(), onRequestPost(), AcademyContext, AcademyUser, getCookie() (+11 more)

### Community 120 - "AIAssistantWidget.tsx"
Cohesion: 0.25
Nodes (7): react-markdown, remark-gfm, AIAssistantWidgetProps, Message, AIAssistantPanelProps, Message, PracticeQuestion

### Community 122 - "compose.mjs"
Cohesion: 0.13
Nodes (17): cards, clamp(), ease(), FONTS, frame(), frames, here(), plateE (+9 more)

### Community 123 - "DiscoveryWorkspacePage.tsx"
Cohesion: 0.08
Nodes (45): DModule, newId(), uniqueId(), DraftOptions, AgentTab(), useAgentStore(), applyFill(), BriefUpload() (+37 more)

### Community 124 - "provider-test.mjs"
Cohesion: 0.12
Nodes (13): all, args, counts, course, env, n, outDir, report (+5 more)

### Community 125 - "exercise-progress.ts"
Cohesion: 0.52
Nodes (6): parseExercise(), lessonExercises(), onRequestGet(), onRequestOptions(), onRequestPost(), view()

### Community 126 - "ref_node_fs"
Cohesion: 0.08
Nodes (37): r, scenes, st, t0, tl, v, assemble(), args (+29 more)

### Community 127 - "0034_lesson_reviews_versions.sql"
Cohesion: 0.67
Nodes (3): academy_lesson_reviews, academy_lesson_versions, idx_lesson_versions_lesson

### Community 128 - "QuizRunner.tsx"
Cohesion: 0.25
Nodes (11): Answers, Props, QuizRunner(), Result, answeredCount(), isAnswered(), Q, QuizAnswer (+3 more)

### Community 130 - "readingPrefs.ts"
Cohesion: 0.21
Nodes (17): CAPTION_STEPS, clampStep(), DEFAULT_CAPTION_STEP, DEFAULT_PREFS, DEFAULT_TEXT_STEP, emit(), listeners, load() (+9 more)

### Community 131 - "render.py"
Cohesion: 0.24
Nodes (6): bubble(), finish(), font(), main(), make_textures(), render()

### Community 132 - "VideoQuestionsEditor.tsx"
Cohesion: 0.36
Nodes (9): QuestionCard(), VideoQuestionsEditor(), MAX_OPTIONS, MIN_OPTIONS, Question, questionProblems(), removeOption(), withQuestion() (+1 more)

### Community 133 - "voice_lab.py"
Cohesion: 0.31
Nodes (5): chatterbox(), dia(), main(), _wav_bytes(), zonos()

### Community 134 - "0037_video_workflow.sql"
Cohesion: 0.33
Nodes (9): academy_content_feedback, academy_course_briefs, academy_video_drafts, idx_content_feedback_course, idx_content_feedback_lesson, idx_content_feedback_user, idx_course_briefs_course, idx_video_drafts_course (+1 more)

### Community 136 - "measure.mjs"
Cohesion: 0.33
Nodes (8): cache, collectOverflows(), fitLine(), FONT_DIR, FONTS, noteOverflow(), textWidth(), wrapPx()

### Community 137 - "manifest.json"
Cohesion: 0.25
Nodes (7): indooSize, plate, h, screen, w, soomyFace, spriteSize

### Community 138 - "captions.mjs"
Cohesion: 0.71
Nodes (5): captionCues(), cuesForText(), deClm(), squash(), wrapLines()

### Community 139 - "CourseBuilderPage.tsx"
Cohesion: 0.09
Nodes (29): AiStudioTab(), GeneratedQuestion, LessonOption, Mode, Module, Asset, AssetManagerModal(), AssetManagerModalProps (+21 more)

### Community 140 - "OutlineTab.tsx"
Cohesion: 0.22
Nodes (15): newLesson(), newModule(), dot(), move(), OutlineTab(), Sel, OverviewTab(), Field() (+7 more)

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
Cohesion: 0.10
Nodes (16): compression@^1.8.1, dotenv@^17.2.3, express@^5.2.1, helmet@^8.2.0, @tailwindcss/vite@^4.1.14, vite@^6.2.3, @vitejs/plugin-react@^5.0.4, vite@^6.2.3 (+8 more)

### Community 145 - "lesson-videos.ts"
Cohesion: 0.38
Nodes (6): buildVideoContent(), safeSrc(), Env, onRequestOptions(), onRequestPatch(), onRequestPost()

### Community 147 - "i18n.ts"
Cohesion: 0.25
Nodes (7): i18next@^26.3.4, i18next-browser-languagedetector@^8.2.1, react-i18next@^17.0.8, i18next, i18next-browser-languagedetector, react-i18next, resources

### Community 148 - "0040_ai_engine_console.sql"
Cohesion: 0.50
Nodes (4): academy_ai_accounts, academy_ai_engine_state, academy_ai_usage_daily, idx_ai_usage_daily_day

### Community 149 - "feedback.ts"
Cohesion: 0.67
Nodes (3): onRequestOptions(), onRequestPost(), validateFeedback()

## Knowledge Gaps
- **32 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `package.json` to `QuizRunner.tsx`, `readingPrefs.ts`, `VideoQuestionsEditor.tsx`, `_exercises.ts`, `OutlineTab.tsx`, `server.ts`, `CurriculumBuilder.tsx`, `CourseWizardPage.tsx`, `ai-engine.ts`, `LessonPath.tsx`, `InteractiveVideoPlayer.tsx`, `_quizEdit.ts`, `VideoAiEditPanel.tsx`, `_interactiveVideo.ts`, `discovery-draft.ts`, `ai-quota.ts`, `videoWorkflowApi.ts`, `DiscussionPanel.tsx`, `ai-jobs.ts`, `_courseChecklist.ts`, `LessonFeedback.tsx`, `_discovery.ts`, `_videoWorkflow.ts`, `LessonReader.tsx`, `discovery-resources.ts`, `_lessonVersions.ts`, `DiscoveryWorkspacePage.tsx`?**
  _High betweenness centrality (0.160) - this node is a cross-community bridge._
- **Should `HapticButton` be split into smaller, more focused modules?**
  _Cohesion score 0.10638297872340426 - nodes in this community are weakly interconnected._
- **Why does `react` connect `react` to `QuizRunner.tsx`, `CoursePlayer.tsx`, `HapticButton`, `readingPrefs.ts`, `VideoQuestionsEditor.tsx`, `App.tsx`, `NotFound.tsx`, `_exercises.ts`, `dependencies`, `CourseBuilderPage.tsx`, `package.json`, `OutlineTab.tsx`, `CurriculumBuilder.tsx`, `discoveryApi.ts`, `AdminLayout.tsx`, `InstructorCourseBuilder.tsx`, `CourseWizardPage.tsx`, `TawkWidget.tsx`, `ContractLine.tsx`, `adminFetch`, `Settings.tsx`, `LessonPath.tsx`, `main.tsx`, `InteractiveVideoPlayer.tsx`, `VideoAiEditPanel.tsx`, `lucide-react`, `videoWorkflowApi.ts`, `DiscussionPanel.tsx`, `AiEnginePage.tsx`, `LessonFeedback.tsx`, `ReaderProse.tsx`, `LessonReader.tsx`, `AIAssistantWidget.tsx`, `DiscoveryWorkspacePage.tsx`?**
  _High betweenness centrality (0.099) - this node is a cross-community bridge._
- **Should `verifyAcademyUser` be split into smaller, more focused modules?**
  _Cohesion score 0.07807807807807808 - nodes in this community are weakly interconnected._
- **Why does `lucide-react` connect `react` to `QuizRunner.tsx`, `CoursePlayer.tsx`, `HapticButton`, `VideoQuestionsEditor.tsx`, `App.tsx`, `NotFound.tsx`, `_exercises.ts`, `dependencies`, `CourseBuilderPage.tsx`, `package.json`, `OutlineTab.tsx`, `CurriculumBuilder.tsx`, `discoveryApi.ts`, `AdminLayout.tsx`, `InstructorCourseBuilder.tsx`, `CourseWizardPage.tsx`, `adminFetch`, `Settings.tsx`, `LessonPath.tsx`, `main.tsx`, `InteractiveVideoPlayer.tsx`, `VideoAiEditPanel.tsx`, `lucide-react`, `videoWorkflowApi.ts`, `DiscussionPanel.tsx`, `AiEnginePage.tsx`, `LessonFeedback.tsx`, `ReaderProse.tsx`, `LessonReader.tsx`, `AIAssistantWidget.tsx`, `DiscoveryWorkspacePage.tsx`?**
  _High betweenness centrality (0.066) - this node is a cross-community bridge._
- **Should `App.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.10241820768136557 - nodes in this community are weakly interconnected._
- **Should `corsOptionsResponse` be split into smaller, more focused modules?**
  _Cohesion score 0.03384968445209409 - nodes in this community are weakly interconnected._
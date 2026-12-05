# Graph Report - academy-main  (2026-11-27)

## Corpus Check
- 388 files · ~262,410 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 21 file(s) not represented in the graph (top: (none) 7, .ttf 4, .stackdump 3)

## Summary
- 2228 nodes · 6126 edges · 130 communities (101 shown, 29 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 14 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `6f0abbf7`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- CoursePlayer.tsx
- prune
- react
- errorResponse
- App.tsx
- corsOptionsResponse
- src/index.ts
- NotFound.tsx
- ExerciseSection.tsx
- dependencies
- errorResponse
- register.ts
- package.json
- _exercises.ts
- verifyAdminRequest
- errorResponse
- 0003_academy_schema.sql
- 0001_initial_schema.sql
- CurriculumBuilder.tsx
- corsOptionsResponse
- corsResponse
- progress.ts
- server.ts
- AdminLayout.tsx
- InstructorCourseBuilder.tsx
- prerender.mjs
- compilerOptions
- Env
- import-zip.ts
- compilerOptions
- academy_users
- academy_lessons
- adminFetch
- vitest
- _node
- 0026_learning_paths.sql
- scripts
- modal_app.py
- service-keys.ts
- verifyAccessJwt.ts
- assess.ts
- i18n.ts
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
- Dashboard.tsx
- enquiry.ts
- subscribe.ts
- track.ts
- 0007_lms_expanded.sql
- 0019_course_builder_modules.sql
- Certifications.tsx
- video-progress.ts
- server.mjs
- QuizAiPanel.tsx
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
- function
- CourseWizardPage.tsx
- react
- CourseVideosBar.tsx
- oracle-runner/package.json
- ai-jobs.ts
- voice-demo.mjs
- robot.mjs
- jobs.mjs
- api.mjs
- _courseChecklist.ts
- sfx.mjs
- DashboardPage.tsx
- scripts.mjs
- edits.mjs
- MermaidDiagram.tsx
- enrollments/index.ts
- LeakCalculator.tsx
- useTheme.ts
- CourseBuilderPage.tsx
- AIAssistantPanel.tsx
- redemptions.ts
- 0030_ai_jobs.sql
- 0031_video_progress.sql
- 0032_ai_usage.sql
- TawkWidget.tsx
- _improvePrompt.ts
- modal_smoke.py
- _lessonVersions.ts
- course-checklist.ts
- _lessonEdit.ts
- 0033_ai_quota.sql
- improve-prompt.ts
- toast.ts
- Button.tsx
- exercise-progress.ts
- dev.mjs
- 0034_lesson_reviews_versions.sql
- ContractLine.tsx
- 0035_exercise_progress.sql

## God Nodes (most connected - your core abstractions)
1. `verifyAdminRequest()` - 164 edges
2. `corsResponse()` - 159 edges
3. `errorResponse()` - 151 edges
4. `errorResponse()` - 133 edges
5. `hasPermission()` - 125 edges
6. `verifyAcademyUser()` - 124 edges
7. `corsOptionsResponse()` - 117 edges
8. `corsOptionsResponse()` - 109 edges
9. `logAdminAction()` - 105 edges
10. `corsResponse()` - 105 edges

## Surprising Connections (you probably didn't know these)
- `QuizAiPanel()` --indirect_call--> `toQuizQ()`  [INFERRED]
  src/admin/components/builder/QuizAiPanel.tsx → functions/api/admin/academy/_quizEdit.ts
- `ExerciseBlockEditor()` --calls--> `validateExercise()`  [EXTRACTED]
  src/admin/components/builder/ExerciseBlockEditor.tsx → functions/api/academy/_exercises.ts
- `CurriculumBuilder()` --calls--> `validateExercise()`  [EXTRACTED]
  src/admin/components/CurriculumBuilder.tsx → functions/api/academy/_exercises.ts
- `make()` --calls--> `validateExercise()`  [EXTRACTED]
  src/test/exerciseComponents.test.tsx → functions/api/academy/_exercises.ts
- `ok()` --calls--> `validateExercise()`  [EXTRACTED]
  src/test/exercises.test.ts → functions/api/academy/_exercises.ts

## Import Cycles
- None detected.

## Communities (130 total, 29 thin omitted)

### Community 0 - "CoursePlayer.tsx"
Cohesion: 0.21
Nodes (20): dompurify, @tanstack/react-query, OPEN_VIDEO_QUESTION, SavePayload, parseContent(), AIAssistantPanel(), CoursePlayerComponent(), RailButton() (+12 more)

### Community 1 - "prune"
Cohesion: 0.21
Nodes (4): prune(), _size(), PruneTest, scene()

### Community 2 - "react"
Cohesion: 0.11
Nodes (31): react-helmet-async, academyAPI, API_BASE, APIError, fetchAPI(), AcademyContext, AcademyContextType, useAcademy() (+23 more)

### Community 3 - "errorResponse"
Cohesion: 0.07
Nodes (42): onRequestDelete(), onRequestPut(), onRequestGet(), onRequestOptions(), onRequestPost(), onRequestGet(), onRequestOptions(), onRequestPatch() (+34 more)

### Community 4 - "App.tsx"
Cohesion: 0.09
Nodes (37): AcademyProvider(), AcademyHomeComponent, AdminAppComponent, App(), AppLayout(), BARE_LAYOUT_ROUTES, CertificationsComponent, CheckoutComponent (+29 more)

### Community 5 - "corsOptionsResponse"
Cohesion: 0.04
Nodes (55): Env, onRequestOptions(), onRequestPatch(), onRequestOptions(), Env, onRequestGet(), onRequestOptions(), Env (+47 more)

### Community 6 - "src/index.ts"
Cohesion: 0.06
Nodes (45): bin, spotclm-academy-mcp, dependencies, @modelcontextprotocol/sdk@^1.12.0, zod@^3.23.8, description, devDependencies, @types/node@^20.14.0 (+37 more)

### Community 7 - "NotFound.tsx"
Cohesion: 0.11
Nodes (35): motion, AssessmentTool(), AssessmentToolProps, EnquiryForm(), EnquiryFormProps, getAudioContext(), HapticButtonProps, hapticSettings (+27 more)

### Community 8 - "ExerciseSection.tsx"
Cohesion: 0.11
Nodes (33): ExerciseKind, ExerciseProgress, Grade, num(), parseExercise(), parseRedFlag(), Draft, ExerciseBlockEditor() (+25 more)

### Community 9 - "dependencies"
Cohesion: 0.04
Nodes (47): dependencies, bcryptjs@^3.0.3, canvas-confetti@^1.9.4, dompurify@^3.4.11, @headlessui/react@^2.2.10, @hookform/resolvers@^5.4.0, jose@^6.2.3, jszip@^3.10.1 (+39 more)

### Community 10 - "errorResponse"
Cohesion: 0.09
Nodes (44): AcademyContext, corsResponse(), onRequestGet(), onRequestOptions(), onRequestGet(), onRequestOptions(), onRequestPost(), onRequestOptions() (+36 more)

### Community 11 - "register.ts"
Cohesion: 0.12
Nodes (25): onRequestOptions(), onRequestPost(), handleFailedLogin(), onRequestOptions(), onRequestPost(), hashIp(), logAcademyAction(), generateReferralCode() (+17 more)

### Community 12 - "package.json"
Cohesion: 0.07
Nodes (37): devDependencies, autoprefixer@^10.4.21, @cloudflare/workers-types@^4.20260629.1, esbuild@^0.25.0, jsdom@^29.1.1, @playwright/test@^1.61.1, tailwindcss@^4.1.14, tsx@^4.21.0 (+29 more)

### Community 13 - "_exercises.ts"
Cohesion: 0.08
Nodes (32): Base, calcDiscount(), calcRenewal(), clamp(), CLOSING_SOON_DAYS, DiscountResult, Exercise, EXERCISE_KINDS (+24 more)

### Community 14 - "verifyAdminRequest"
Cohesion: 0.11
Nodes (23): Env, onRequestDelete(), onRequestGet(), onRequestOptions(), onRequestPost(), Env, onRequestDelete(), onRequestGet() (+15 more)

### Community 15 - "errorResponse"
Cohesion: 0.05
Nodes (79): Env, onRequestDelete(), onRequestGet(), onRequestOptions(), onRequestPost(), Env, onRequestDelete(), onRequestGet() (+71 more)

### Community 16 - "0003_academy_schema.sql"
Cohesion: 0.14
Nodes (24): academy_courses, academy_credit_redemptions, academy_enrollments, academy_modules, academy_payments, academy_quiz_attempts, academy_quiz_questions, academy_quizzes (+16 more)

### Community 17 - "0001_initial_schema.sql"
Cohesion: 0.12
Nodes (22): activity_events, admin_audit_log, admin_users, assessment_submissions, chat_messages, chat_sessions, email_audit, email_templates (+14 more)

### Community 18 - "CurriculumBuilder.tsx"
Cohesion: 0.13
Nodes (22): LessonBlock, LessonHistory(), Section, stamp(), Version, LessonReviewControl(), Review, ReviewBadge() (+14 more)

### Community 19 - "corsOptionsResponse"
Cohesion: 0.07
Nodes (36): onRequestOptions(), onRequestGet(), onRequestOptions(), GeneratedQuestion, onRequestOptions(), onRequestPost(), onRequestOptions(), onRequestPost() (+28 more)

### Community 20 - "corsResponse"
Cohesion: 0.09
Nodes (29): Env, onRequestGet(), onRequestOptions(), onRequestPost(), recomputeQuizAttemptScore(), Env, onRequestDelete(), onRequestGet() (+21 more)

### Community 21 - "progress.ts"
Cohesion: 0.18
Nodes (20): awardBadge(), awardPoints(), BADGE_SLUGS, onCertificateIssued(), onCourseCompleted(), onLessonCompleted(), onQuizPassed(), POINTS (+12 more)

### Community 22 - "server.ts"
Cohesion: 0.10
Nodes (16): compression@^1.8.1, dotenv@^17.2.3, express@^5.2.1, helmet@^8.2.0, @tailwindcss/vite@^4.1.14, vite@^6.2.3, @vitejs/plugin-react@^5.0.4, vite@^6.2.3 (+8 more)

### Community 23 - "AdminLayout.tsx"
Cohesion: 0.12
Nodes (19): react, academyNavItems, AdminLayout(), bottomNavItems, navItems, PermissionGate(), RoleGate(), AdminAuthContext (+11 more)

### Community 24 - "InstructorCourseBuilder.tsx"
Cohesion: 0.15
Nodes (14): instructorAPI, Block, BlockType, Course, InstructorAssignmentBlock(), InstructorCourseBuilderComponent(), InstructorLessonEditor(), InstructorQuizBlock() (+6 more)

### Community 25 - "prerender.mjs"
Cohesion: 0.15
Nodes (12): content, lines, services, baseHtml, buildHtml(), distDir, indexPath, pages (+4 more)

### Community 26 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, allowImportingTsExtensions, allowJs, experimentalDecorators, isolatedModules, jsx, lib, module (+8 more)

### Community 27 - "Env"
Cohesion: 0.25
Nodes (10): Env, onRequestOptions(), onRequestPost(), awardReferralCommission(), clawbackReferralCredits(), onRequestGet(), escapeHtml(), generateCertificateHtml() (+2 more)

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
Cohesion: 0.10
Nodes (36): AiStudioTab(), GeneratedQuestion, LessonOption, Mode, Module, AiTextChange(), Props, Asset (+28 more)

### Community 33 - "vitest"
Cohesion: 0.29
Nodes (6): @testing-library/jest-dom@^6.9.1, @testing-library/react@^16.3.2, vitest@^4.1.9, @testing-library/jest-dom, @testing-library/react, vitest

### Community 34 - "_node"
Cohesion: 0.18
Nodes (9): fetch_wiki_logo(), _build_from_script(), build_lesson(), drain_video_jobs(), _node(), render_item(), _run_video_edit(), beat() (+1 more)

### Community 35 - "0026_learning_paths.sql"
Cohesion: 0.36
Nodes (8): academy_course_prerequisites, academy_learning_path_courses, academy_learning_paths, academy_peer_reviews, idx_lp_courses_path, idx_peer_reviews_reviewer, idx_peer_reviews_submission, idx_prereqs_course

### Community 36 - "scripts"
Cohesion: 0.22
Nodes (9): scripts, build, build:pages, clean, deploy:dev, deploy:prod, dev, lint (+1 more)

### Community 37 - "modal_app.py"
Cohesion: 0.14
Nodes (6): jobs(), _local_node(), main(), prune(), _reason(), run_jobs()

### Community 38 - "service-keys.ts"
Cohesion: 0.32
Nodes (7): Env, generateApiKey(), hashApiKey(), onRequestDelete(), onRequestGet(), onRequestOptions(), onRequestPost()

### Community 39 - "verifyAccessJwt.ts"
Cohesion: 0.36
Nodes (7): base64UrlDecodeJson(), base64UrlToUint8Array(), getJwks(), Jwk, JwksCache, VerifiedAccessPayload, verifyAccessJwt()

### Community 40 - "assess.ts"
Cohesion: 0.29
Nodes (6): CORS, Env, generateLocalMockAssessment(), onRequestPost(), @google/genai@^2.4.0, @google/genai

### Community 41 - "i18n.ts"
Cohesion: 0.25
Nodes (7): i18next@^26.3.4, i18next-browser-languagedetector@^8.2.1, react-i18next@^17.0.8, i18next, i18next-browser-languagedetector, react-i18next, resources

### Community 42 - "LessonPath.tsx"
Cohesion: 0.26
Nodes (11): activeStepAt(), buildPath(), doneCount(), PathInput, PathStep, STEP_LABEL, StepId, StepState (+3 more)

### Community 43 - "academy_audit_log"
Cohesion: 0.29
Nodes (6): academy_audit_log, idx_audit_action, idx_audit_actor, idx_audit_created_at, idx_courses_published, idx_users_created_at

### Community 44 - "academy_discussions"
Cohesion: 0.43
Nodes (5): academy_discussions, idx_discussions_course, idx_discussions_lesson, academy_discussion_upvotes, idx_discussion_upvotes_discussion

### Community 45 - "main.tsx"
Cohesion: 0.13
Nodes (10): react-dom@^19.0.1, react-dom, react-router-dom, ErrorBoundary, Props, State, Toast(), getSessionId() (+2 more)

### Community 46 - "InteractiveVideoPlayer.tsx"
Cohesion: 0.14
Nodes (27): IndooFace(), InteractiveVideoPlayer(), Props, Requirement(), useChirp(), chapterAt(), clamp(), formatSpeed() (+19 more)

### Community 47 - "gemini-generate.ts"
Cohesion: 0.40
Nodes (5): buildPrompt(), Env, Mode, onRequestOptions(), onRequestPost()

### Community 48 - "render.mjs"
Cohesion: 0.09
Nodes (26): args, opts, scriptPath, { timeline }, { item, opts }, [itemPath, cacheRoot], args, script (+18 more)

### Community 49 - "_quizEdit.ts"
Cohesion: 0.11
Nodes (29): AiEnv, gemini(), GEMINI_MODELS, Messages, runAi(), Env, Env, onRequestOptions() (+21 more)

### Community 50 - "academy_orders"
Cohesion: 0.60
Nodes (5): academy_coupons, academy_orders, idx_coupons_code, idx_orders_provider_id, idx_orders_user

### Community 51 - "VideoAiEditPanel.tsx"
Cohesion: 0.22
Nodes (10): Job, Props, QUICK, Field(), isWelcome(), Props, Scene, Script (+2 more)

### Community 52 - "ai.mjs"
Cohesion: 0.09
Nodes (34): adapters, AiError, attempt(), chatCompletions(), DEFAULT_LIMITS, estimateTokens(), failure(), foldInShared() (+26 more)

### Community 53 - "Dashboard.tsx"
Cohesion: 0.15
Nodes (21): CertificateSheet(), Props, CourseThumbnail(), CourseThumbnailProps, lengths(), LIFECYCLE_STOPS, LifecycleLine(), Props (+13 more)

### Community 57 - "0007_lms_expanded.sql"
Cohesion: 0.60
Nodes (4): academy_assignment_submissions, academy_assignments, academy_certificates, idx_cert_number

### Community 58 - "0019_course_builder_modules.sql"
Cohesion: 0.60
Nodes (4): academy_assets, academy_lesson_sections, idx_assets_instructor, idx_sections_lesson

### Community 59 - "Certifications.tsx"
Cohesion: 0.24
Nodes (8): ACADEMY_CERTIFICATIONS, ACADEMY_COURSES, Certification, Course, CertificationCard(), CertificationsComponent(), STEPS, VerifyResult

### Community 60 - "video-progress.ts"
Cohesion: 0.17
Nodes (25): buildVideoContent(), evaluate(), gradeAnswers(), GradedAnswers, isNum(), MAX_RANGES, mergeRanges(), MIN_WATCHED (+17 more)

### Community 61 - "server.mjs"
Cohesion: 0.19
Nodes (24): ACADEMY_BASE, academyConfigured(), body(), CACHE, createProject(), genJobs, HERE, jobs (+16 more)

### Community 62 - "QuizAiPanel.tsx"
Cohesion: 0.16
Nodes (18): answerText(), BADGE, body(), del(), LABEL, post(), Props, put() (+10 more)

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
Cohesion: 0.16
Nodes (18): BRAND, cometMark(), lockup(), WAVE_POINTS, frameSvg(), HOLD, ART, stationName() (+10 more)

### Community 73 - "lesson-to-script.mjs"
Cohesion: 0.10
Nodes (37): api(), claimJob(), BASE, [courseId, dir], headers(), upload(), args, [courseId, lessonId, out] (+29 more)

### Community 74 - "video/scene.mjs"
Cohesion: 0.23
Nodes (25): bullets(), clamp01(), compare(), ease(), esc(), fitFs(), fitList(), fitTitle() (+17 more)

### Community 86 - "function"
Cohesion: 0.17
Nodes (4): build_from_script(), prune_scene_cache(), web(), write_scripts()

### Community 87 - "CourseWizardPage.tsx"
Cohesion: 0.13
Nodes (15): Applied, CHANGE_LABEL, FIELD_LABEL, ImproveKind, Props, readAuto(), Result, LEVELS (+7 more)

### Community 88 - "react"
Cohesion: 0.10
Nodes (44): lucide-react, AdminApp(), AdminAppInner(), Column, DataTable(), DataTableProps, EmailComposer(), EmailComposerProps (+36 more)

### Community 89 - "CourseVideosBar.tsx"
Cohesion: 0.21
Nodes (12): CloudCourseBuild(), CourseJob, KIND, mins(), CourseVideosBar(), LessonLite, lessonsNeedingVideo(), MIN_TEXT (+4 more)

### Community 90 - "oracle-runner/package.json"
Cohesion: 0.11
Nodes (22): dependencies, jszip@^3.10.1, kokoro-js@^1.2.1, mammoth@^1.8.0, pdf-parse@^1.1.1, @resvg/resvg-js@^2.6.2, description, engines (+14 more)

### Community 91 - "ai-jobs.ts"
Cohesion: 0.14
Nodes (19): Env, onRequestOptions(), onRequestPost(), Env, j(), JOB_TYPES, onRequestGet(), onRequestOptions() (+11 more)

### Community 92 - "voice-demo.mjs"
Cohesion: 0.23
Nodes (10): chunkText(), load(), synth(), wavBuffer(), SAMPLES, t0, [voice, out], CLEAN (+2 more)

### Community 93 - "robot.mjs"
Cohesion: 0.26
Nodes (12): clem(), GESTURES, indoo(), indooEye(), joint(), limb(), NAMES, reach() (+4 more)

### Community 94 - "jobs.mjs"
Cohesion: 0.20
Nodes (17): complete(), generateJson(), generateText(), stripFences(), lessonPrompt(), outlinePrompt(), reviewLesson(), reviewPrompt() (+9 more)

### Community 95 - "api.mjs"
Cohesion: 0.22
Nodes (10): assertConfigured(), BASE, patchJob(), [courseId], out, COURSE_JOBS, handle(), log() (+2 more)

### Community 96 - "_courseChecklist.ts"
Cohesion: 0.24
Nodes (12): buildChecklist(), ChecklistItem, CourseFacts, LessonFacts, MIN_LESSON_TEXT, ModuleFacts, names(), plural() (+4 more)

### Community 97 - "sfx.mjs"
Cohesion: 0.23
Nodes (10): BUILD, mixSfx(), placeEvents(), RATE, rmsAt(), sceneEvents(), sound(), SOUNDS (+2 more)

### Community 98 - "DashboardPage.tsx"
Cohesion: 0.22
Nodes (10): ActivityFeed(), Event, eventConfig, timeAgo(), colorMap, StatCard(), StatCardProps, DashboardData (+2 more)

### Community 99 - "scripts.mjs"
Cohesion: 0.14
Nodes (8): BASE, chapters, [dir, lessonId, name, replaceVideoId], args, [courseId, outDir, ids], introAt, results, sleepMax

### Community 100 - "edits.mjs"
Cohesion: 0.22
Nodes (12): applyChanges(), GESTURES, LAYOUTS, NOTE_KINDS, prompt(), proposeEdits(), sceneForTime(), SFX (+4 more)

### Community 101 - "MermaidDiagram.tsx"
Cohesion: 0.32
Nodes (9): draw(), hydrateDiagrams(), MermaidDiagram(), renderMermaid(), themeFor(), useIsDark(), naturalSize(), normalizeMermaid() (+1 more)

### Community 102 - "enrollments/index.ts"
Cohesion: 0.29
Nodes (7): onRequestGet(), onRequestOptions(), onRequestGet(), onRequestOptions(), onRequestPost(), getUnmetPrerequisites(), UnmetPrerequisite

### Community 103 - "LeakCalculator.tsx"
Cohesion: 0.31
Nodes (12): addDays(), DiscountSetup, RenewalSetup, Discount(), Ex, Field(), Figure(), fmt() (+4 more)

### Community 104 - "useTheme.ts"
Cohesion: 0.31
Nodes (7): apply(), current, listeners, setTheme(), subscribe(), Theme, useTheme()

### Community 105 - "CourseBuilderPage.tsx"
Cohesion: 0.22
Nodes (11): Checklist, Item, PublishChecklist(), Course, CourseBuilderPage(), CoursePrerequisitesEditor(), DEFAULT_GRADING_POLICY, GradingPolicy (+3 more)

### Community 106 - "AIAssistantPanel.tsx"
Cohesion: 0.25
Nodes (7): react-markdown@^10.1.0, remark-gfm@^4.0.1, react-markdown, remark-gfm, AIAssistantPanelProps, Message, PracticeQuestion

### Community 107 - "redemptions.ts"
Cohesion: 0.40
Nodes (4): Env, onRequestGet(), onRequestOptions(), onRequestPost()

### Community 112 - "_improvePrompt.ts"
Cohesion: 0.23
Nodes (9): BRIEF_FIELDS, Change, extractJson(), GUIDE, Improvement, Kind, KINDS, MAX_TEXT (+1 more)

### Community 115 - "_lessonVersions.ts"
Cohesion: 0.33
Nodes (10): describeSnapshot(), MAX_SNAPSHOT_CHARS, MAX_VERSIONS, norm(), replaceSections(), sameSnapshot(), SectionSnap, snapshotJson() (+2 more)

### Community 119 - "course-checklist.ts"
Cohesion: 0.22
Nodes (9): Env, onRequestGet(), onRequestOptions(), onRequestPost(), reviewState(), Env, onRequestGet(), onRequestOptions() (+1 more)

### Community 120 - "_lessonEdit.ts"
Cohesion: 0.29
Nodes (9): buildEditMessages(), LessonEdit, MAX_CONTENT, MAX_INSTRUCTION, norm(), parseEdit(), validateEditInput(), WHAT (+1 more)

### Community 122 - "improve-prompt.ts"
Cohesion: 0.33
Nodes (7): takeSlot(), Env, MODELS, onRequestOptions(), onRequestPost(), buildMessages(), validateInput()

### Community 123 - "toast.ts"
Cohesion: 0.28
Nodes (6): Application, TABS, Audience, Course, Student, toastUtils

### Community 124 - "Button.tsx"
Cohesion: 0.25
Nodes (7): Button(), ButtonProps, Size, sizes, Variant, variants, NotFoundComponent()

### Community 125 - "exercise-progress.ts"
Cohesion: 0.60
Nodes (5): lessonExercises(), onRequestGet(), onRequestOptions(), onRequestPost(), view()

### Community 126 - "dev.mjs"
Cohesion: 0.50
Nodes (3): children, shutdown(), start()

### Community 127 - "0034_lesson_reviews_versions.sql"
Cohesion: 0.67
Nodes (3): academy_lesson_reviews, academy_lesson_versions, idx_lesson_versions_lesson

## Knowledge Gaps
- **29 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `react` connect `AdminLayout.tsx` to `ContractLine.tsx`, `CoursePlayer.tsx`, `react`, `App.tsx`, `NotFound.tsx`, `ExerciseSection.tsx`, `dependencies`, `package.json`, `CurriculumBuilder.tsx`, `InstructorCourseBuilder.tsx`, `adminFetch`, `LessonPath.tsx`, `main.tsx`, `InteractiveVideoPlayer.tsx`, `VideoAiEditPanel.tsx`, `Dashboard.tsx`, `Certifications.tsx`, `QuizAiPanel.tsx`, `CourseWizardPage.tsx`, `react`, `CourseVideosBar.tsx`, `DashboardPage.tsx`, `MermaidDiagram.tsx`, `LeakCalculator.tsx`, `useTheme.ts`, `CourseBuilderPage.tsx`, `AIAssistantPanel.tsx`, `TawkWidget.tsx`, `toast.ts`, `Button.tsx`?**
  _High betweenness centrality (0.150) - this node is a cross-community bridge._
- **Should `react` be split into smaller, more focused modules?**
  _Cohesion score 0.11014492753623188 - nodes in this community are weakly interconnected._
- **Why does `lucide-react` connect `react` to `CoursePlayer.tsx`, `react`, `App.tsx`, `NotFound.tsx`, `ExerciseSection.tsx`, `dependencies`, `package.json`, `CurriculumBuilder.tsx`, `AdminLayout.tsx`, `InstructorCourseBuilder.tsx`, `adminFetch`, `LessonPath.tsx`, `main.tsx`, `InteractiveVideoPlayer.tsx`, `VideoAiEditPanel.tsx`, `Dashboard.tsx`, `Certifications.tsx`, `QuizAiPanel.tsx`, `CourseWizardPage.tsx`, `CourseVideosBar.tsx`, `DashboardPage.tsx`, `CourseBuilderPage.tsx`, `AIAssistantPanel.tsx`, `toast.ts`?**
  _High betweenness centrality (0.080) - this node is a cross-community bridge._
- **Should `errorResponse` be split into smaller, more focused modules?**
  _Cohesion score 0.07441016333938294 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `vitest` to `_courseChecklist.ts`, `react`, `ai-quota.ts`, `ExerciseSection.tsx`, `package.json`, `_exercises.ts`, `InteractiveVideoPlayer.tsx`, `_improvePrompt.ts`, `_quizEdit.ts`, `_lessonVersions.ts`, `VideoAiEditPanel.tsx`, `server.ts`, `_lessonEdit.ts`, `CourseVideosBar.tsx`, `ai-jobs.ts`, `video-progress.ts`?**
  _High betweenness centrality (0.051) - this node is a cross-community bridge._
- **Should `App.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.09175377468060394 - nodes in this community are weakly interconnected._
- **Should `corsOptionsResponse` be split into smaller, more focused modules?**
  _Cohesion score 0.04057971014492753 - nodes in this community are weakly interconnected._
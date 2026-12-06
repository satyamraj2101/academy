# Graph Report - academy-main  (2026-12-06)

## Corpus Check
- 531 files · ~441,183 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 24 file(s) not represented in the graph (top: (none) 10, .ttf 4, .stackdump 3)

## Summary
- 3441 nodes · 9669 edges · 158 communities (129 shown, 29 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 49 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `52449406`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- CoursePlayer.tsx
- prune
- react-router-dom
- errorResponse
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
- HapticButton
- modal_app.py
- 0026_learning_paths.sql
- scripts
- jobs
- service-keys.ts
- verifyAccessJwt.ts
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
- Certifications.tsx
- _interactiveVideo.ts
- server.mjs
- DiscoveryDoc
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
- discovery.ts
- oracle-runner/package.json
- ai-jobs.ts
- voice-demo.mjs
- edits.mjs
- course-brief.ts
- video-edit.mjs
- _courseChecklist.ts
- sfx.mjs
- DashboardPage.tsx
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
- _improvePrompt.ts
- stage.mjs
- modal
- _lessonVersions.ts
- studio_tts.py
- studio3d/cards.mjs
- build_page.py
- auth/middleware.ts
- _lessonEdit.ts
- 0033_ai_quota.sql
- compose.mjs
- discoveryApi.ts
- provider-test.mjs
- video-drafts.ts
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
- DraftStudio.tsx
- vite
- i18n.ts
- Button.tsx
- _aiText.ts
- @headlessui/react
- content-feedback.ts
- CloudCourseBuild.tsx
- gemini-generate-course.ts
- @testing-library/react
- TawkWidget.tsx
- ContractLine.tsx

## God Nodes (most connected - your core abstractions)
1. `verifyAdminRequest()` - 193 edges
2. `corsResponse()` - 187 edges
3. `errorResponse()` - 180 edges
4. `hasPermission()` - 153 edges
5. `errorResponse()` - 138 edges
6. `verifyAcademyUser()` - 129 edges
7. `logAdminAction()` - 126 edges
8. `corsOptionsResponse()` - 125 edges
9. `react` - 124 edges
10. `corsOptionsResponse()` - 121 edges

## Surprising Connections (you probably didn't know these)
- `Props` --references--> `DiscoveryDoc`  [EXTRACTED]
  src/admin/components/discovery/AgentTab.tsx → functions/api/admin/academy/_discovery.ts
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

## Communities (158 total, 29 thin omitted)

### Community 0 - "CoursePlayer.tsx"
Cohesion: 0.12
Nodes (29): firstOpenLesson(), lessonAvailable(), dompurify, react-markdown, remark-gfm, AIAssistantWidgetProps, Message, OPEN_VIDEO_QUESTION (+21 more)

### Community 1 - "prune"
Cohesion: 0.21
Nodes (4): prune(), _size(), PruneTest, scene()

### Community 2 - "react-router-dom"
Cohesion: 0.11
Nodes (20): react-router-dom, academyAPI, API_BASE, APIError, fetchAPI(), AcademyContext, AcademyContextType, User (+12 more)

### Community 3 - "errorResponse"
Cohesion: 0.07
Nodes (48): onRequestDelete(), onRequestPut(), onRequestGet(), onRequestOptions(), GeneratedQuestion, onRequestOptions(), onRequestPost(), onRequestGet() (+40 more)

### Community 4 - "App.tsx"
Cohesion: 0.11
Nodes (31): AcademyProvider(), AcademyHomeComponent, AdminAppComponent, App(), AppLayout(), BARE_LAYOUT_ROUTES, CertificationsComponent, CheckoutComponent (+23 more)

### Community 5 - "corsOptionsResponse"
Cohesion: 0.04
Nodes (59): Env, onRequestOptions(), onRequestPatch(), onRequestOptions(), Env, onRequestGet(), onRequestOptions(), onRequestOptions() (+51 more)

### Community 6 - "src/index.ts"
Cohesion: 0.06
Nodes (45): bin, spotclm-academy-mcp, dependencies, @modelcontextprotocol/sdk@^1.12.0, zod@^3.23.8, description, devDependencies, @types/node@^20.14.0 (+37 more)

### Community 7 - "NotFound.tsx"
Cohesion: 0.12
Nodes (32): motion, AssessmentTool(), AssessmentToolProps, EnquiryForm(), EnquiryFormProps, playPremiumHapticSound(), LiveChatModal(), LiveChatProps (+24 more)

### Community 8 - "_exercises.ts"
Cohesion: 0.05
Nodes (77): addDays(), Base, calcDiscount(), calcRenewal(), choiceLetter(), clamp(), CLOSING_SOON_DAYS, DiscountResult (+69 more)

### Community 9 - "dependencies"
Cohesion: 0.05
Nodes (41): dependencies, bcryptjs@^3.0.3, canvas-confetti@^1.9.4, dompurify@^3.4.11, @hookform/resolvers@^5.4.0, jose@^6.2.3, jszip@^3.10.1, katex@^0.17.0 (+33 more)

### Community 10 - "errorResponse"
Cohesion: 0.17
Nodes (26): corsResponse(), onRequestPost(), onRequestPost(), onRequestGet(), onRequestGet(), onRequestPost(), assertOwnsCourse(), assertOwnsLesson() (+18 more)

### Community 11 - "register.ts"
Cohesion: 0.11
Nodes (28): onRequestOptions(), onRequestPost(), handleFailedLogin(), onRequestOptions(), onRequestPost(), onRequestGet(), onRequestOptions(), onRequestPatch() (+20 more)

### Community 12 - "package.json"
Cohesion: 0.07
Nodes (37): devDependencies, autoprefixer@^10.4.21, @cloudflare/workers-types@^4.20260629.1, esbuild@^0.25.0, jsdom@^29.1.1, @playwright/test@^1.61.1, tailwindcss@^4.1.14, tsx@^4.21.0 (+29 more)

### Community 13 - "repair.mjs"
Cohesion: 0.07
Nodes (56): auditScript(), keyTerms(), onScreen(), REPEATS_WELCOME, screenText(), SHOW_NAMES, SKIP_ACRONYMS, stem() (+48 more)

### Community 14 - "verifyAdminRequest"
Cohesion: 0.08
Nodes (32): Env, onRequestGet(), onRequestOptions(), onRequestPost(), recomputeQuizAttemptScore(), Env, onRequestDelete(), onRequestGet() (+24 more)

### Community 15 - "errorResponse"
Cohesion: 0.06
Nodes (95): Env, onRequestDelete(), onRequestGet(), onRequestOptions(), onRequestPost(), Env, onRequestDelete(), onRequestGet() (+87 more)

### Community 16 - "0003_academy_schema.sql"
Cohesion: 0.14
Nodes (24): academy_courses, academy_credit_redemptions, academy_enrollments, academy_modules, academy_payments, academy_quiz_attempts, academy_quiz_questions, academy_quizzes (+16 more)

### Community 17 - "0001_initial_schema.sql"
Cohesion: 0.12
Nodes (22): activity_events, admin_audit_log, admin_users, assessment_submissions, chat_messages, chat_sessions, email_audit, email_templates (+14 more)

### Community 18 - "CurriculumBuilder.tsx"
Cohesion: 0.09
Nodes (31): CourseVideosBar(), DraftLite, LessonLite, lessonsNeedingVideo(), MIN_TEXT, ModuleLite, Row, summarise() (+23 more)

### Community 19 - "corsOptionsResponse"
Cohesion: 0.06
Nodes (33): onRequestOptions(), onRequestOptions(), onRequestPost(), corsOptionsResponse(), onRequestGet(), onRequestOptions(), onRequestGet(), onRequestOptions() (+25 more)

### Community 20 - "discovery.test.mjs"
Cohesion: 0.08
Nodes (57): analyzeResource(), arr(), CHUNK_CHARS, cleanPiece(), dedupe(), fnv(), line(), MAX_CHUNKS (+49 more)

### Community 21 - "progress.ts"
Cohesion: 0.18
Nodes (20): awardBadge(), awardPoints(), BADGE_SLUGS, onCertificateIssued(), onCourseCompleted(), onLessonCompleted(), onQuizPassed(), POINTS (+12 more)

### Community 22 - "DiscoveryWorkspacePage.tsx"
Cohesion: 0.12
Nodes (38): applyOps(), AgentStore, AgentTab(), Asked, Props, Review, SEVERITY, useAgentStore() (+30 more)

### Community 23 - "AdminLayout.tsx"
Cohesion: 0.13
Nodes (18): academyNavItems, AdminLayout(), bottomNavItems, navItems, PermissionGate(), RoleGate(), AdminAuthContext, AdminAuthProvider() (+10 more)

### Community 24 - "InstructorCourseBuilder.tsx"
Cohesion: 0.23
Nodes (11): Block, BlockType, Course, InstructorAssignmentBlock(), InstructorCourseBuilderComponent(), InstructorLessonEditor(), InstructorQuizBlock(), Lesson (+3 more)

### Community 25 - "CourseWizardPage.tsx"
Cohesion: 0.06
Nodes (47): content, lines, services, baseHtml, buildHtml(), distDir, indexPath, pages (+39 more)

### Community 26 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, allowImportingTsExtensions, allowJs, experimentalDecorators, isolatedModules, jsx, lib, module (+8 more)

### Community 27 - "Env"
Cohesion: 0.20
Nodes (12): Env, onRequestGet(), onRequestOptions(), lessonIsOpenFor(), onRequestGet(), onRequestOptions(), onRequestOptions(), onRequestPost() (+4 more)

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
Cohesion: 0.07
Nodes (57): GeneratedQuestion, LessonOption, Mode, Module, AiTextChange(), Props, Asset, AssetManagerModal() (+49 more)

### Community 33 - "HapticButton"
Cohesion: 0.11
Nodes (23): react-helmet-async, instructorAPI, getAudioContext(), HapticButton(), HapticButtonProps, hapticSettings, apply(), current (+15 more)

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

### Community 39 - "verifyAccessJwt.ts"
Cohesion: 0.36
Nodes (7): base64UrlDecodeJson(), base64UrlToUint8Array(), getJwks(), Jwk, JwksCache, VerifiedAccessPayload, verifyAccessJwt()

### Community 40 - "assess.ts"
Cohesion: 0.29
Nodes (6): CORS, Env, generateLocalMockAssessment(), onRequestPost(), @google/genai@^2.4.0, @google/genai

### Community 41 - "write-chunked.mjs"
Cohesion: 0.08
Nodes (57): args, BENCH_SPECS, compare(), GATES, kindOf(), median(), opt(), outDir (+49 more)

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
Cohesion: 0.16
Nodes (8): react-dom@^19.0.1, react-dom, @tanstack/react-query, ErrorBoundary, Props, State, Toast(), queryClient

### Community 46 - "InteractiveVideoPlayer.tsx"
Cohesion: 0.10
Nodes (38): IndooFace(), InteractiveVideoPlayer(), Props, SHORTCUTS, Side, SkipIcon(), useChirp(), CaptionTrack (+30 more)

### Community 47 - "gemini-generate.ts"
Cohesion: 0.40
Nodes (5): buildPrompt(), Env, Mode, onRequestOptions(), onRequestPost()

### Community 48 - "render.mjs"
Cohesion: 0.13
Nodes (23): args, opts, scriptPath, { timeline }, { item, opts }, [itemPath, cacheRoot], buildVideo(), ff() (+15 more)

### Community 49 - "_quizEdit.ts"
Cohesion: 0.16
Nodes (22): onRequestOptions(), onRequestPost(), buildQuizMessages(), cleanQuestion(), extractJson(), MAX_QUESTIONS, MAX_REQUEST, parseQuizEdit() (+14 more)

### Community 50 - "academy_orders"
Cohesion: 0.60
Nodes (5): academy_coupons, academy_orders, idx_coupons_code, idx_orders_provider_id, idx_orders_user

### Community 51 - "VideoAiEditPanel.tsx"
Cohesion: 0.22
Nodes (10): Job, Props, QUICK, Field(), isWelcome(), Props, Scene, Script (+2 more)

### Community 52 - "ai.mjs"
Cohesion: 0.05
Nodes (62): args, est, probe, accountsFor(), adapters, addUsage(), AiError, attempt() (+54 more)

### Community 53 - "lucide-react"
Cohesion: 0.12
Nodes (29): useAcademy(), CertificateSheet(), Props, CourseThumbnail(), CourseThumbnailProps, Cover(), Motif, motifFor() (+21 more)

### Community 57 - "0007_lms_expanded.sql"
Cohesion: 0.60
Nodes (4): academy_assignment_submissions, academy_assignments, academy_certificates, idx_cert_number

### Community 58 - "0019_course_builder_modules.sql"
Cohesion: 0.60
Nodes (4): academy_assets, academy_lesson_sections, idx_assets_instructor, idx_sections_lesson

### Community 59 - "Certifications.tsx"
Cohesion: 0.24
Nodes (8): ACADEMY_CERTIFICATIONS, ACADEMY_COURSES, Certification, Course, CertificationCard(), CertificationsComponent(), STEPS, VerifyResult

### Community 60 - "_interactiveVideo.ts"
Cohesion: 0.08
Nodes (53): parseExercise(), buildVideoContent(), evaluate(), gradeAnswers(), GradedAnswers, isNum(), MAX_RANGES, mergeRanges() (+45 more)

### Community 61 - "server.mjs"
Cohesion: 0.18
Nodes (25): ACADEMY_BASE, academyConfigured(), body(), CACHE, createProject(), genJobs, HERE, jobs (+17 more)

### Community 62 - "DiscoveryDoc"
Cohesion: 0.12
Nodes (21): DiscoveryDoc, Props, discoveryApi, DraftJob, ImportPreview, ResourceMeta, Session, Props (+13 more)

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
Cohesion: 0.11
Nodes (26): clem(), GESTURES, indoo(), joint(), limb(), NAMES, reach(), reaction() (+18 more)

### Community 73 - "lesson-to-script.mjs"
Cohesion: 0.07
Nodes (49): api(), BASE, [courseId, dir], headers(), upload(), args, [courseId, lessonId, out], args (+41 more)

### Community 74 - "video/scene.mjs"
Cohesion: 0.22
Nodes (26): indooEye(), bullets(), clamp01(), compare(), ease(), esc(), fitFs(), fitList() (+18 more)

### Community 87 - "videoWorkflowApi.ts"
Cohesion: 0.10
Nodes (41): DraftStatus, MAX_COMMENT, MAX_NOTE, CourseBriefPanel(), filled(), key(), cardLine(), DraftReview() (+33 more)

### Community 88 - "react"
Cohesion: 0.08
Nodes (53): lucide-react, react, AdminApp(), AdminAppInner(), Column, DataTable(), DataTableProps, EmailComposer() (+45 more)

### Community 89 - "discovery.ts"
Cohesion: 0.16
Nodes (21): briefAnswersFrom(), emptyDoc(), Env, idOf(), keepLinks(), lessonsOf(), linkResources(), onRequestDelete() (+13 more)

### Community 90 - "oracle-runner/package.json"
Cohesion: 0.08
Nodes (32): dependencies, @dicebear/core@^9.4.3, @dicebear/open-peeps@^9.4.2, dictionary-en@^4.0.0, jszip@^3.10.1, kokoro-js@^1.2.1, mammoth@^1.8.0, nspell@^2.1.5 (+24 more)

### Community 91 - "ai-jobs.ts"
Cohesion: 0.07
Nodes (38): Env, onRequestOptions(), onRequestPost(), Env, j(), JOB_TYPES, onRequestGet(), onRequestOptions() (+30 more)

### Community 92 - "voice-demo.mjs"
Cohesion: 0.16
Nodes (14): chunkText(), load(), synth(), wavBuffer(), SAMPLES, t0, [voice, out], CLEAN (+6 more)

### Community 93 - "edits.mjs"
Cohesion: 0.20
Nodes (12): cleanTerms(), GESTURES, LAYOUTS, NOTE_KINDS, prompt(), proposeEdits(), sceneForTime(), SFX (+4 more)

### Community 94 - "course-brief.ts"
Cohesion: 0.29
Nodes (14): batched(), seed(), discoveryFor(), lessonsOf(), onRequestGet(), onRequestPost(), onRequestPut(), rowsOf() (+6 more)

### Community 95 - "video-edit.mjs"
Cohesion: 0.05
Nodes (44): all, args, course, generateJson(), generateText(), reviewEnabled(), stripFences(), apiBinary() (+36 more)

### Community 96 - "_courseChecklist.ts"
Cohesion: 0.14
Nodes (21): Env, onRequestGet(), onRequestOptions(), onRequestPost(), buildChecklist(), ChecklistItem, CourseFacts, LessonFacts (+13 more)

### Community 97 - "sfx.mjs"
Cohesion: 0.23
Nodes (10): BUILD, mixSfx(), placeEvents(), RATE, rmsAt(), sceneEvents(), sound(), SOUNDS (+2 more)

### Community 98 - "DashboardPage.tsx"
Cohesion: 0.22
Nodes (10): ActivityFeed(), Event, eventConfig, timeAgo(), colorMap, StatCard(), StatCardProps, DashboardData (+2 more)

### Community 99 - "scripts/batch.mjs"
Cohesion: 0.10
Nodes (30): [cmd, ...rest], course, dir, ids(), lessons, opt(), root, save() (+22 more)

### Community 100 - "LessonFeedback.tsx"
Cohesion: 0.08
Nodes (30): cleanVideoId(), cleanVideoTime(), MAX_MESSAGE, MAX_VIDEO_SECONDS, nearMoment(), orderThreads(), postTiming(), ThreadOrder (+22 more)

### Community 101 - "ReaderProse.tsx"
Cohesion: 0.16
Nodes (18): rehype-katex, remark-math, draw(), hydrateDiagrams(), MermaidDiagram(), renderMermaid(), themeFor(), useIsDark() (+10 more)

### Community 102 - "enrollments/index.ts"
Cohesion: 0.29
Nodes (7): onRequestGet(), onRequestOptions(), onRequestGet(), onRequestOptions(), onRequestPost(), getUnmetPrerequisites(), UnmetPrerequisite

### Community 103 - "_discovery.ts"
Cohesion: 0.07
Nodes (60): onRequestOptions(), onRequestPost(), AI_INSTRUCTIONS, BriefAnswer, bullets(), Change, cleanDoc(), cleanOps() (+52 more)

### Community 104 - "_videoWorkflow.ts"
Cohesion: 0.12
Nodes (20): BRIEF_BUDGET, BriefRow, clip(), clock(), commentsFromLearnerFeedback(), COURSE_QUESTIONS, DRAFT_STATUS, FEEDBACK_PER_HOUR (+12 more)

### Community 105 - "classroom.py"
Cohesion: 0.18
Nodes (23): _aim(), box(), build_indoo(), build_lights(), build_lily(), build_room(), build_ship_lights(), build_ship_room() (+15 more)

### Community 106 - "LessonReader.tsx"
Cohesion: 0.13
Nodes (27): ChecklistRow, LessonChecklist(), Props, ProgressRing(), Props, Card, LessonReader(), loadRead() (+19 more)

### Community 107 - "discovery-resources.ts"
Cohesion: 0.15
Nodes (23): Env, onRequestDelete(), onRequestGet(), onRequestOptions(), onRequestPatch(), onRequestPost(), room(), str() (+15 more)

### Community 111 - "stage/cards.mjs"
Cohesion: 0.24
Nodes (25): anatomy(), AVATAR, cast(), define(), hook(), idle(), quiz(), SHAPE (+17 more)

### Community 112 - "_improvePrompt.ts"
Cohesion: 0.18
Nodes (15): Env, MODELS, onRequestOptions(), onRequestPost(), BRIEF_FIELDS, buildMessages(), Change, extractJson() (+7 more)

### Community 113 - "stage.mjs"
Cohesion: 0.14
Nodes (17): IDLE_CARD, overflowsOfScene(), renderCard(), collectOverflows(), clamp(), DIR, ease(), FONT_DIR (+9 more)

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
Cohesion: 0.23
Nodes (18): cometMark(), anatomy(), badge(), C, cards, consoleTex(), FONTS, frame() (+10 more)

### Community 119 - "auth/middleware.ts"
Cohesion: 0.11
Nodes (18): onRequestOptions(), onRequestPost(), AcademyContext, AcademyUser, getCookie(), getCorsHeaders(), requireRole(), onRequestOptions() (+10 more)

### Community 120 - "_lessonEdit.ts"
Cohesion: 0.18
Nodes (16): AiEnv, Env, Env, Env, onRequestOptions(), onRequestPost(), buildEditMessages(), LessonEdit (+8 more)

### Community 122 - "compose.mjs"
Cohesion: 0.13
Nodes (17): cards, clamp(), ease(), FONTS, frame(), frames, here(), plateE (+9 more)

### Community 123 - "discoveryApi.ts"
Cohesion: 0.09
Nodes (27): DLesson, DModule, DNote, DTerm, LEVELS, LIMITS, newId(), Op (+19 more)

### Community 124 - "provider-test.mjs"
Cohesion: 0.12
Nodes (13): all, args, counts, course, env, n, outDir, report (+5 more)

### Community 125 - "video-drafts.ts"
Cohesion: 0.23
Nodes (15): briefGate(), busyLesson(), Env, full(), J(), lessonInfo(), onRequestGet(), onRequestOptions() (+7 more)

### Community 126 - "ref_node_fs"
Cohesion: 0.07
Nodes (38): r, scenes, st, t0, tl, v, assemble(), args (+30 more)

### Community 127 - "0034_lesson_reviews_versions.sql"
Cohesion: 0.67
Nodes (3): academy_lesson_reviews, academy_lesson_versions, idx_lesson_versions_lesson

### Community 128 - "QuizRunner.tsx"
Cohesion: 0.25
Nodes (11): Answers, Props, QuizRunner(), Result, answeredCount(), isAnswered(), Q, QuizAnswer (+3 more)

### Community 130 - "readingPrefs.ts"
Cohesion: 0.21
Nodes (16): CAPTION_STEPS, clampStep(), DEFAULT_CAPTION_STEP, DEFAULT_PREFS, DEFAULT_TEXT_STEP, emit(), listeners, load() (+8 more)

### Community 131 - "render.py"
Cohesion: 0.24
Nodes (6): bubble(), finish(), font(), main(), make_textures(), render()

### Community 132 - "VideoQuestionsEditor.tsx"
Cohesion: 0.29
Nodes (11): vitest@^4.1.9, vitest, QuestionCard(), VideoQuestionsEditor(), MAX_OPTIONS, MIN_OPTIONS, Question, questionProblems() (+3 more)

### Community 133 - "voice_lab.py"
Cohesion: 0.31
Nodes (5): chatterbox(), dia(), main(), _wav_bytes(), zonos()

### Community 134 - "0037_video_workflow.sql"
Cohesion: 0.33
Nodes (9): academy_content_feedback, academy_course_briefs, academy_video_drafts, idx_content_feedback_course, idx_content_feedback_lesson, idx_content_feedback_user, idx_course_briefs_course, idx_video_drafts_course (+1 more)

### Community 136 - "measure.mjs"
Cohesion: 0.39
Nodes (7): cache, fitLine(), FONT_DIR, FONTS, noteOverflow(), textWidth(), wrapPx()

### Community 137 - "manifest.json"
Cohesion: 0.25
Nodes (7): indooSize, plate, h, screen, w, soomyFace, spriteSize

### Community 138 - "captions.mjs"
Cohesion: 0.71
Nodes (5): captionCues(), cuesForText(), deClm(), squash(), wrapLines()

### Community 139 - "CourseBuilderPage.tsx"
Cohesion: 0.21
Nodes (12): AiStudioTab(), Checklist, Item, PublishChecklist(), Course, CourseBuilderPage(), CoursePrerequisitesEditor(), DEFAULT_GRADING_POLICY (+4 more)

### Community 140 - "OutlineTab.tsx"
Cohesion: 0.19
Nodes (16): newLesson(), newModule(), dot(), move(), OutlineTab(), Sel, lesson(), sample() (+8 more)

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

### Community 145 - "DraftStudio.tsx"
Cohesion: 0.31
Nodes (10): estimateWait(), hours(), APPROACHES, Choice(), DEPTHS, DraftStudio(), MINUTES, Progress() (+2 more)

### Community 146 - "vite"
Cohesion: 0.20
Nodes (7): @tailwindcss/vite@^4.1.14, vite@^6.2.3, @vitejs/plugin-react@^5.0.4, vite@^6.2.3, @tailwindcss/vite, vite, @vitejs/plugin-react

### Community 147 - "i18n.ts"
Cohesion: 0.25
Nodes (7): i18next@^26.3.4, i18next-browser-languagedetector@^8.2.1, react-i18next@^17.0.8, i18next, i18next-browser-languagedetector, react-i18next, resources

### Community 148 - "Button.tsx"
Cohesion: 0.25
Nodes (7): Button(), ButtonProps, Size, sizes, Variant, variants, NotFoundComponent()

### Community 149 - "_aiText.ts"
Cohesion: 0.43
Nodes (5): gemini(), GEMINI_MODELS, Messages, runAi(), takeSlot()

### Community 150 - "@headlessui/react"
Cohesion: 0.19
Nodes (6): @headlessui/react@^2.2.10, @sentry/react@^10.63.0, @types/canvas-confetti@^1.9.0, @headlessui/react, @sentry/react, @types/canvas-confetti

### Community 151 - "content-feedback.ts"
Cohesion: 0.33
Nodes (5): Env, onRequestGet(), onRequestOptions(), onRequestPatch(), STATUSES

### Community 152 - "CloudCourseBuild.tsx"
Cohesion: 0.40
Nodes (5): CloudCourseBuild(), CourseJob, KIND, mins(), RecentBuilds()

### Community 153 - "gemini-generate-course.ts"
Cohesion: 0.40
Nodes (4): Brief, Env, onRequestOptions(), onRequestPost()

### Community 154 - "@testing-library/react"
Cohesion: 0.40
Nodes (4): @testing-library/jest-dom@^6.9.1, @testing-library/react@^16.3.2, @testing-library/jest-dom, @testing-library/react

## Knowledge Gaps
- **29 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `VideoQuestionsEditor.tsx` to `QuizRunner.tsx`, `readingPrefs.ts`, `_exercises.ts`, `package.json`, `OutlineTab.tsx`, `CurriculumBuilder.tsx`, `vite`, `CourseWizardPage.tsx`, `@testing-library/react`, `HapticButton`, `InteractiveVideoPlayer.tsx`, `_quizEdit.ts`, `VideoAiEditPanel.tsx`, `_interactiveVideo.ts`, `ai-quota.ts`, `videoWorkflowApi.ts`, `discovery.ts`, `ai-jobs.ts`, `_courseChecklist.ts`, `LessonFeedback.tsx`, `_discovery.ts`, `_videoWorkflow.ts`, `LessonReader.tsx`, `discovery-resources.ts`, `_improvePrompt.ts`, `_lessonVersions.ts`, `_lessonEdit.ts`?**
  _High betweenness centrality (0.140) - this node is a cross-community bridge._
- **Should `CoursePlayer.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.125 - nodes in this community are weakly interconnected._
- **Why does `react` connect `react` to `CoursePlayer.tsx`, `QuizRunner.tsx`, `react-router-dom`, `readingPrefs.ts`, `VideoQuestionsEditor.tsx`, `App.tsx`, `NotFound.tsx`, `_exercises.ts`, `dependencies`, `CourseBuilderPage.tsx`, `package.json`, `OutlineTab.tsx`, `DraftStudio.tsx`, `CurriculumBuilder.tsx`, `Button.tsx`, `DiscoveryWorkspacePage.tsx`, `AdminLayout.tsx`, `CloudCourseBuild.tsx`, `CourseWizardPage.tsx`, `InstructorCourseBuilder.tsx`, `TawkWidget.tsx`, `ContractLine.tsx`, `adminFetch`, `HapticButton`, `LessonPath.tsx`, `main.tsx`, `InteractiveVideoPlayer.tsx`, `VideoAiEditPanel.tsx`, `lucide-react`, `Certifications.tsx`, `DiscoveryDoc`, `videoWorkflowApi.ts`, `DashboardPage.tsx`, `LessonFeedback.tsx`, `ReaderProse.tsx`, `LessonReader.tsx`, `discoveryApi.ts`?**
  _High betweenness centrality (0.124) - this node is a cross-community bridge._
- **Should `react-router-dom` be split into smaller, more focused modules?**
  _Cohesion score 0.11083743842364532 - nodes in this community are weakly interconnected._
- **Why does `lucide-react` connect `react` to `CoursePlayer.tsx`, `QuizRunner.tsx`, `react-router-dom`, `VideoQuestionsEditor.tsx`, `App.tsx`, `NotFound.tsx`, `_exercises.ts`, `dependencies`, `CourseBuilderPage.tsx`, `package.json`, `OutlineTab.tsx`, `DraftStudio.tsx`, `CurriculumBuilder.tsx`, `DiscoveryWorkspacePage.tsx`, `AdminLayout.tsx`, `CloudCourseBuild.tsx`, `CourseWizardPage.tsx`, `InstructorCourseBuilder.tsx`, `adminFetch`, `HapticButton`, `LessonPath.tsx`, `main.tsx`, `InteractiveVideoPlayer.tsx`, `VideoAiEditPanel.tsx`, `lucide-react`, `Certifications.tsx`, `DiscoveryDoc`, `videoWorkflowApi.ts`, `DashboardPage.tsx`, `LessonFeedback.tsx`, `ReaderProse.tsx`, `LessonReader.tsx`, `discoveryApi.ts`?**
  _High betweenness centrality (0.059) - this node is a cross-community bridge._
- **Should `errorResponse` be split into smaller, more focused modules?**
  _Cohesion score 0.06845238095238096 - nodes in this community are weakly interconnected._
- **Should `App.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.11260504201680673 - nodes in this community are weakly interconnected._
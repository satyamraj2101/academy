// What the model needs to know to build courses here. Served as a tool, a resource and the server instructions.
export const GUIDE = `SpotCLM Academy: how courses are built here

THE MODEL
- A PLAN (discovery) is the project plan of a course: brief, requirements, an outline of modules and lessons, notes, documents. Every course starts as a plan and stays tied to it. Items keep ids; the plan holds the real moduleId/lessonId once the course exists.
- A COURSE has MODULES, a module has LESSONS, a lesson has ordered CONTENT BLOCKS: markdown text, quiz, assignment, image, interactive_video.
- A quiz belongs to a module/course and is SHOWN by a quiz block in a lesson. A quiz no lesson shows is never seen.
- A VIDEO is made from the lesson text: a script is written (draft), a person reviews and approves it, then it is rendered (about $0.62, 8-25 min). Scripts can be edited by hand and translated (voice and captions only).

THE WAY TO BUILD A COURSE
1. create_plan (brief) -> add_plan_resource (the real source material) -> draft_plan_outline, or edit_plan_outline by hand -> run_plan_agent align.
   RULE: you never change a plan by yourself. update_plan, edit_plan_outline, apply_plan_draft, sync_plan (pull), import_plan_zip (apply) and merge/split of lessons only OFFER a change: it waits in the plan's Changes tab until a person approves it, and the plan stays as it is until then. Say so to the user, send the whole change in one call with a reason, and read the plan again after they approve. A new plan (create_plan) is written directly; every later change is a proposal. A new title is not applied this way.
2. create_course_from_plan. 3. set_lesson_text for every lesson (real teaching text, at least 120 characters, no placeholders).
4. create_quiz (with lesson_id) per module, create_assignment where useful. 5. check_course, fix every blocker, mark_lesson_reviewed only after a person reviewed.
6. get_course_brief is answered from the plan; write_video_script(s), review with get_video_script, edit_video_script, approve_video_script.
7. add_video_language for other languages. 8. test_course, then publish_course only when the user asks.
Existing course without a plan: adopt_course, then compare_plan / sync_plan keep both in line (dry run first).

CHANGING A COURSE THAT EXISTS
- One block: add_lesson_block, update_lesson_block, delete_lesson_block, move_lesson_block (blocks are numbered from 1 in get_lesson). Every save keeps the earlier content: list_lesson_versions, get_lesson_version, restore_lesson_version.
- Reword with the AI: suggest_text_edit / suggest_quiz_edit only SUGGEST. Apply what the user accepts with update_lesson_block / update_quiz_question.
- Restructure: get_lesson_parts, then split_lesson (one number per piece) or merge_lessons. A video moves whole with its script, languages and learners' history. Merging deletes lessons and loses learner progress on them: ask first.
- Files: upload_file (a path on this computer or an https address) gives an address for image/video/ppt blocks.
- Other courses: add_prerequisite, create_learning_path, templates (create_quiz_template, create_assignment_template).
- Reviewing a script: get_video_script shows review.flags (the warnings) and each scene's scores and fix. dismiss_review_warning hides an expected warning. A published script can be rewritten: it makes a new version for review and the live video stays until that version is approved and rendered.

RUNNING A COURSE
- list_learner_feedback / triage_learner_feedback (what learners said about the videos), list_submissions / grade_submission, list_students and list_certificates (read only), list_coupons / create_coupon / set_coupon_active, send_notification (cannot be recalled), get_dashboard.
- Timed buttons over a lesson video (a link, a download, a part of the lesson, a quiz, or enroll on a free preview): list_video_buttons, suggest_video_buttons, set_video_buttons. They only OFFER buttons: a person approves each one in the lesson's video panel before any learner sees it.
- Moving work in and out: export_plan_zip / import_plan_zip (dry run unless apply), import_course_zip (adds modules and lessons from folders).
- Out of reach on purpose: API keys and the key vault, payments and refunds, referral payouts, student credit, deleting a course, publishing to production, and the school (prod) site. This server works on the studio (dev) site only.

RULES
- Use only facts, names, numbers and sample clauses from the user's material. Never invent companies, prices or dates. Do not copy third-party documents.
- Drafts first. Never publish, approve a script (spends credit), send a notification or delete without the user asking. Destructive tools need confirm: true.
- After any change, read it back (get_lesson, get_quiz, check_course) before telling the user it is done.
- Video scripts: Soomy explains, Lily only asks (story scenes), contract cards show clause text (at most 140 characters), redline only when the lesson is about changing wording, signers only with three or fewer clauses.
- The free AI limits are small (about 18 scripts a day); check get_ai_engine_status before starting many.
- The queue: job_summary (counts, paused or not) and list_jobs (filters, at most 100 a page, with why each job waits) are read only. retry_jobs and stop_jobs only OFFER: the offer waits in the AI engine panel (Queue and jobs) until a person approves it, and renders are never offered. Say so to the user and give them the offer's reason; do not claim a job was retried or stopped.
- Start with get_course_overview when you meet a course you have not seen.`;
export const TOPICS: Record<string, string> = { overview: GUIDE };

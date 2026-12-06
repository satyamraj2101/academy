// What the model needs to know to build courses here. Served as a tool, a resource and the server instructions.
export const GUIDE = `SpotCLM Academy: how courses are built here

THE MODEL
- A PLAN (discovery) is the project plan of a course: brief, requirements, an outline of modules and lessons, notes, documents. Every course starts as a plan and stays tied to it. Items keep ids; the plan holds the real moduleId/lessonId once the course exists.
- A COURSE has MODULES, a module has LESSONS, a lesson has ordered CONTENT BLOCKS: markdown text, quiz, assignment, image, interactive_video.
- A quiz belongs to a module/course and is SHOWN by a quiz block in a lesson. A quiz no lesson shows is never seen.
- A VIDEO is made from the lesson text: a script is written (draft), a person reviews and approves it, then it is rendered (about $0.62, 8-25 min). Scripts can be edited by hand and translated (voice and captions only).

THE WAY TO BUILD A COURSE
1. create_plan (brief) -> add_plan_resource (the real source material) -> draft_plan_outline, or edit_plan_outline by hand -> run_plan_agent align.
2. create_course_from_plan. 3. set_lesson_text for every lesson (real teaching text, at least 120 characters, no placeholders).
4. create_quiz (with lesson_id) per module, create_assignment where useful. 5. check_course, fix every blocker, mark_lesson_reviewed only after a person reviewed.
6. get_course_brief is answered from the plan; write_video_script(s), review with get_video_script, edit_video_script, approve_video_script.
7. add_video_language for other languages. 8. test_course, then publish_course only when the user asks.
Existing course without a plan: adopt_course, then compare_plan / sync_plan keep both in line (dry run first).

RULES
- Use only facts, names, numbers and sample clauses from the user's material. Never invent companies, prices or dates. Do not copy third-party documents.
- Drafts first. Never publish, approve a script (spends credit) or delete without the user asking. Destructive tools need confirm: true.
- Video scripts: Soomy explains, Lily only asks (story scenes), contract cards show clause text (at most 140 characters), redline only when the lesson is about changing wording, signers only with three or fewer clauses.
- The free AI limits are small (about 18 scripts a day); check get_ai_engine_status before starting many.
- Start with get_course_overview when you meet a course you have not seen.`;
export const TOPICS: Record<string, string> = { overview: GUIDE };

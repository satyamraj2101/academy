// Lesson videos: the questions that shape them, the script that is written and edited, the approval that triggers the render, and other languages.
import { z } from 'zod';
import { q } from '../client.js';
import { tool, type ToolDef } from '../tool.js';

const sceneEdit = z.object({
  narration: z.string().optional().describe('What Soomy says. At most 900 characters. Every cue phrase, Indoo phrase and Lily phrase of the scene must still appear in it.'),
  title: z.string().optional(), mood: z.enum(['warm', 'excited', 'worried', 'calm', 'curious', 'delighted']).optional(), hint: z.string().max(200).optional(),
  indoo: z.object({ say: z.string().max(90), at: z.string().optional() }).nullable().optional().describe('Indoo\'s short line, tied to a phrase of the narration; null removes it.'),
  lily: z.object({ say: z.string().max(220), before: z.string().optional(), face: z.string().optional() }).nullable().optional().describe('Only in a "story" scene. Lily only ever asks.'),
  terms: z.array(z.object({ term: z.string().max(40), meaning: z.string().max(140) })).max(3).optional(),
  cues: z.array(z.object({ item: z.string().optional(), focus: z.string().optional(), at: z.string() })).optional(),
  quiz: z.object({ question: z.string().max(200), options: z.array(z.string().max(80)).length(3), answer: z.number().int().min(0).max(2), explanation: z.string().max(260) }).optional().describe('Only for a question scene.'),
});

export const videoTools: ToolDef<any>[] = [
  tool({
    name: 'get_course_brief', title: 'Read the video questions of a course', readOnly: true,
    description: 'The questions the video studio needs answered before any script is written (audience, tone, what must be remembered) for the whole course and for each lesson, with the answers so far. A course made from a plan has them answered from the plan. Required ones must be answered or scripts are refused.',
    input: { course_id: z.string(), lesson_id: z.string().optional() },
    run: ({ course_id, lesson_id }, { api }) => api.get(`/academy/course-brief${q({ courseId: course_id, lessonId: lesson_id })}`),
  }),
  tool({
    name: 'answer_course_brief', title: 'Answer the video questions',
    description: 'Saves answers to the video studio\'s questions. lesson_id empty means a question about the whole course.',
    input: { course_id: z.string(), answers: z.array(z.object({ lesson_id: z.string().optional(), qkey: z.string(), answer: z.string().optional(), skipped: z.boolean().optional() })).min(1) },
    run: ({ course_id, answers }, { api }) => api.put('/academy/course-brief', { courseId: course_id, answers: answers.map((a: any) => ({ lessonId: a.lesson_id || '', qkey: a.qkey, answer: a.answer, skipped: !!a.skipped })) }),
  }),
  tool({
    name: 'list_video_scripts', title: 'List the video scripts of a course', readOnly: true,
    description: 'The newest script of every lesson with its state: writing, review (waiting for your approval), approved, rendering (the video is being made), published (the video is live), failed, rejected.',
    input: { course_id: z.string() },
    run: ({ course_id }, { api }) => api.get(`/academy/video-drafts${q({ courseId: course_id })}`),
  }),
  tool({
    name: 'get_video_script', title: 'Read a video script', readOnly: true,
    description: 'One script in full: every scene with what Soomy says, the card shown on the big screen (a contract page has clauses, redlines, signers), Indoo\'s and Lily\'s lines, key terms and questions, plus the reviewer\'s notes and flags.',
    input: { draft_id: z.string() },
    run: ({ draft_id }, { api }) => api.get(`/academy/video-drafts${q({ id: draft_id })}`),
  }),
  tool({
    name: 'write_video_script', title: 'Have a video script written',
    description: 'Starts writing a lesson\'s video script (a background job, a few minutes; it uses the free AI limits and may wait for them). Needs the course brief answered and at least 120 characters of lesson text. Nothing is rendered or paid for until a script is approved. Pass based_on_draft_id with comments to rewrite only some scenes of an earlier script.',
    input: { course_id: z.string(), lesson_id: z.string(), note: z.string().optional(), based_on_draft_id: z.string().optional(), comments: z.array(z.object({ scene: z.number().int().min(1), scene_id: z.string().optional(), text: z.string() })).optional(), account: z.string().optional().describe('Which Modal account does the work (see list_modal_accounts). Leave out for any account.') },
    run: ({ course_id, lesson_id, note, based_on_draft_id, comments, account }, { api }) => api.post('/academy/video-drafts', { action: 'write', ...(account ? { account } : {}), courseId: course_id, lessonId: lesson_id, note: note || '', ...(based_on_draft_id ? { basedOn: based_on_draft_id, feedback: (comments || []).map((c: any) => ({ scene: c.scene, ...(c.scene_id ? { sceneId: c.scene_id } : {}), text: c.text })) } : {}) }),
  }),
  tool({
    name: 'write_video_scripts', title: 'Have scripts written for many lessons',
    description: 'Starts scripts for every lesson of a course that has enough text and no script or video yet (or only the lessons you list). Lessons that are skipped are listed with the reason.',
    input: { course_id: z.string(), lesson_ids: z.array(z.string()).optional(), account: z.string().optional().describe('Which Modal account does the work (see list_modal_accounts). Leave out for any account.') },
    run: ({ course_id, lesson_ids, account }, { api }) => api.post('/academy/video-drafts', { action: 'write-all', ...(account ? { account } : {}), courseId: course_id, ...(lesson_ids ? { lessonIds: lesson_ids } : {}) }),
  }),
  tool({
    name: 'edit_video_script', title: 'Edit the words of a video script',
    description: 'Changes the words of a script by hand, scene by scene (narration, Indoo and Lily lines, key terms, hint, cues, the question of a question scene). A script in review is changed in place. A published script is saved as a NEW version in review, and the live video stays as it is until that version is approved and made again. The rules of the video maker are checked and a rule that is broken is refused with the reason. The picture cards are not edited here.',
    input: { draft_id: z.string(), scenes: z.record(sceneEdit).describe('Scene id -> the changes for that scene.'), title: z.string().optional() },
    run: ({ draft_id, scenes, title }, { api }) => api.post('/academy/video-drafts', { action: 'edit', draftId: draft_id, scenes, ...(title ? { title } : {}) }),
  }),
  tool({
    name: 'import_video_script', title: 'Open the script of an existing video',
    description: 'A video made earlier keeps its script as a file. This reads it and keeps it as a script that can be edited and translated. Videos made by the older video maker have a different script shape and are refused: make the video again once.',
    input: { lesson_id: z.string() },
    run: ({ lesson_id }, { api }) => api.post('/academy/video-drafts', { action: 'import', lessonId: lesson_id }),
  }),
  tool({
    name: 'approve_video_script', title: 'Approve a script and make the video',
    description: 'Approves scripts in review so their videos are made (about 8 to 25 minutes of cloud time each, about $0.62). Only approve when the user asked for it or a person has read the script; this spends the cloud credit.',
    input: { draft_ids: z.array(z.string()).min(1).max(60), account: z.string().optional().describe('Which Modal account does the work (see list_modal_accounts). Leave out for any account.') },
    run: ({ draft_ids, account }, { api }) => api.post('/academy/video-drafts', { action: 'approve', ...(account ? { account } : {}), draftIds: draft_ids }),
  }),
  tool({
    name: 'reject_video_script', title: 'Reject a script',
    description: 'Sets a script in review aside. If it was a revision of a live video, the live video\'s script becomes the current one again.',
    input: { draft_id: z.string(), note: z.string().optional() },
    run: ({ draft_id, note }, { api }) => api.post('/academy/video-drafts', { action: 'reject', draftId: draft_id, ...(note ? { note } : {}) }),
  }),
  tool({
    name: 'list_jobs', title: 'See what the engine is doing', readOnly: true,
    description: 'The newest video jobs of a course (scripts being written, videos being rendered, languages being made) with their step and any failure. A job may be waiting for the free AI limit to start again.',
    input: { course_id: z.string() },
    run: ({ course_id }, { api }) => api.get(`/academy/ai-jobs${q({ courseId: course_id })}`),
  }),
  tool({
    name: 'get_job', title: 'Read one job', readOnly: true,
    description: 'One background job: its type, state, progress step, result and error.',
    input: { job_id: z.string() },
    run: ({ job_id }, { api }) => api.get(`/academy/ai-jobs${q({ id: job_id })}`),
  }),

  tool({
    name: 'list_video_languages', title: 'List the languages of a lesson video', readOnly: true,
    description: 'The other languages a lesson video has or is getting (voice and captions): state, whether the English script changed since, whether there is a voice for it.',
    input: { lesson_id: z.string() },
    run: async ({ lesson_id }, { api }) => (await api.get(`/academy/video-locales${q({ lessonId: lesson_id })}`)).locales,
  }),
  tool({
    name: 'add_video_language', title: 'Translate a lesson video into another language',
    description: 'Starts translating the narration of a lesson video into another language (a background job on the free AI limits). The result waits in review: read it with get_video_language, change it with edit_video_language, then approve_video_language makes the voice and captions. The picture is not made again, so on-screen cards stay in English. Languages with a voice: ar da de el es fi fr he hi it ja ko ms nl no pl pt ru sv sw tr zh. Any other code gets captions only.',
    input: { lesson_id: z.string(), locale: z.string().describe('A language code like "hi", "es" or "pt-BR".'), label: z.string().optional().describe('The name learners see; default: the language\'s name.'), account: z.string().optional().describe('Which Modal account does the work (see list_modal_accounts). Leave out for any account.') },
    run: ({ lesson_id, locale, label, account }, { api }) => api.post('/academy/video-locales', { action: 'translate', ...(account ? { account } : {}), lessonId: lesson_id, locale, ...(label ? { label } : {}) }),
  }),
  tool({
    name: 'get_video_language', title: 'Read a translation', readOnly: true,
    description: 'One language of a lesson video, scene by scene: the English, the time the scene has, how many characters fit, and the translation, with what is missing or too long.',
    input: { locale_id: z.string() },
    run: ({ locale_id }, { api }) => api.get(`/academy/video-locales${q({ id: locale_id })}`),
  }),
  tool({
    name: 'edit_video_language', title: 'Change a translation',
    description: 'Changes what is said in some scenes of a language. A language that is live goes back to review (its voice stays live until it is made again).',
    input: { locale_id: z.string(), lines: z.record(z.string()).describe('Scene id -> the new text.') },
    run: ({ locale_id, lines }, { api }) => api.post('/academy/video-locales', { action: 'edit', id: locale_id, lines }),
  }),
  tool({
    name: 'approve_video_language', title: 'Make the voice and captions of a language',
    description: 'Approves a translation so its voice and captions are made and added to the video (a GPU job, a few minutes; the voice is fitted to each scene\'s time). Lines too long for their scene are refused unless allow_long is set. Only when the user asked for it or a person read the translation.',
    input: { locale_id: z.string(), allow_long: z.boolean().optional(), account: z.string().optional().describe('Which Modal account does the work (see list_modal_accounts). Leave out for any account.') },
    run: ({ locale_id, allow_long, account }, { api }) => api.post('/academy/video-locales', { action: 'approve', ...(account ? { account } : {}), id: locale_id, ...(allow_long ? { allowLong: true } : {}) }),
  }),
  tool({
    name: 'remove_video_language', title: 'Remove a language from a video', destructive: true,
    description: 'Takes the language\'s voice and captions off the video and deletes its translation. The video and its other languages stay.',
    input: { locale_id: z.string() },
    run: ({ locale_id }, { api }) => api.post('/academy/video-locales', { action: 'remove', id: locale_id }),
  }),
  tool({
    name: 'dismiss_review_warning', title: 'Mark a script warning as expected',
    description: 'Hides one warning on a script (for example a recap that repeats on purpose), or brings it back with dismissed: false. Give the warning\'s exact text as get_video_script shows it in review.flags. A new version of the script shows all its warnings again.',
    input: { draft_id: z.string(), text: z.string().min(1), dismissed: z.boolean().default(true) },
    run: ({ draft_id, text, dismissed }, { api }) => api.post('/academy/video-drafts', { action: 'dismiss', draftId: draft_id, text, dismissed }),
  }),
  // ---------------------------------------------------------------- timed buttons over a lesson video
  tool({
    name: 'list_video_buttons', title: 'See the timed buttons of a lesson\'s videos', readOnly: true,
    description: 'For each video of the lesson: its length, its buttons (time, how long it stays, label, where it leads) and the suggestions waiting for a person, plus the quizzes, exercises, assignments and files of the lesson a button can lead to.',
    input: { lesson_id: z.string() },
    run: ({ lesson_id }, { api }) => api.get(`/academy/video-buttons${q({ lessonId: lesson_id })}`),
  }),
  tool({
    name: 'suggest_video_buttons', title: 'Suggest timed buttons from a video\'s chapters',
    description: 'Works suggestions out from what each chapter of the video says and what the lesson holds (an exercise, a quiz, a handout; an enroll button on a free preview). No AI model is used. The suggestions only wait: a person approves each one in the lesson\'s video panel before any learner sees it.',
    input: { lesson_id: z.string(), video_id: z.string() },
    run: ({ lesson_id, video_id }, { api }) => api.post('/academy/video-buttons', { action: 'suggest', lessonId: lesson_id, videoId: video_id }),
  }),
  tool({
    name: 'set_video_buttons', title: 'Offer timed buttons for a video',
    description: 'Offers buttons shown over the video at a set time for a few seconds (3 to 30; they never pause the video): label up to 40 characters, a target of type link (https only), download (a file of the course under /api/assets/), section (an anchor such as ex-<id> or asn-<id>), quiz (quizId) or enroll (shown only to visitors who have not enrolled). Each is checked, then kept as a SUGGESTION that a person approves in the lesson\'s video panel; nothing changes for learners until then.',
    input: {
      lesson_id: z.string(), video_id: z.string(), reason: z.string().optional().describe('Why, in a sentence. The approver sees it.'),
      buttons: z.array(z.object({
        at: z.number().min(0).describe('Seconds from the start.'), seconds: z.number().min(3).max(30).optional().describe('How long it stays on screen. Default 8.'), label: z.string().min(1).max(40),
        target: z.discriminatedUnion('type', [z.object({ type: z.literal('link'), url: z.string() }), z.object({ type: z.literal('download'), url: z.string() }), z.object({ type: z.literal('section'), anchor: z.string() }), z.object({ type: z.literal('quiz'), quizId: z.string() }), z.object({ type: z.literal('enroll') })]),
      })).min(1).max(12),
    },
    run: ({ lesson_id, video_id, buttons, reason }, { api }) => api.post('/academy/video-buttons', { action: 'set', lessonId: lesson_id, videoId: video_id, buttons, ...(reason ? { reason } : {}) }),
  }),
];

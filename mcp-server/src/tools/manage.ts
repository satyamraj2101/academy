// Running a course once it exists: what learners said, grading, students, certificates, coupons, messages, and moving whole plans and courses in and out as zip files.
import { z } from 'zod';
import { q } from '../client.js';
import { tool, type Ctx, type ToolDef } from '../tool.js';
import { fileBytes } from '../files.js';

const readZip = async (src: { file_path?: string; url?: string }, ctx: Ctx) => {
  const { bytes, name } = await fileBytes(src, ctx, 'zip');
  const form = new FormData();
  form.append('file', new Blob([bytes as BlobPart], { type: 'application/zip' }), name.endsWith('.zip') ? name : `${name}.zip`);
  return form;
};
const WHERE = { file_path: z.string().optional().describe('A zip on this computer (only when this server runs on your computer).'), url: z.string().url().optional().describe('An https address the zip can be downloaded from.') };

export const manageTools: ToolDef<any>[] = [
  // ------------------------------------------------------------ what learners say
  tool({
    name: 'list_learner_feedback', title: 'Read what learners said about the videos', readOnly: true,
    description: 'Feedback from learners on a course\'s lesson videos (wrong, unclear, typo, audio or video, idea, love), newest first, with the lesson, the second in the video and the person, plus counts per state. Filter by lesson or state (new, in_revision, done, dismissed).',
    input: { course_id: z.string(), lesson_id: z.string().optional(), status: z.enum(['new', 'in_revision', 'done', 'dismissed']).optional() },
    run: ({ course_id, lesson_id, status }, { api }) => api.get(`/academy/content-feedback${q({ courseId: course_id, lessonId: lesson_id, status })}`),
  }),
  tool({
    name: 'triage_learner_feedback', title: 'Mark learner feedback as handled',
    description: 'Sets the state of up to 100 feedback items: new, in_revision, done or dismissed.',
    input: { ids: z.array(z.string()).min(1).max(100), status: z.enum(['new', 'in_revision', 'done', 'dismissed']) },
    run: ({ ids, status }, { api }) => api.patch('/academy/content-feedback', { ids, status }),
  }),

  // ------------------------------------------------------------ grading
  tool({
    name: 'list_submissions', title: 'List what learners handed in', readOnly: true,
    description: 'Assignment submissions and short-answer quiz answers, newest first, with the learner, the question and any grade. Filter by status (for example "submitted" or "pending" for ungraded work) and kind. Returns at most limit items (default 50).',
    input: { status: z.string().optional(), kind: z.enum(['assignment', 'quiz_short_answer']).optional(), limit: z.number().int().min(1).max(200).default(50) },
    run: async ({ status, kind, limit }, { api }) => {
      const all: any[] = (await api.get('/academy/grading')).submissions || [];
      const rows = all.filter(s => (!status || s.status === status) && (!kind || s.kind === kind));
      return { total: rows.length, shown: Math.min(limit, rows.length), submissions: rows.slice(0, limit) };
    },
  }),
  tool({
    name: 'grade_submission', title: 'Grade a submission',
    description: 'Records a grade and feedback for one submission (id and kind from list_submissions). A short-answer quiz grade also re-scores the learner\'s quiz attempt. The learner sees the feedback.',
    input: { submission_id: z.string(), kind: z.enum(['assignment', 'quiz_short_answer']).default('assignment'), status: z.string().default('graded'), grade_score: z.number().min(0).optional(), feedback_text: z.string().max(5000).optional() },
    run: ({ submission_id, kind, status, grade_score, feedback_text }, { api }) => api.post('/academy/grading', { submission_id, kind, status, grade_score, feedback_text }),
  }),
  tool({
    name: 'list_peer_reviewers', title: 'See who reviews a submission', readOnly: true,
    description: 'The students assigned to review one submission.',
    input: { submission_id: z.string() },
    run: ({ submission_id }, { api }) => api.get(`/academy/peer-reviews${q({ submissionId: submission_id })}`),
  }),
  tool({
    name: 'assign_peer_reviewer', title: 'Ask a student to review a submission',
    description: 'Assigns one student as a reviewer of a submission. Refused if they already are.',
    input: { submission_id: z.string(), reviewer_user_id: z.string() },
    run: ({ submission_id, reviewer_user_id }, { api }) => api.post('/academy/peer-reviews', { submission_id, reviewer_user_id }),
  }),

  // ------------------------------------------------------------ people and certificates (read only)
  tool({
    name: 'list_students', title: 'List the students', readOnly: true,
    description: 'Students, newest first, a page at a time (email, name, role, active, credit balance). This tool only reads; it cannot change a student or their credit.',
    input: { page: z.number().int().min(1).default(1), page_size: z.number().int().min(1).max(100).default(25) },
    run: ({ page, page_size }, { api }) => api.get(`/academy/students${q({ page, pageSize: page_size })}`),
  }),
  tool({
    name: 'list_certificates', title: 'List the certificates issued', readOnly: true,
    description: 'Certificates issued so far: the credential code, the student, the course and the date.',
    input: {},
    run: async (_a, { api }) => { const r = await api.get('/academy/certificates'); return r.certificates ?? r; },
  }),
  tool({
    name: 'get_dashboard', title: 'See the numbers', readOnly: true,
    description: 'The admin dashboard figures: students, enrolments, activity.',
    input: {},
    run: (_a, { api }) => api.get('/dashboard'),
  }),

  // ------------------------------------------------------------ coupons and messages
  tool({
    name: 'list_coupons', title: 'List the coupons', readOnly: true,
    description: 'All coupons with their discount, uses and expiry.',
    input: {},
    run: async (_a, { api }) => { const r = await api.get('/academy/coupons'); return r.coupons ?? r; },
  }),
  tool({
    name: 'create_coupon', title: 'Create a coupon',
    description: 'Creates a discount code (stored in capitals). percentage is 1 to 100; fixed is an amount in cents. Optionally limit the number of uses and set an expiry date (ISO).',
    input: { code: z.string().min(2).max(40), discount_type: z.enum(['percentage', 'fixed']), discount_amount: z.number().positive(), max_uses: z.number().int().min(1).optional(), expires_at: z.string().optional() },
    run: (a, { api }) => api.post('/academy/coupons', a),
  }),
  tool({
    name: 'set_coupon_active', title: 'Turn a coupon on or off',
    description: 'Activates or deactivates a coupon. Learners who already used it keep their discount.',
    input: { coupon_id: z.string(), is_active: z.boolean() },
    run: ({ coupon_id, is_active }, { api }) => api.patch('/academy/coupons', { id: coupon_id, is_active }),
  }),
  tool({
    name: 'send_notification', title: 'Send a message to learners', destructive: true,
    description: 'Puts a notification in the inbox of every active student (audience all), everyone enrolled in a course (course, with course_id) or one person (user, with user_id). It cannot be recalled.',
    input: { audience: z.enum(['all', 'course', 'user']), title: z.string().min(1).max(120), message: z.string().min(1).max(1000), course_id: z.string().optional(), user_id: z.string().optional(), action_url: z.string().optional().describe('A page learners are taken to when they open it, for example /courses/<id>.') },
    run: ({ audience, title, message, course_id, user_id, action_url }, { api }) => {
      if (audience === 'course' && !course_id) throw new Error('audience "course" needs course_id.');
      if (audience === 'user' && !user_id) throw new Error('audience "user" needs user_id.');
      return api.post('/academy/notifications', { audience, title, message, courseId: course_id, userId: user_id, action_url });
    },
  }),

  // ------------------------------------------------------------ zip files in and out (this computer's files)
  tool({
    name: 'export_plan_zip', title: 'Save a course plan as a zip',
    description: 'Gets the whole plan (readable files, its attached documents and instructions for another AI) as a zip, so it can be worked on elsewhere and brought back with import_plan_zip. On your computer give save_to (a path to write). Online it returns a download link that works for one hour.',
    input: { plan_id: z.string(), save_to: z.string().optional().describe('Where to write the zip, for example C:/Users/me/Desktop/plan.zip. Leave out online.') },
    run: async ({ plan_id, save_to }, ctx) => {
      const f = await ctx.api.download(`/academy/discovery-zip${q({ id: plan_id })}`);
      if (save_to) {
        if (!ctx.files?.write) throw new Error('This connection cannot write files to your computer. Leave save_to out and you get a download link instead.');
        await ctx.files.write(save_to, f.bytes);
        return { saved: save_to, bytes: f.bytes.length };
      }
      if (!ctx.files?.share) throw new Error('Give save_to, a path to write the zip to.');
      return { download_url: await ctx.files.share(f.bytes, `plan-${plan_id.slice(0, 8)}.zip`, 'application/zip'), expires: 'in one hour', bytes: f.bytes.length };
    },
  }),
  tool({
    name: 'import_plan_zip', title: 'Read a changed plan zip back in',
    description: 'Reads a plan zip (from export_plan_zip) and lists every change it would make. It changes nothing unless apply is true, and even then it only offers the changes as a proposal that a person approves in the plan\'s Changes tab; the plan itself does not change until then. To apply, pass the plan\'s current version (from get_plan): it is refused if the plan changed since. Removals are only applied with apply_removals: true. Give the zip as an https url, or a file_path when this server runs on your computer.',
    input: { plan_id: z.string(), ...WHERE, apply: z.boolean().default(false), version: z.number().int().optional(), apply_removals: z.boolean().default(false) },
    run: async ({ plan_id, file_path, url, apply, version, apply_removals }, ctx) => {
      if (apply && version === undefined) throw new Error('To apply, pass version (the plan\'s current version from get_plan).');
      const form = await readZip({ file_path, url }, ctx);
      form.append('id', plan_id);
      if (apply) { form.append('apply', '1'); form.append('version', String(version)); }
      if (apply_removals) form.append('applyRemovals', '1');
      return ctx.api.postForm('/academy/discovery-zip', form);
    },
  }),
  tool({
    name: 'import_course_zip', title: 'Build modules and lessons from a zip of folders',
    description: 'Reads a zip whose folders are modules ("1_Intro", "02 - Basics") and whose files are lessons and media, and adds them to the course. It ADDS to the course; it does not replace what is there. Use it for bringing existing material in. Give the zip as an https url, or a file_path when this server runs on your computer.',
    input: { course_id: z.string(), ...WHERE },
    run: async ({ course_id, file_path, url }, ctx) => ctx.api.postForm(`/academy/courses/${course_id}/import-zip`, await readZip({ file_path, url }, ctx)),
  }),
];

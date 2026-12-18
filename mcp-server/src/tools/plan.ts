// The course plan (the "discovery" of the admin): the project plan every course is built from and tracked against.
import { z } from 'zod';
import { q } from '../client.js';
import { tool, type ToolDef } from '../tool.js';
import { applyOps, applyDraft, type Op, type PlanDoc } from '../planOps.js';

const briefShape = z.object({
  topic: z.string().optional().describe('What the course is about, at least two words.'),
  audience: z.string().optional().describe('Who it is for, in a short sentence.'),
  level: z.enum(['Beginner', 'Intermediate', 'Advanced', 'Expert']).optional(),
  goal: z.string().optional().describe('What a learner can do after it, in at least six words.'),
  duration: z.string().optional().describe('For example "4 weeks".'),
  tone: z.string().optional(),
}).describe('The brief. Fields you leave out stay as they are.');
const requirementsShape = z.object({
  must: z.array(z.string()).optional().describe('Things the course must cover.'),
  avoid: z.array(z.string()).optional().describe('Things to keep out.'),
  examples: z.array(z.string()).optional().describe('Examples to use.'),
  facts: z.array(z.string()).optional().describe('Facts, names and numbers the course may use (nothing else will be invented).'),
}).describe('Requirements. Lists you give replace the old list.');

const opSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('add_module'), title: z.string(), description: z.string().optional(), objectives: z.array(z.string()).optional(), at: z.number().int().optional().describe('Position, starting at 0. Default: the end.'), want_quiz: z.boolean().optional() }),
  z.object({ op: z.literal('update_module'), module: z.string().describe('The module id or its exact title.'), title: z.string().optional(), description: z.string().optional(), objectives: z.array(z.string()).optional(), want_quiz: z.boolean().optional() }),
  z.object({ op: z.literal('remove_module'), module: z.string() }),
  z.object({ op: z.literal('move_module'), module: z.string(), to: z.number().int() }),
  z.object({ op: z.literal('add_lesson'), module: z.string(), title: z.string(), summary: z.string().optional(), objectives: z.array(z.string()).optional(), key_points: z.array(z.string()).optional(), example: z.string().optional(), mistake: z.string().optional(), notes: z.string().optional(), at: z.number().int().optional(), want_video: z.boolean().optional(), want_assignment: z.boolean().optional() }),
  z.object({ op: z.literal('update_lesson'), lesson: z.string().describe('The lesson id or its exact title.'), title: z.string().optional(), summary: z.string().optional(), objectives: z.array(z.string()).optional(), key_points: z.array(z.string()).optional(), example: z.string().optional(), mistake: z.string().optional(), include: z.string().optional(), notes: z.string().optional(), want_video: z.boolean().optional(), want_assignment: z.boolean().optional() }),
  z.object({ op: z.literal('remove_lesson'), lesson: z.string() }),
  z.object({ op: z.literal('move_lesson'), lesson: z.string(), module: z.string().optional().describe('Another module, to move it there.'), to: z.number().int().optional() }),
]);

async function load(api: any, id: string) {
  const s = await api.get(`/academy/discovery${q({ id })}`);
  return s as { id: string; title: string; status: string; version: number; course_id: string | null; doc: PlanDoc; resources: any[]; readiness: any };
}
/** Read, change, save with the version; one retry when someone saved in between. */
/**
 * Read, then send the edit with the plan's version. The Academy never lets an outside AI change a plan by itself (requirement T8): the edit comes back as a proposal
 * that a person approves in the plan's Changes tab, and the plan stays as it is until then. One retry when someone saved in between.
 */
async function change(api: any, id: string, edit: (cur: { doc: PlanDoc; title: string }) => { doc: PlanDoc; title?: string }, reason?: string) {
  for (let attempt = 0; ; attempt++) {
    const cur = await load(api, id);
    const next = edit({ doc: cur.doc, title: cur.title });
    try {
      const r = await api.put('/academy/discovery', { id, version: cur.version, doc: next.doc, ...(next.title ? { title: next.title } : {}), ...(reason ? { reason } : {}) });
      if (r.proposed !== undefined) return { waiting_for_approval: !!r.proposed, proposal_id: r.proposed, summary: r.summary, affects: r.affects, note: r.note, ...(r.titleNotApplied ? { title_not_applied: true } : {}), plan_version: r.version, ...(r.rejectedBefore ? { rejected_before: r.rejectedBefore } : {}) };
      return { version: r.version, readiness: r.readiness, problems: r.problems };
    } catch (e: any) { if (e?.status === 409 && attempt < 1) continue; throw e; }
  }
}

export const planTools: ToolDef<any>[] = [
  tool({
    name: 'list_plans', title: 'List course plans', readOnly: true,
    description: 'Lists the course plans (discovery sessions): title, status (draft, converting, converted = a course exists), the course it made, size and how ready it is for the video engine.',
    input: {},
    run: async (_a, { api }) => (await api.get('/academy/discovery')).sessions,
  }),
  tool({
    name: 'get_plan', title: 'Read a course plan', readOnly: true,
    description: 'Reads one plan: brief, requirements, the outline (modules and lessons with ids), notes, glossary, the documents attached, how ready it is, and (once a course exists) how the course compares with it.',
    input: { plan_id: z.string() },
    run: async ({ plan_id }, { api }) => {
      const s = await load(api, plan_id);
      const compare = s.course_id ? (await api.get(`/academy/discovery${q({ id: plan_id, compare: 1 })}`).catch(() => null))?.plan ?? null : null;
      return { ...s, compare };
    },
  }),
  tool({
    name: 'create_plan', title: 'Start a course plan',
    description: 'Starts a new plan. This is where every course begins: write the brief first (topic, audience, level, goal, duration), then the requirements, then the outline. Returns the plan id. A new plan is written directly (there is nothing approved yet to protect); every later change to it goes through approval.',
    input: { title: z.string().optional(), brief: briefShape.optional(), requirements: requirementsShape.optional() },
    run: async ({ title, brief, requirements }, { api }) => {
      const doc: any = { brief: { topic: title || '', ...(brief || {}) }, requirements: requirements || {} };
      return api.post('/academy/discovery', { title: title || brief?.topic || 'Untitled plan', doc });
    },
  }),
  tool({
    name: 'update_plan', title: 'Change the brief, requirements, notes or glossary of a plan',
    description: 'Changes the plan\'s title, brief, requirements, notes and glossary. Use edit_plan_outline for modules and lessons. Brief fields you leave out stay; a list you give replaces that list. Works at any time, including after the course exists. It does not change the plan: it is kept as a proposal that a person approves in the plan\'s Changes tab (the plan itself stays as it is until then, so make all outline changes in one call and read the plan again after the person approves). A new title is not applied this way; change the title in the app.',
    input: {
      plan_id: z.string(), title: z.string().optional(), brief: briefShape.optional(), requirements: requirementsShape.optional(),
      notes: z.array(z.object({ title: z.string(), text: z.string() })).optional().describe('Replaces all notes.'),
      glossary: z.array(z.object({ term: z.string(), definition: z.string() })).optional().describe('Replaces the glossary.'),
      reason: z.string().optional().describe('Why, in a sentence. The approver sees it.'),
    },
    run: ({ plan_id, title, brief, requirements, notes, glossary, reason }, { api }) => change(api, plan_id, ({ doc, title: t }) => {
      const d = { ...doc, brief: { ...doc.brief, ...(brief || {}) }, requirements: { ...doc.requirements, ...(requirements || {}) }, ...(notes ? { notes } : {}), ...(glossary ? { glossary } : {}) };
      return { doc: d, title: title || t };
    }, reason),
  }),
  tool({
    name: 'edit_plan_outline', title: 'Edit the outline of a plan',
    description: 'Changes the modules and lessons of the plan with a list of small edits applied in order (add, change, remove or move a module or a lesson). Items are found by id or exact title. Each lesson should end up with a summary, an objective, two key points and an example; get_plan shows what each still needs. Removing from the plan never deletes from an existing course. It does not change the plan: it is kept as a proposal that a person approves in the plan\'s Changes tab (the plan itself stays as it is until then, so make all outline changes in one call and read the plan again after the person approves).',
    input: { plan_id: z.string(), ops: z.array(opSchema).min(1).max(60), reason: z.string().optional().describe('Why, in a sentence. The approver sees it.') },
    run: async ({ plan_id, ops, reason }, { api }) => {
      let log: string[] = [];
      const r = await change(api, plan_id, ({ doc }) => { const out = applyOps(doc, ops as Op[]); log = out.log; return { doc: out.doc }; }, reason);
      return { ...r, did: log };
    },
  }),
  tool({
    name: 'add_plan_resource', title: 'Add a document to a plan',
    description: 'Attaches text or a link to the plan. The outline drafter reads every document in full, and the video engine reads the parts a lesson is tied to. Paste the real source material here (policies, API notes, transcripts). Files (Word, PDF, Markdown) are uploaded in the admin.',
    input: { plan_id: z.string(), kind: z.enum(['text', 'link']), name: z.string(), text: z.string().optional(), url: z.string().optional(), note: z.string().optional() },
    run: ({ plan_id, kind, name, text, url, note }, { api }) => api.post('/academy/discovery-resources', { discoveryId: plan_id, kind, name, ...(text ? { text } : {}), ...(url ? { url } : {}), ...(note ? { note } : {}) }),
  }),
  tool({
    name: 'list_plan_resources', title: 'List the documents of a plan', readOnly: true,
    description: 'Lists the documents attached to a plan, with what was found in each (topics, terms, procedures) once they are read.',
    input: { plan_id: z.string() },
    run: async ({ plan_id }, { api }) => (await api.get(`/academy/discovery-resources${q({ discoveryId: plan_id })}`)).resources,
  }),
  tool({
    name: 'run_plan_agent', title: 'Ask the discovery agent',
    description: 'The discovery agent either interviews you (action "interview": the questions still worth answering) or checks the plan against itself (action "align": gaps, conflicts, wrong order, undefined terms). It changes nothing; apply what it finds with update_plan and edit_plan_outline.',
    input: { plan_id: z.string(), action: z.enum(['interview', 'align']) },
    run: ({ plan_id, action }, { api }) => api.post('/academy/discovery-agent', { id: plan_id, action }),
  }),
  tool({
    name: 'draft_plan_outline', title: 'Have the engine draft the outline',
    description: 'Starts the outline drafting engine as a background job. It reads every attached document in full, then designs the modules and lessons. It takes several minutes and runs on the free AI limits, so it may wait for them. Check it with get_plan_draft. Set analyze_only to just read the documents.',
    input: { plan_id: z.string(), modules: z.number().int().min(1).max(12).optional(), lessons_per_module: z.number().int().min(1).max(15).optional(), lesson_minutes: z.number().int().min(2).max(30).optional(), analyze_only: z.boolean().optional(), account: z.string().optional().describe('Which Modal account does the work (see list_modal_accounts). Leave out for any account.') },
    run: ({ plan_id, modules, lessons_per_module, lesson_minutes, analyze_only, account }, { api }) =>
      api.post('/academy/discovery-draft', { id: plan_id, analyzeOnly: !!analyze_only, ...(account ? { account } : {}), options: { ...(modules ? { modules } : {}), ...(lessons_per_module ? { lessonsPerModule: lessons_per_module } : {}), ...(lesson_minutes ? { lessonMinutes: lesson_minutes } : {}) } }),
  }),
  tool({
    name: 'get_plan_draft', title: 'See the drafted outline', readOnly: true,
    description: 'The state of the newest outline draft of a plan: queued, running (with the step), done (with the proposed modules, what each document covered, questions it could not answer) or failed.',
    input: { plan_id: z.string() },
    run: async ({ plan_id }, { api }) => (await api.get(`/academy/discovery-draft${q({ discoveryId: plan_id })}`)).job,
  }),
  tool({
    name: 'apply_plan_draft', title: 'Use the drafted outline',
    description: 'Offers the newest finished draft as a change to the plan. "replace" swaps the outline (modules and lessons with the same title keep their links to the real course); "append" adds the chosen modules after the existing ones. Read get_plan_draft first. It does not change the plan: it is kept as a proposal that a person approves in the plan\'s Changes tab (the plan itself stays as it is until then, so make all outline changes in one call and read the plan again after the person approves).',
    input: { plan_id: z.string(), mode: z.enum(['replace', 'append']), module_ids: z.array(z.string()).optional().describe('Only these proposed modules. Default: all.'), add_glossary: z.boolean().optional(), reason: z.string().optional().describe('Why, in a sentence. The approver sees it.') },
    run: async ({ plan_id, mode, module_ids, add_glossary, reason }, { api }) => {
      const job = (await api.get(`/academy/discovery-draft${q({ discoveryId: plan_id })}`)).job;
      if (!job || job.status !== 'done' || !job.result?.modules?.length) throw new Error(`There is no finished draft to use (${job ? `the newest is "${job.status}"` : 'none was started'}). Check get_plan_draft.`);
      const out = await change(api, plan_id, ({ doc }) => ({ doc: applyDraft(doc, job.result, { mode, moduleIds: module_ids, addGlossary: add_glossary }) }), reason);
      return { ...out, modulesUsed: (module_ids || job.result.modules.map((m: any) => m.id)).length, questionsFromTheEngine: job.result.questions || [] };
    },
  }),
  tool({
    name: 'create_course_from_plan', title: 'Create the course from the plan',
    description: 'Turns the plan into a real draft course: its modules, its lessons with a starter text, and the video studio\'s questions answered from the brief. The plan must be ready (get_plan shows what blocks it). Afterwards the plan stays the project plan: compare_plan and sync_plan keep them in line.',
    input: { plan_id: z.string() },
    run: async ({ plan_id }, { api }) => { const cur = await load(api, plan_id); return api.post('/academy/discovery', { action: 'create-course', id: plan_id, version: cur.version }); },
  }),
  tool({
    name: 'compare_plan', title: 'Compare the plan with the course', readOnly: true,
    description: 'For a plan that has a course: how far each module and lesson is (planned, created, written, reviewed, scripted, video), what each still needs against what the plan expects, what differs (title, description, order, a lesson moved), and what exists only in the course.',
    input: { plan_id: z.string() },
    run: async ({ plan_id }, { api }) => api.get(`/academy/discovery${q({ id: plan_id, compare: 1 })}`),
  }),
  tool({
    name: 'sync_plan', title: 'Bring the plan and the course in line',
    description: 'direction "push": the plan decides, so missing modules and lessons are created in the course and titles, descriptions and order follow the plan. direction "pull": the course decides, so the plan is offered what only the course has and its titles and order (a proposal a person approves in the Changes tab; the plan does not change until then). Lesson text is never changed and nothing is deleted. dry_run defaults to true, which only shows the changes; pass dry_run: false to make them.',
    input: { plan_id: z.string(), direction: z.enum(['push', 'pull']), dry_run: z.boolean().optional() },
    run: async ({ plan_id, direction, dry_run }, { api }) => { const cur = await load(api, plan_id); return api.post('/academy/discovery', { action: 'sync-course', id: plan_id, version: cur.version, direction, dryRun: dry_run !== false }); },
  }),
  tool({
    name: 'adopt_course', title: 'Make a plan for an existing course',
    description: 'Builds a plan from a course that has none (one made by hand or by an older tool): its modules and lessons become the outline, and from then on progress is tracked against it.',
    input: { course_id: z.string() },
    run: ({ course_id }, { api }) => api.post('/academy/discovery', { action: 'adopt-course', courseId: course_id }),
  }),
  tool({
    name: 'get_plan_template', title: 'Get the plan template', readOnly: true,
    description: 'The discovery template: one markdown file with fixed headings that you (or any AI) fill in, and the schema that says what each field takes. kind "filled" (needs plan_id) holds the plan as it stands, with an id line per module and lesson; kind "blank" is an empty copy with instructions; kind "schema" is the JSON schema with types and allowed values. Fill it in by keeping every heading and id line, then send it back with check_plan_template and submit_plan_template. Content that has no heading goes under "## Extra sections" as "### Extra: <name>" with a "Reason:" line.',
    input: { kind: z.enum(['filled', 'blank', 'schema']).optional().describe('Default: filled when plan_id is given, otherwise blank.'), plan_id: z.string().optional() },
    run: async ({ kind, plan_id }, { api }) => {
      const k = kind || (plan_id ? 'filled' : 'blank');
      if (k === 'schema') return api.get(`/academy/discovery-template${q({ kind: 'schema' })}`);
      if (k === 'filled' && !plan_id) throw new Error('plan_id is required for a filled template.');
      return api.get(`/academy/discovery-template${q({ kind: k, ...(k === 'filled' ? { id: plan_id } : {}), format: 'json' })}`);
    },
  }),
  tool({
    name: 'check_plan_template', title: 'Check a filled template', readOnly: true,
    description: 'Checks a filled template against the plan without changing anything: missing fields, invalid fields with the reason, every change it would make, and the extra sections with a report on how each could fit. A copy of a newer or unknown template version is refused; an older one is read with a note.',
    input: { plan_id: z.string(), markdown: z.string().describe('The whole filled template.'), apply_removals: z.boolean().optional().describe('Treat modules, lessons and notes missing from the copy as removed. Default false: they are kept.') },
    run: ({ plan_id, markdown, apply_removals }, { api }) => api.post('/academy/discovery-template', { action: 'preview', id: plan_id, markdown, applyRemovals: apply_removals === true }),
  }),
  tool({
    name: 'submit_plan_template', title: 'Send a filled template',
    description: 'Sends a filled template. The plan does not change: its changes wait as one proposal in the plan\'s Changes tab, under your name, for a person to approve, and extra sections wait in the template tray for a person to decide. Run check_plan_template first and fix what it lists.',
    input: { plan_id: z.string(), markdown: z.string(), apply_removals: z.boolean().optional() },
    run: ({ plan_id, markdown, apply_removals }, { api }) => api.post('/academy/discovery-template', { action: 'submit', id: plan_id, markdown, applyRemovals: apply_removals === true }),
  }),
  tool({
    name: 'list_plan_extras', title: 'List extra sections waiting', readOnly: true,
    description: 'The extra sections that filled templates brought for this plan, with a report on what the course site already handles for each, what it cannot yet, and the options. A person decides each one in the admin panel.',
    input: { plan_id: z.string() },
    run: ({ plan_id }, { api }) => api.get(`/academy/discovery-template${q({ kind: 'extras', id: plan_id })}`),
  }),
  tool({
    name: 'delete_plan', title: 'Delete a plan', destructive: true,
    description: 'Deletes the plan and its documents. A course made from it stays, but it loses its plan (adopt_course can make a new one).',
    input: { plan_id: z.string() },
    run: ({ plan_id }, { api }) => api.del(`/academy/discovery${q({ id: plan_id })}`),
  }),
];

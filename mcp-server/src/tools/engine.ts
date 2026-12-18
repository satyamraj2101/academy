// The engine behind scripts, outlines and videos: what it can do today and what it is doing now.
import { z } from 'zod';
import { tool, type ToolDef } from '../tool.js';
import { q } from '../client.js';

export const engineTools: ToolDef<any>[] = [
  tool({
    name: 'list_modal_accounts', title: 'Which Modal accounts can do the work', readOnly: true,
    description: 'The Modal accounts this site can send work to. Pass one of these names as `account` to draft_plan_outline, write_video_script(s), approve_video_script, add_video_language or approve_video_language to run that job on that account only; leave it out and any account takes it. Names only, never a key.',
    input: {},
    run: async (_a, { api }) => (await api.get('/academy/ai-engine?modalAccounts=1')).accounts,
  }),
  tool({
    name: 'get_ai_engine_status', title: 'What can the engine do today', readOnly: true,
    description: 'The AI engine\'s state: how many video scripts it can write today on the free limits and what is left, how many videos it can render in parallel, the queue (waiting and running jobs, including jobs waiting for a free limit to come back), this month\'s spend estimate, which accounts and keys are set up and healthy. Read it before starting many scripts or videos.',
    input: {},
    run: async (_a, { api }) => {
      const r = await api.get('/academy/ai-engine');
      return {
        capacity: r.capacity, queue: r.queue, spend: r.spend, workers: r.pages?.workers, geminiKeysOnTheSite: r.pages?.geminiKeys,
        accounts: (r.accounts || []).map((a: any) => ({ provider: a.provider, slot: a.slot, label: a.label, enabled: a.enabled, hasKey: !!a.key, dailyCap: a.cap })),
        probe: r.snapshot ? { at: r.snapshot.updatedAt, entries: (r.snapshot.entries || []).map((e: any) => ({ provider: e.provider, slot: e.slot, model: e.model, ok: e.ok })) } : null,
        waitingJobs: (r.jobs || []).filter((j: any) => j.status === 'queued').slice(0, 20).map((j: any) => ({ id: j.id, type: j.type, step: j.progress?.step })),
      };
    },
  }),
  tool({
    name: 'list_jobs', title: 'List the engine\'s jobs', readOnly: true,
    description: 'The engine\'s jobs (writing scripts, reviewing, rendering, building courses), newest first or in the order they will run, at most 100 a page. Each says its kind, status, course and lesson, tries, when it was made, started and finished, when it may start (`runAfter`), which workspace ran it, who made it, the error in plain words, and why it is waiting (quota, paused, a lease held, out of tries). Filter by status, kind, course, words in the lesson title, dates, or only the jobs of the person asking. Looks at the last 30 days unless `older` is true. Use it to find the ids that retry_jobs and stop_jobs offer to change.',
    input: {
      status: z.array(z.enum(['queued', 'running', 'failed', 'done'])).optional(), type: z.string().optional().describe('A job kind, for example lesson_script_write, lesson_script_review, lesson_video_render.'),
      course_id: z.string().optional(), lesson_words: z.string().optional().describe('Words from a lesson title, or a job id.'),
      from: z.string().optional().describe('YYYY-MM-DD'), to: z.string().optional().describe('YYYY-MM-DD'), only_mine: z.boolean().optional(), older: z.boolean().optional().describe('Also look beyond the last 30 days.'),
      order: z.enum(['newest', 'next']).optional().describe('"next" lists the jobs in the order they will be taken.'), limit: z.number().int().min(1).max(100).optional(), offset: z.number().int().min(0).optional(),
    },
    run: async (a, { api }) => {
      const r = await api.get(`/academy/job-queue${q({ status: a.status?.join(','), type: a.type, courseId: a.course_id, q: a.lesson_words, from: a.from, to: a.to, mine: a.only_mine ? 1 : undefined, older: a.older ? 1 : undefined, sort: a.order, limit: a.limit ?? 50, offset: a.offset })}`);
      return { total: r.total, more: r.more, offset: r.offset, paused: r.paused, jobs: (r.jobs || []).map((j: any) => ({ id: j.id, kind: j.type, status: j.status, state: j.state, courseId: j.courseId, course: j.courseTitle, lessonId: j.lessonId, lesson: j.lessonTitle, tries: j.attempts, createdAt: j.createdAt, startedAt: j.startedAt, finishedAt: j.finishedAt, runAfter: j.runAfter, ranOn: j.ranOn, createdBy: j.createdBy, error: j.errorPlain || j.error, why: j.why?.text })), offersWaiting: (r.proposals || []).length };
    },
  }),
  tool({
    name: 'job_summary', title: 'How the queue stands', readOnly: true,
    description: 'Counts of the engine\'s jobs per status and per kind over the last 30 days (or all time with `older`), whether the whole engine or any course is paused, how many waiting jobs are older than the window, and the offers waiting for a person. Cheap: counts only, no rows.',
    input: { older: z.boolean().optional() },
    run: async ({ older }, { api }) => {
      const r = await api.get(`/academy/job-queue${q({ older: older ? 1 : undefined, limit: 1 })}`);
      return { counts: r.counts, paused: r.paused, offersWaiting: (r.proposals || []).map((p: any) => ({ id: p.id, action: p.action, jobs: p.jobIds.length, reason: p.reason, offeredBy: p.proposedBy })) };
    },
  }),
  tool({
    name: 'retry_jobs', title: 'Offer to retry failed jobs',
    description: 'OFFERS to put failed jobs back in the queue (no tries used, start at once). Nothing changes: the offer waits in the AI engine panel (Queue and jobs) until a person reviews and approves it, and the person sees any warning first, such as that a retried script makes a newer version. Up to 50 job ids from list_jobs, with a reason the person will read. Video renders are never offered (they cost money): a person retries those in the panel.',
    input: { job_ids: z.array(z.string()).min(1).max(50), reason: z.string().min(5).max(300) },
    run: ({ job_ids, reason }, { api }) => api.post('/academy/job-queue', { action: 'propose', proposal: 'retry', ids: job_ids, reason }),
  }),
  tool({
    name: 'stop_jobs', title: 'Offer to stop jobs',
    description: 'OFFERS to stop waiting or failed jobs so they do not run. Nothing changes: the offer waits in the AI engine panel until a person approves it. Nothing that is running is killed. Up to 50 job ids from list_jobs, with a reason that is kept in the log. Video renders are never offered.',
    input: { job_ids: z.array(z.string()).min(1).max(50), reason: z.string().min(5).max(300) },
    run: ({ job_ids, reason }, { api }) => api.post('/academy/job-queue', { action: 'propose', proposal: 'stop', ids: job_ids, reason }),
  }),
];

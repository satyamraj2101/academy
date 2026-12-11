// The engine behind scripts, outlines and videos: what it can do today and what it is doing now.
import { tool, type ToolDef } from '../tool.js';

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
];

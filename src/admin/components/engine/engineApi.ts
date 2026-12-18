import { modalAccountBody } from '../../modalAccount';
import { adminFetch } from '../../hooks/useD1Query';
import type { Capacity, RenderCapacity, SetupStep, Snapshot, Provider } from '../../../../functions/api/admin/academy/_aiEngine';
import type { Spend } from '../../../../functions/api/admin/academy/_modalBilling';
export type { Spend };

export { PROVIDER_INFO, PROVIDERS, LESSON, RENDER, MODAL_GPU_LIMIT, GPUS_PER_VIDEO, planBatch, setupSteps, accountCapacity, quotaKey } from '../../../../functions/api/admin/academy/_aiEngine';
export type { Provider, SetupStep, Snapshot } from '../../../../functions/api/admin/academy/_aiEngine';
export { fieldsFor, type KeyField } from '../../../../functions/api/admin/academy/_keyVault';
export type { KeyMeta } from '../../../../functions/api/admin/academy/_keyVaultStore';
import type { KeyMeta } from '../../../../functions/api/admin/academy/_keyVaultStore';

export interface EngineAccount { id: string; provider: Provider; slot: number; label: string; enabled: boolean; cap: number | null; notes: string; updatedBy?: string; updatedAt?: string; key?: KeyMeta | null }
export interface KeyTestResult { ok: boolean | null; ms: number; message: string }
export interface UsageRow { key: string; provider?: string; slot?: number; model?: string; day: string; calls: number; tokens: number }
export interface TodayRow { key: string; calls: number; tokens: number; cooldownUntil: string | null; reason: string | null }
export interface EngineJob { id: string; type: string; status: string; progress: { step?: string; done?: number; total?: number } | null; error: string | null; attempts: number; created_by?: string; created_at: string; started_at?: string | null; finished_at?: string | null }
export interface Engine {
  accounts: EngineAccount[];
  vault: { ready: boolean; problem: string; canEdit: boolean };
  snapshot: (Snapshot & { updatedAt?: string; reportedBy?: string }) | null;
  pages: { geminiKeys: number; workersAi: boolean; workers: number };
  usage: UsageRow[]; today: TodayRow[]; jobs: EngineJob[]; queue: { waiting: number; running: number };
  capacity: { scripts: Capacity; render: RenderCapacity; batchOf16: { scriptDays: number | null; renderHours: number | null; renderUsd: number }; leftToday: number; waitingScripts: number; daysToClear: number | null };
  spend: { month: string; scriptsWritten: number; videosRendered: number; estimatedUsd: number; perVideoUsd: number; note: string; budget?: { monthlyUsd: number | null; warnPct: number; state: 'none' | 'ok' | 'warn' | 'over'; pct: number | null; leftUsd: number | null } };
}

const post = (body: unknown) => adminFetch('/academy/ai-engine', { method: 'POST', body: JSON.stringify(body) });
export function errorText(e: unknown): string { const raw = e instanceof Error ? e.message : String(e); try { const j = JSON.parse(raw); return String(j.error || raw); } catch { return raw.slice(0, 300); } }

export const engineApi = {
  get: () => adminFetch('/academy/ai-engine') as Promise<Engine>,
  saveAccount: (a: Partial<EngineAccount> & { provider: Provider; slot: number; label: string }) => post({ action: 'save-account', ...a }) as Promise<{ id: string; steps: SetupStep[] }>,
  deleteAccount: (id: string) => post({ action: 'delete-account', id }) as Promise<{ ok: true; note: string }>,
  /** The key goes to the server over HTTPS and is never returned. `values` is keyed by the variable name (GEMINI_API_KEY_2). */
  saveKey: (provider: Provider, slot: number, values: Record<string, string>, label?: string) => post({ action: 'save-key', provider, slot, values, label }) as Promise<{ ok: true; replaced: boolean; last4: string; test: KeyTestResult; note: string }>,
  testKey: (provider: Provider, slot: number) => post({ action: 'test-key', provider, slot }) as Promise<{ test: KeyTestResult }>,
  deleteKey: (provider: Provider, slot: number) => post({ action: 'delete-key', provider, slot }) as Promise<{ ok: true; note: string }>,
  check: () => post({ action: 'check', ...modalAccountBody() }) as Promise<{ jobId: string; started?: boolean; already?: boolean; workers?: number }>,
};

// ---- Modal workspaces (the "Modal workspaces" tab)
export interface WorkerProbe { state: 'up' | 'waking' | 'unreachable' | 'unknown'; sha: string; account: string; deployedAt: string; ms: number; message: string }
export interface Workspace {
  id: string; slot: number; address: string;
  running: { jobId: string; type: string; lesson: string; since: string | null }[]; rendering: number; gpusInUse: number;
  videosThisMonth: number; creditUsedUsd: number; freeCreditUsd: number; creditLeftUsd: number;
  /** Real spend from Modal's billing report when it was read, otherwise the estimate, with the reason. */
  spend: Spend;
  lastJob: { type: string; status: string; at: string | null; error: string; lesson: string } | null;
  /** site: set on the Pages project. stored: added on this page and kept encrypted. */
  source: 'site' | 'stored'; hasDeployToken: boolean; jobsLast4: string; addedBy: string | null; addedAt: string | null;
}
export interface Workspaces {
  workspaces: Workspace[]; unassignedVideos: number; freeCreditUsd: number; gpuLimit: number; gpusPerVideo: number; perVideoUsd: number; videosAtOnceEach: number;
  room: boolean; maxWorkspaces: number; vault: { ready: boolean; problem: string }; canAdd: boolean;
  /** The GitHub token that lets this page start the deploy: only whether it is stored, never the token. */
  deploy: { configured: boolean; last4: string; by: string | null; at: string | null; repo: string };
}
export interface DeployRun { status: string; conclusion: string | null; at: string; url: string; event: string }
const wpost = (body: unknown) => adminFetch('/academy/ai-workspaces', { method: 'POST', body: JSON.stringify(body) });
export const workspacesApi = {
  get: () => adminFetch('/academy/ai-workspaces') as Promise<Workspaces>,
  probe: (id: string) => wpost({ action: 'probe', id }) as Promise<{ id: string; probe: WorkerProbe }>,
  wake: (id: string) => wpost({ action: 'wake', id }) as Promise<{ id: string; started: boolean; message: string }>,
  /** The tokens go to the server over HTTPS and are never returned. An empty field keeps what is stored. */
  save: (f: { name: string; address?: string; jobsToken?: string; modalTokenId?: string; modalTokenSecret?: string }) => wpost({ action: 'save', ...f }) as Promise<{ ok: true; replaced: boolean; probe: WorkerProbe | null; note: string; deploy: { started: boolean; message: string } | null }>,
  refreshSpend: () => wpost({ action: 'billing-refresh' }) as Promise<{ started: boolean; running: boolean; message: string }>,
  saveGithub: (token: string) => wpost({ action: 'save-github', token }) as Promise<{ ok: true; message: string }>,
  deploy: () => wpost({ action: 'deploy' }) as Promise<{ started: boolean; message: string }>,
  deployStatus: () => wpost({ action: 'deploy-status' }) as Promise<{ run: DeployRun | null }>,
  remove: (name: string) => wpost({ action: 'delete', name }) as Promise<{ ok: true; note: string }>,
};

// ---- the queue manager (the "Queue and jobs" tab)
import type { JobView, Proposal, ActionResult, ActionName } from '../../../../functions/api/admin/academy/_jobQueue';
export type { JobView, Proposal, ActionResult, ActionName };
export interface JobFilterState { status: string[]; type: string; courseId: string; courseTitle: string; q: string; from: string; to: string; mine: boolean; older: boolean; sort: 'newest' | 'next' }
export interface JobPage {
  jobs: JobView[]; total: number; more: boolean; limit: number; offset: number; pageMax: number;
  counts: { byStatus: Record<string, number>; byType: Record<string, number>; windowDays: number | null; olderActive: number };
  paused: { all: boolean; allReason: string; courses: string[] }; proposals: Proposal[]; now: string; me: { email: string; bulk: boolean; person: boolean };
}
export const jobQuery = (f: JobFilterState, offset: number, limit = 50) => {
  const p = new URLSearchParams();
  if (f.status.length) p.set('status', f.status.join(','));
  if (f.type) p.set('type', f.type);
  if (f.courseId) p.set('courseId', f.courseId);
  if (f.q.trim()) p.set('q', f.q.trim());
  if (f.from) p.set('from', f.from);
  if (f.to) p.set('to', f.to);
  if (f.mine) p.set('mine', '1');
  if (f.older) p.set('older', '1');
  if (f.sort !== 'newest') p.set('sort', f.sort);
  p.set('limit', String(limit)); p.set('offset', String(offset));
  return p.toString();
};
export const jobQueueApi = {
  get: (f: JobFilterState, offset = 0) => adminFetch(`/academy/job-queue?${jobQuery(f, offset)}`) as Promise<JobPage>,
  /** An action that may come back as a refusal (409) with the reasons: those are returned as the result, not thrown. */
  act: async (body: Record<string, unknown>): Promise<ActionResult> => {
    try { return await adminFetch('/academy/job-queue', { method: 'POST', body: JSON.stringify(body) }) as ActionResult; }
    catch (e) { const raw = e instanceof Error ? e.message : String(e); try { const j = JSON.parse(raw); if (j && typeof j === 'object' && 'action' in j) return j as ActionResult; } catch { /* a plain error */ } throw e; }
  },
  dismiss: (id: string) => adminFetch('/academy/job-queue', { method: 'POST', body: JSON.stringify({ action: 'dismiss-proposal', id }) }) as Promise<{ ok: true }>,
  /** The existing pause switches (failures.ts): the whole engine or one course. */
  pause: (courseId: string | null, on: boolean, reason = '') => adminFetch('/academy/failures', { method: 'POST', body: JSON.stringify({ action: on ? 'pause' : 'resume', scope: courseId ? 'course' : 'all', courseId: courseId || undefined, reason }) }) as Promise<{ ok: true }>,
};

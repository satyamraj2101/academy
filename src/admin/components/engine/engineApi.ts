import { adminFetch } from '../../hooks/useD1Query';
import type { Capacity, RenderCapacity, SetupStep, Snapshot, Provider } from '../../../../functions/api/admin/academy/_aiEngine';

export { PROVIDER_INFO, PROVIDERS, LESSON, RENDER, planBatch, setupSteps, accountCapacity, quotaKey } from '../../../../functions/api/admin/academy/_aiEngine';
export type { Provider, SetupStep, Snapshot } from '../../../../functions/api/admin/academy/_aiEngine';

export interface EngineAccount { id: string; provider: Provider; slot: number; label: string; enabled: boolean; cap: number | null; notes: string; updatedBy?: string; updatedAt?: string }
export interface UsageRow { key: string; provider?: string; slot?: number; model?: string; day: string; calls: number; tokens: number }
export interface TodayRow { key: string; calls: number; tokens: number; cooldownUntil: string | null; reason: string | null }
export interface EngineJob { id: string; type: string; status: string; progress: { step?: string; done?: number; total?: number } | null; error: string | null; attempts: number; created_by?: string; created_at: string; started_at?: string | null; finished_at?: string | null }
export interface Engine {
  accounts: EngineAccount[];
  snapshot: (Snapshot & { updatedAt?: string; reportedBy?: string }) | null;
  pages: { geminiKeys: number; workersAi: boolean; workers: number };
  usage: UsageRow[]; today: TodayRow[]; jobs: EngineJob[]; queue: { waiting: number; running: number };
  capacity: { scripts: Capacity; render: RenderCapacity; batchOf16: { scriptDays: number | null; renderHours: number | null; renderUsd: number }; leftToday: number; waitingScripts: number; daysToClear: number | null };
  spend: { month: string; scriptsWritten: number; videosRendered: number; estimatedUsd: number; perVideoUsd: number; note: string };
}

const post = (body: unknown) => adminFetch('/academy/ai-engine', { method: 'POST', body: JSON.stringify(body) });
export function errorText(e: unknown): string { const raw = e instanceof Error ? e.message : String(e); try { const j = JSON.parse(raw); return String(j.error || raw); } catch { return raw.slice(0, 300); } }

export const engineApi = {
  get: () => adminFetch('/academy/ai-engine') as Promise<Engine>,
  saveAccount: (a: Partial<EngineAccount> & { provider: Provider; slot: number; label: string }) => post({ action: 'save-account', ...a }) as Promise<{ id: string; steps: SetupStep[] }>,
  deleteAccount: (id: string) => post({ action: 'delete-account', id }) as Promise<{ ok: true; note: string }>,
  check: () => post({ action: 'check' }) as Promise<{ jobId: string; started?: boolean; already?: boolean; workers?: number }>,
};

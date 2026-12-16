import { adminFetch } from '../../hooks/useD1Query';
import type { Finding } from '../../../../functions/api/admin/academy/_publishCheck';
import type { PackageDiff } from '../../../../functions/api/admin/academy/_publishPackage';

// The calls the school (prod) admin makes. Kept apart from publishApi.ts so the school build carries no studio address.
export type { Finding, PackageDiff };
export interface IncomingRow { id: string; course_id: string; title: string; version: number; status: string; created_by: string; created_at: string; decided_by?: string; decided_at?: string; decision_reason?: string; go_live_at?: string; live_at?: string }
export interface IncomingDetail {
  id: string; courseId: string; title: string; version: number; status: string; createdBy: string; createdAt: string; decidedBy?: string; decisionReason?: string;
  findings: Finding[]; blocking: number; warnings: number; missingMedia: string[]; liveVersion: number | null; diff: PackageDiff;
  counts: { modules: number; lessons: number; blocks: number; quizzes: number; questions: number; media: number };
}
const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
/** Server errors arrive as the response text, usually JSON with an `error`. */
export function errorText(e: unknown): { message: string; detail: any } {
  const raw = e instanceof Error ? e.message : String(e);
  try { const j = JSON.parse(raw); return { message: String(j.error || raw), detail: j }; } catch { return { message: raw.slice(0, 300), detail: {} }; }
}
export const incomingApi = {
  incoming: () => adminFetch('/academy/publish-review') as Promise<{ incoming: IncomingRow[]; recent: IncomingRow[] }>,
  detail: (id: string) => adminFetch(`/academy/publish-review?id=${encodeURIComponent(id)}`) as Promise<IncomingDetail>,
  approve: (id: string, acknowledged: Record<string, string>, goLiveAt?: string) => adminFetch('/academy/publish-review', json('POST', { action: 'approve', id, acknowledged, goLiveAt })) as Promise<{ ok: true; live: boolean; version: number }>,
  reject: (id: string, notes: string) => adminFetch('/academy/publish-review', json('POST', { action: 'reject', id, notes })) as Promise<{ ok: true }>,
  rollback: (courseId: string) => adminFetch('/academy/publish-review', json('POST', { action: 'rollback', courseId })) as Promise<{ ok: true; version: number }>,
};

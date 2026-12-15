import { adminFetch } from '../../hooks/useD1Query';
import { errorText } from './incomingApi';
import type { Finding } from '../../../../functions/api/admin/academy/_publishCheck';
import type { PackageDiff } from '../../../../functions/api/admin/academy/_publishPackage';

export type { Finding, PackageDiff };
export { errorText };

export interface PublishState {
  connected: boolean; nextVersion: number; canPublish: boolean; changedSinceLast: boolean; findings: Finding[]; blocking: number; warnings: number;
  counts: { modules: number; lessons: number; blocks: number; quizzes: number; questions: number; media: number }; liveVersion: number | null;
  versions: { id: string; version: number; status: string; created_by: string; created_at: string; sent_at: string | null; decision_reason: string | null }[];
}
export interface AssetPiece { id: string; kind: string; ref: string; status: 'draft' | 'approved'; stale: boolean; content: any; problems: string[]; approved_by?: string | null }
export interface AssetState { pieces: AssetPiece[]; missing: string[]; required: string[]; lessons: number; lessonThumbs: number }

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

export const publishApi = {
  state: (courseId: string) => adminFetch(`/academy/publish?courseId=${encodeURIComponent(courseId)}`) as Promise<PublishState>,
  publish: (courseId: string) => adminFetch('/academy/publish', json('POST', { action: 'publish', courseId })) as Promise<{ version: number; status: string; message?: string; uploaded?: number }>,
  refresh: (courseId: string) => adminFetch('/academy/publish', json('POST', { action: 'refresh', courseId })) as Promise<{ connected: boolean; refreshed: number; live?: number | null }>,
  assets: (courseId: string) => adminFetch(`/academy/course-assets?courseId=${encodeURIComponent(courseId)}`) as Promise<AssetState>,
  generate: (courseId: string, kinds?: string[]) => adminFetch('/academy/course-assets', json('POST', { action: 'generate', courseId, kinds })) as Promise<{ drafted: number }>,
  editPiece: (courseId: string, kind: string, content: unknown) => adminFetch('/academy/course-assets', json('POST', { action: 'edit', courseId, kind, content })) as Promise<{ ok: true; problems: string[] }>,
  approvePieces: (courseId: string, kind?: string, ref?: string) => adminFetch('/academy/course-assets', json('POST', { action: 'approve', courseId, kind, ref })) as Promise<{ approved: number; missing: string[] }>,
};

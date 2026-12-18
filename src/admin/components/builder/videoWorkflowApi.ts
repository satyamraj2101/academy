// What the video workflow screens share: the shapes the server returns, plain-language labels, and one place that turns an error into a sentence.
import { modalAccountBody } from '../../modalAccount';
import { adminFetch } from '../../hooks/useD1Query';
import type { DraftStatus } from '../../../../functions/api/admin/academy/_videoWorkflow';

export { BRIEF_BUDGET, MAX_ANSWER, MAX_COMMENT, MAX_NOTE } from '../../../../functions/api/admin/academy/_videoWorkflow';

export interface BriefRowDto { lesson_id: string; qkey: string; question: string; answer: string | null; skipped: number; required: number; source: 'standard' | 'ai' | 'creator'; updated_by?: string | null; updated_at?: string | null }
export interface BriefProgress { total: number; answered: number; unanswered: number; required: number; requiredAnswered: number; missingRequired: { qkey: string; question: string }[]; courseAnswered: number; courseTotal: number }
export interface BriefLesson { id: string; title: string; module: string; chars: number; hasVideo: boolean }
export interface BriefData { course: { id: string; title: string }; rows: BriefRowDto[]; progress: BriefProgress; budget: number; meter: Record<string, { chars: number; cut: boolean }>; lessons: BriefLesson[] }

/** A flag of level block is something the writer could not put right: the script cannot be approved until the scene is rewritten or the flag is dismissed. */
export interface Flag { level: 'warn' | 'info' | 'block'; text: string }
export interface DraftReview {
  minutes?: number; words?: number; overall?: number | null; flags?: Flag[]; warnings?: string[]; skipped?: string | null; incomplete?: unknown; revised?: boolean;
  dismissed?: string[];
  /** The free reviewers were used up when the script was written: its review is queued, and the script cannot be approved until it is done. */
  pending?: boolean; retryAt?: string | null;
  stats?: { seconds: number; calls: number; failedCalls: number; aiSeconds: number; listUsd: number; byModel: Record<string, { calls: number }>; stages: { name: string; seconds: number }[] } | null;
  sameFamily?: string | null; paidReview?: string | null;
  scenes?: { n: number; min?: number; fix?: string; issues?: string[]; scores?: Record<string, number> }[];
  lesson?: { summary?: string; coverage?: { objective: number; taught: boolean; checked: boolean; note?: string }[]; repeats?: string[] } | null;
}
export interface DraftRow { id: string; course_id: string; lesson_id: string; version: number; status: DraftStatus; error?: string | null; note?: string | null; created_by?: string; created_at: string; updated_at: string; approved_by?: string | null; video_id?: string | null; review?: DraftReview | null }
export interface Scene { id?: string; narration?: string; card?: { type: string; data?: Record<string, unknown> }; quiz?: { question: string; options?: string[]; answer?: number; explanation?: string }; pause?: number }
/** The lesson's live video, for screenshots and timestamps. `isThisVersion` is false when it was made from another version of the script. */
export interface DraftVideo { src: string; chapters: { id: string; start: number; end: number }[]; isThisVersion: boolean }
export interface DraftFull extends DraftRow { script: { title?: string; scenes: Scene[] } | null; plan?: { objectives?: string[] } | null; parts?: unknown[] | null; video?: DraftVideo | null }

export interface LearnerFeedback { id: string; lesson_id: string; lesson_title: string; video_id?: string | null; chapter_id?: string | null; video_time?: number | null; category: string; rating?: number | null; message: string; status: 'new' | 'in_revision' | 'done' | 'dismissed'; draft_id?: string | null; created_at: string; user_name: string }

/** The server answers errors with JSON like {"error":"..."}; show just the sentence. */
export function errorText(e: unknown, fallback = 'Something went wrong. Try again in a moment.'): string {
  const raw = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  try { const j = JSON.parse(raw); if (j?.error) return String(j.error); } catch { /* not JSON */ }
  return raw.trim() ? raw.slice(0, 300) : fallback;
}

// Only the actions that start a job on a Modal account carry the chosen account (see modalAccount.ts); saving an edit never depends on it.
const STARTS_JOB = new Set(['write', 'write-all', 'approve', 'translate']);

/** Like adminFetch, but keeps what the server said (for example the list of questions still unanswered). */
export async function post<T = unknown>(path: string, body: unknown, method = 'POST'): Promise<T> {
  const b = body as { action?: string } | null;
  const send = b && method === 'POST' && /\/(video-drafts|video-locales)$/.test(path) && STARTS_JOB.has(String(b.action)) ? { ...b, ...modalAccountBody() } : body;
  try { return await adminFetch(path, { method, body: JSON.stringify(send) }) as T; }
  catch (e) {
    const raw = e instanceof Error ? e.message : '';
    let detail: any = null; try { detail = JSON.parse(raw); } catch { /* plain text */ }
    throw Object.assign(new Error(errorText(e)), { detail });
  }
}

export const STATUS_LABEL: Record<DraftStatus | 'none', { label: string; tone: 'idle' | 'busy' | 'ready' | 'good' | 'bad' }> = {
  none: { label: 'No script yet', tone: 'idle' },
  writing: { label: 'Writing the script', tone: 'busy' },
  review: { label: 'Ready for your review', tone: 'ready' },
  approved: { label: 'Approved', tone: 'busy' },
  rendering: { label: 'Making the video', tone: 'busy' },
  published: { label: 'Video is live', tone: 'good' },
  failed: { label: 'Did not finish', tone: 'bad' },
  rejected: { label: 'Rejected', tone: 'idle' },
  superseded: { label: 'Replaced', tone: 'idle' },
};

export const TONE_CLASS = { idle: 'bg-slate-100 text-slate-700', busy: 'bg-sky-100 text-sky-900', ready: 'bg-amber-100 text-amber-900', good: 'bg-emerald-100 text-emerald-900', bad: 'bg-rose-100 text-rose-900' } as const;

export const stamp = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const mmss = (s: number | null | undefined) => (Number.isFinite(s as number) ? `${Math.floor((s as number) / 60)}:${String(Math.floor((s as number) % 60)).padStart(2, '0')}` : '');

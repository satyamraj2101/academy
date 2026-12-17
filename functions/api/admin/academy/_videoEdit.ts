// Rules for "rebuild this lesson video with AI" jobs. Pure functions (no network, no database) so they are unit-tested;
// ai-jobs.ts applies them when a job is queued.

import { MAX_WORKSPACES } from './_aiWorkspaces';
import { SCRIPT_JOB, RENDER_JOB, REVIEW_JOB } from './_videoWorkflow';
import { TRANSLATE_JOB, VOICE_JOB } from './_locales';

export const VIDEO_EDIT_JOB = 'lesson_video_edit';
export const COURSE_JOB_TYPES = ['course_from_prompt', 'course_from_document', 'course_from_transcript'] as const;
export const MAX_VIDEO_REQUEST = 1500;

/** Writes the study aids (quiz explanations, lesson recap and recall questions, checkpoint hints) for one lesson or a whole course, as DRAFTS for an author to review. Text only: nothing is rendered. */
export const STUDY_AIDS_JOB = 'lesson_study_aids';
export interface StudyAidsPayload { courseId: string; lessonId?: string; /** write again the items that were rejected or are still drafts (approved items are never replaced) */ redo?: boolean }
export function validateStudyAids(payload: any): { ok: true; payload: StudyAidsPayload } | { ok: false; error: string } {
  const courseId = typeof payload?.courseId === 'string' && /^[\w-]{1,80}$/.test(payload.courseId) ? payload.courseId : '';
  const lessonId = typeof payload?.lessonId === 'string' && /^[\w-]{1,80}$/.test(payload.lessonId) ? payload.lessonId : '';
  if (!courseId) return { ok: false, error: 'courseId is required' };
  if (payload?.lessonId !== undefined && !lessonId) return { ok: false, error: 'lessonId is not valid' };
  return { ok: true, payload: { courseId, ...(lessonId ? { lessonId } : {}), ...(payload?.redo === true ? { redo: true } : {}) } };
}

export const MAX_SCRIPT_BYTES = 200_000;
export const MAX_SCENES = 10;

export interface VideoEditPayload { courseId: string; lessonId: string; /** The video being changed; empty when the job creates the lesson's first video. */ videoId: string; create?: boolean; instruction: string; script?: { title?: string; scenes: Record<string, unknown>[] } }

const id = (v: unknown) => (typeof v === 'string' && /^[\w-]{1,80}$/.test(v) ? v : '');

/**
 * Cleans the payload an admin sends. The request may be empty: that means "rebuild the video from the lesson's current text".
 * Only the four known fields are kept, so nothing else can ride along into the job queue.
 */
export function validateVideoEdit(payload: any): { ok: true; payload: VideoEditPayload } | { ok: false; error: string } {
  const create = payload?.create === true;
  const courseId = id(payload?.courseId), lessonId = id(payload?.lessonId), videoId = create ? '' : id(payload?.videoId);
  if (!courseId || !lessonId || (!create && !videoId)) return { ok: false, error: create ? 'courseId and lessonId are required' : 'courseId, lessonId and videoId are required' };
  if (create && payload?.script !== undefined) return { ok: false, error: 'A new video is written by the AI from the lesson, not from a script.' };
  const instruction = typeof payload?.instruction === 'string' ? payload.instruction.trim() : '';
  if (instruction.length > MAX_VIDEO_REQUEST) return { ok: false, error: `Keep the request under ${MAX_VIDEO_REQUEST} characters.` };
  // An edited script (the scenes the admin changed by hand). The runner validates every scene; here it only has to be a sane size and shape.
  let script: VideoEditPayload['script'];
  if (payload?.script !== undefined) {
    const sc = payload.script;
    const scenes = sc?.scenes;
    if (!sc || typeof sc !== 'object' || !Array.isArray(scenes) || scenes.length < 1 || scenes.length > MAX_SCENES || scenes.some((x: unknown) => !x || typeof x !== 'object' || Array.isArray(x))) return { ok: false, error: `The edited script must have 1 to ${MAX_SCENES} scenes.` };
    if (JSON.stringify(sc).length > MAX_SCRIPT_BYTES) return { ok: false, error: 'The edited script is too large.' };
    script = { ...(typeof sc.title === 'string' ? { title: sc.title.slice(0, 120) } : {}), scenes };
  }
  return { ok: true, payload: { courseId, lessonId, videoId, ...(create ? { create: true } : {}), instruction, ...(script ? { script } : {}) } };
}

/** Which job types a caller may ask to claim. Anything unknown is dropped; an empty result means "any" (the old behaviour). */
export function claimTypes(raw: unknown): string[] {
  const known = new Set<string>([...COURSE_JOB_TYPES, VIDEO_EDIT_JOB, SCRIPT_JOB, RENDER_JOB, REVIEW_JOB, TRANSLATE_JOB, VOICE_JOB, 'discovery_draft', 'ai_engine_check', STUDY_AIDS_JOB]);
  return (Array.isArray(raw) ? raw : []).filter((t): t is string => typeof t === 'string' && known.has(t));
}

/** The URL and token that wake the cloud video worker, when both are configured. */
export function kickConfig(env: { MODAL_JOBS_URL?: string; MODAL_JOBS_TOKEN?: string }): { url: string; token: string } | null {
  const url = (env.MODAL_JOBS_URL || '').trim(), token = (env.MODAL_JOBS_TOKEN || '').trim();
  if (!token || !/^https:\/\/[^\s]+$/.test(url)) return null;
  return { url, token };
}

/**
 * Every worker that should be woken: the first Modal workspace (MODAL_JOBS_URL / MODAL_JOBS_TOKEN) and any more (the same names with _2 to _9).
 * They all take jobs from the same queue, and a job is claimed by one statement, so several workspaces never take the same job.
 */
export function kickConfigs(env: Record<string, unknown>): { url: string; token: string; slot: number }[] {
  const out: { url: string; token: string; slot: number }[] = [];
  for (let n = 1; n <= MAX_WORKSPACES; n++) {
    const sfx = n === 1 ? '' : `_${n}`;
    const c = kickConfig({ MODAL_JOBS_URL: String(env[`MODAL_JOBS_URL${sfx}`] || ''), MODAL_JOBS_TOKEN: String(env[`MODAL_JOBS_TOKEN${sfx}`] || '') });
    if (c) out.push({ ...c, slot: n });
  }
  return out;
}

// ---------------------------------------------------------------- which Modal account runs a job
// Every Modal account (workspace) that can do the work has its own wake address (MODAL_JOBS_URL, _2 ... _5). Its name is the first part of that
// address ("satyamraj620--academy-video-web.us-east.modal.run" is the account "satyamraj620"). A job can be pinned to one account by putting that
// name in its payload (`account`); a job without one goes to whichever account takes it first. The claim endpoint and the wake-up below both honour it.
export interface ModalAccount { id: string; slot: number; label: string }

export function accountIdOf(url: string): string {
  try { const h = new URL(url).hostname.toLowerCase(); const i = h.indexOf('--'); return (i > 0 ? h.slice(0, i) : h.split('.')[0]).replace(/[^a-z0-9-]/g, ''); } catch { return ''; }
}

/** The accounts this site can wake, one entry each, in slot order. Never includes a token. */
export function modalAccounts(env: Record<string, unknown>): ModalAccount[] {
  const out: ModalAccount[] = [];
  for (const k of kickConfigs(env)) {
    const id = accountIdOf(k.url);
    if (id && id !== COLAB_ACCOUNT && !out.some(a => a.id === id)) out.push({ id, slot: k.slot, label: id });
  }
  return out;
}

// ---------------------------------------------------------------- Google Colab (spec C6 to C8)
// "colab" is a reserved account name: a job pinned to it is never taken by Modal and never wakes Modal. It waits in the same queue until the
// admin opens the Colab notebook (colab/academy_batch.ipynb), which claims only these jobs, runs them while the notebook is open, and stops.
// One Colab account only, started by hand: the notebook never listens for requests and is never a standing worker.
export const COLAB_ACCOUNT = 'colab';
/** The jobs the Colab notebook can do: write a script, review it, render an approved one. Anything else asked for Colab goes to Modal. */
export const COLAB_JOB_TYPES: readonly string[] = [SCRIPT_JOB, REVIEW_JOB, RENDER_JOB];
/** The permission a service key gets when it is made for the Colab notebook: it can only ever claim Colab jobs. */
export const COLAB_ONLY = 'colab_only';

/**
 * What a request may say about the account: nothing (or "any") means any account; otherwise it must be one that is configured, or "colab".
 * "colab" is kept only when every job the request starts is one Colab can do (`jobTypes`); otherwise it means any Modal account, because the
 * "Run on" choice is shared by every screen and an outline or a translation must not wait for a notebook that cannot do it.
 */
export function cleanAccount(env: Record<string, unknown>, raw: unknown, jobTypes: readonly string[] = []): { account: string } | { error: string } {
  if (raw === undefined || raw === null) return { account: '' };
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : null;
  if (v === null) return { error: 'account must be text' };
  if (v === '' || v === 'any' || v === 'auto') return { account: '' };
  if (v === COLAB_ACCOUNT) return { account: jobTypes.length && jobTypes.every(t => COLAB_JOB_TYPES.includes(t)) ? COLAB_ACCOUNT : '' };
  const have = modalAccounts(env);
  if (have.some(a => a.id === v)) return { account: v };
  return { error: have.length ? `Unknown Modal account "${v.slice(0, 40)}". Choose one of: ${have.map(a => a.id).join(', ')}, or leave it out for any.` : 'No Modal account is set up on this site yet.' };
}

/** The payload of a job with the account it is pinned to (nothing added when it may run anywhere). */
export const withAccount = <T extends object>(payload: T, account: string): T & { account?: string } => (account ? { ...payload, account } : payload);

/** A worker says which account it runs in when it claims. Anything that is not a plain name counts as "no account". */
export const claimAccount = (raw: unknown): string => (typeof raw === 'string' && /^[a-z0-9-]{1,40}$/i.test(raw.trim()) ? raw.trim().toLowerCase() : '');

/** Wakes the configured workers without waiting for them (only the one account when the job is pinned to it). Returns how many were asked. */
export function kickAll(env: Record<string, unknown>, waitUntil: (p: Promise<unknown>) => void, account = ''): number {
  if (account === COLAB_ACCOUNT) return 0;   // a Colab job waits for the notebook: no Modal worker is woken for it
  const all = kickConfigs(env).filter(k => !account || accountIdOf(k.url) === account);
  for (const k of all) waitUntil(fetch(k.url, { method: 'POST', headers: { Authorization: `Bearer ${k.token}` }, signal: AbortSignal.timeout(15_000) }).then(() => {}, () => {}));
  return all.length;
}

/** The account a worker claims for. A Colab-only service key always claims Colab jobs, whatever it sends, so it can never take Modal's work. */
export const claimAccountFor = (permissions: readonly string[], raw: unknown): string => (permissions.includes(COLAB_ONLY) ? COLAB_ACCOUNT : claimAccount(raw));
/** The job types a worker claims. A Colab-only key gets only the jobs Colab can do. */
export const claimTypesFor = (permissions: readonly string[], raw: unknown): string[] => {
  const asked = claimTypes(raw);
  if (!permissions.includes(COLAB_ONLY)) return asked;
  const ok = asked.filter(t => COLAB_JOB_TYPES.includes(t));
  return ok.length ? ok : [...COLAB_JOB_TYPES];
};

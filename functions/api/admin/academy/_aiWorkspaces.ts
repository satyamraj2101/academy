// Modal workspaces as the Academy sees them: one row each, with whether its worker answers, which build it runs, what it is rendering,
// and how much of its free credit is used. Pure functions, no network or database here beyond the injected fetch, so the rules are unit-tested.
// No function here reads or returns a token. The wake address is public (it only answers with a token).
import { GPUS_PER_VIDEO, MODAL_GPU_LIMIT, RENDER } from './_aiEngine';

export const FREE_CREDIT_DEFAULT = 150;   // USD of free Modal credit a workspace gets each month; MODAL_FREE_CREDIT_USD overrides it
export const MAX_WORKSPACES = 5;          // MODAL_JOBS_URL, then _2 to _5

/** The worker's own address: the wake address without its /kick. */
export const baseOf = (url: string) => url.trim().replace(/\/+$/, '').replace(/\/kick$/, '');

export type WorkerState = 'up' | 'waking' | 'unreachable' | 'unknown';
export interface Probe { state: WorkerState; sha: string; account: string; deployedAt: string; ms: number; message: string }

/** Turns what came back from <address>/version into plain words. */
export function classifyProbe(r: { status?: number; body?: any; ms: number; timedOut?: boolean; error?: string }): Probe {
  const base = { sha: '', account: '', deployedAt: '', ms: r.ms };
  if (r.timedOut) return { ...base, state: 'waking', message: 'No answer yet. The worker was asleep and is starting; test again in a minute.' };
  if (r.error) return { ...base, state: 'unreachable', message: `The address could not be reached (${r.error.slice(0, 80)}). Check that it is typed right and the app is deployed.` };
  const s = r.status || 0;
  if (s >= 200 && s < 300 && r.body && typeof r.body === 'object') {
    const sha = typeof r.body.sha === 'string' && /^[0-9a-f]{7,40}$/.test(r.body.sha) ? r.body.sha : '';
    const account = typeof r.body.account === 'string' ? r.body.account.slice(0, 40) : '';
    const deployedAt = typeof r.body.deployedAt === 'string' && !isNaN(Date.parse(r.body.deployedAt)) ? r.body.deployedAt : '';
    return { ...base, state: 'up', sha, account, deployedAt, message: sha ? 'The worker answered.' : 'The worker answered, but it was deployed before builds were recorded. Deploy it again.' };
  }
  if (s === 404 && r.body && typeof r.body === 'object' && r.body.detail === 'Not Found') return { ...base, state: 'up', message: 'The worker answered, but it is an older build that does not report its version. Deploy it again.' };
  if (s === 404) return { ...base, state: 'unreachable', message: 'The address does not lead to a worker. Is the app deployed in this workspace?' };
  if (s === 502 || s === 503 || s === 504) return { ...base, state: 'waking', message: 'The worker is starting. Test again in a minute.' };
  return { ...base, state: 'unreachable', message: `The worker answered with an error (HTTP ${s}).` };
}

/** Asks one worker for its version. Never throws. */
export async function probeWorker(address: string, fetchFn: typeof fetch = fetch, timeoutMs = 10_000): Promise<Probe> {
  const t0 = Date.now();
  try {
    const res = await fetchFn(`${baseOf(address)}/version`, { signal: AbortSignal.timeout(timeoutMs), headers: { Accept: 'application/json' } });
    let body: unknown = null;
    try { body = await res.json(); } catch { /* not JSON */ }
    return classifyProbe({ status: res.status, body, ms: Date.now() - t0 });
  } catch (x: any) {
    const timedOut = x?.name === 'TimeoutError' || x?.name === 'AbortError';
    return classifyProbe({ ms: Date.now() - t0, timedOut, error: timedOut ? undefined : String(x?.message || 'network error') });
  }
}

export interface JobRow { id: string; type: string; status: string; payload: string | null; error: string | null; started_at: string | null; finished_at: string | null; lesson_title: string | null }
export interface WorkspaceStats {
  running: { jobId: string; type: string; lesson: string; since: string | null }[];
  rendering: number; gpusInUse: number;
  videosThisMonth: number; creditUsedUsd: number;
  lastJob: { type: string; status: string; at: string | null; error: string; lesson: string } | null;
}

const parse = (s: string | null) => { try { return s ? JSON.parse(s) : {}; } catch { return {}; } };
/** The workspace a job ran in: the one that claimed it, else the one it was pinned to. A job that was neither is nobody's. */
export const workspaceOf = (j: JobRow): string => { const p = parse(j.payload); return String(p.ranOn || p.account || '').toLowerCase(); };

export function workspaceStats(id: string, jobs: JobRow[], now = Date.now()): WorkspaceStats {
  const mine = jobs.filter(j => workspaceOf(j) === id);
  const monthStart = new Date(now); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
  const running = mine.filter(j => j.status === 'running').map(j => ({ jobId: j.id, type: j.type, lesson: j.lesson_title || '', since: j.started_at }));
  const rendering = mine.filter(j => j.status === 'running' && j.type === 'lesson_video_render').length;
  const videos = mine.filter(j => j.type === 'lesson_video_render' && j.status === 'done' && j.finished_at && new Date(j.finished_at) >= monthStart).length + rendering;
  const done = mine.filter(j => (j.status === 'done' || j.status === 'failed') && j.finished_at).sort((a, b) => String(b.finished_at).localeCompare(String(a.finished_at)))[0];
  return {
    running, rendering, gpusInUse: Math.min(MODAL_GPU_LIMIT, rendering * GPUS_PER_VIDEO),
    videosThisMonth: videos, creditUsedUsd: Math.round(videos * RENDER.usd * 100) / 100,
    lastJob: done ? { type: done.type, status: done.status, at: done.finished_at, error: done.error || '', lesson: done.lesson_title || '' } : null,
  };
}

/** Videos this month that no workspace is known to have built (jobs from before the workspace was recorded). */
export function unassignedVideos(jobs: JobRow[], known: string[], now = Date.now()): number {
  const monthStart = new Date(now); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
  return jobs.filter(j => j.type === 'lesson_video_render' && j.status === 'done' && j.finished_at && new Date(j.finished_at) >= monthStart && !known.includes(workspaceOf(j))).length;
}

export const freeCredit = (env: Record<string, unknown>) => { const n = Number(env.MODAL_FREE_CREDIT_USD); return Number.isFinite(n) && n > 0 ? n : FREE_CREDIT_DEFAULT; };

/** Is this worker's build the one the site was built with? '' when it cannot be told (a side is unknown). */
export function versionState(workerSha: string, wantedSha: string): 'current' | 'behind' | 'unknown' {
  if (!workerSha || !wantedSha) return 'unknown';
  const a = workerSha.toLowerCase(), b = wantedSha.toLowerCase();
  return a === b || a.startsWith(b) || b.startsWith(a) ? 'current' : 'behind';
}

/** The names a new workspace is saved under on the Pages project: the first free number from 2 to 5. */
export function nextSettingNames(usedSlots: number[]): { slot: number; url: string; token: string } | null {
  for (let n = 1; n <= MAX_WORKSPACES; n++) if (!usedSlots.includes(n)) { const sfx = n === 1 ? '' : `_${n}`; return { slot: n, url: `MODAL_JOBS_URL${sfx}`, token: `MODAL_JOBS_TOKEN${sfx}` }; }
  return null;
}

/** Checks the name and address someone typed into the "add a workspace" form. The address must be the worker's https address. */
export function checkNewWorkspace(name: unknown, address: unknown): { ok: true; name: string; address: string } | { ok: false; error: string } {
  const n = typeof name === 'string' ? name.trim().toLowerCase() : '';
  if (!/^[a-z0-9][a-z0-9-]{0,38}$/.test(n)) return { ok: false, error: 'The workspace name is letters, digits and dashes, for example satyamraj620.' };
  const a = typeof address === 'string' ? baseOf(address) : '';
  let u: URL | null = null; try { u = new URL(a); } catch { /* not a URL */ }
  if (!u || u.protocol !== 'https:' || !u.hostname.endsWith('.modal.run')) return { ok: false, error: 'The address must start with https:// and end in .modal.run, for example https://satyamraj620--academy-video-web.modal.run' };
  const host = u.hostname.split('.')[0];
  if (!host.startsWith(`${n}--`)) return { ok: false, error: `The address should start with ${n}-- (the workspace name, then two dashes). Check the name and the address match.` };
  return { ok: true, name: n, address: `${u.origin}${u.pathname.replace(/\/+$/, '')}` };
}

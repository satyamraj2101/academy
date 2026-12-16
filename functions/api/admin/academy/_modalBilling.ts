// Real Modal spend per workspace. The numbers come from `modal billing report` run by the billing workflow with the workspace's own token; this file checks what is
// posted, groups the apps, and works out credit left. No token is handled here. Cost is before credits, so credit left is the free credit minus spend this month.
export const FREE_CREDIT_PER_WORKSPACE = 30;   // USD of free Modal credit each workspace gets a month (MODAL_FREE_CREDIT_USD overrides it)
export const STALE_MINUTES = 90;                // a read older than this is shown as old, and a fresh one is asked for

export type AppGroup = 'video' | 'voice' | 'script' | 'other';
export const APP_GROUP_NAME: Record<AppGroup, string> = { video: 'Video', voice: 'Voice', script: 'Script model', other: 'Other' };

/** Which part of the pipeline an app belongs to, from its name. */
export function appGroup(app: string): AppGroup {
  const a = app.toLowerCase();
  if (a === 'academy-video' || a.startsWith('academy-video-')) return 'video';
  if (a.startsWith('academy-studio-tts')) return 'voice';
  if (a === 'academy-llm' || a.startsWith('academy-llm-')) return 'script';
  return 'other';
}

export interface Billing { status: 'ok' | 'refused' | 'error'; message: string; periodStart: string; apps: Record<string, number>; lastInterval: string | null; fetchedAt: string }
export type ByApp = Record<AppGroup, number>;

const usd = (n: number) => Math.round(n * 100) / 100;

/** Checks a posted report. Anything odd is dropped or refused; amounts are numbers of at most a million dollars. */
export function cleanReport(raw: any, now = new Date().toISOString()): Billing | { error: string } {
  const status = raw?.status === 'ok' || raw?.status === 'refused' || raw?.status === 'error' ? raw.status : null;
  if (!status) return { error: 'status must be ok, refused or error' };
  const apps: Record<string, number> = {};
  if (raw.apps && typeof raw.apps === 'object') for (const [k, v] of Object.entries(raw.apps).slice(0, 60)) { const n = Number(v); if (Number.isFinite(n) && n >= 0 && n < 1e6) apps[String(k).slice(0, 60)] = n; }
  const day = (s: unknown) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s) && !isNaN(Date.parse(s)) ? s.slice(0, 19) : null);
  return { status, message: typeof raw.message === 'string' ? raw.message.slice(0, 300) : '', periodStart: day(raw.periodStart)?.slice(0, 10) || '', apps, lastInterval: day(raw.lastInterval), fetchedAt: now };
}

export function groupSpend(apps: Record<string, number>): ByApp & { total: number } {
  const out: ByApp = { video: 0, voice: 0, script: 0, other: 0 };
  for (const [name, cost] of Object.entries(apps)) out[appGroup(name)] += cost;
  const total = out.video + out.voice + out.script + out.other;
  return { video: usd(out.video), voice: usd(out.voice), script: usd(out.script), other: usd(out.other), total: usd(total) };
}

export interface Spend {
  source: 'modal' | 'estimate';
  usd: number; creditLeftUsd: number; freeCreditUsd: number;
  byApp: ByApp | null;
  asOf: string | null;                 // when Modal was last read (modal) — null for an estimate
  lastInterval: string | null;         // the newest interval Modal had
  stale: boolean;
  note: string;                        // why an estimate is an estimate, in plain words
}

/** Spend for one workspace: Modal's own figure when it was read this month, otherwise the estimate (videos times the measured cost of one). */
export function spendFor(b: Billing | null, estimate: { videos: number; perVideoUsd: number }, free: number, now = Date.now()): Spend {
  const month = new Date(now).toISOString().slice(0, 7);
  if (b && b.status === 'ok' && b.periodStart.startsWith(month)) {
    const g = groupSpend(b.apps);
    return { source: 'modal', usd: g.total, creditLeftUsd: Math.max(0, usd(free - g.total)), freeCreditUsd: free, byApp: { video: g.video, voice: g.voice, script: g.script, other: g.other }, asOf: b.fetchedAt, lastInterval: b.lastInterval, stale: now - new Date(b.fetchedAt).getTime() > STALE_MINUTES * 60_000, note: '' };
  }
  const est = usd(estimate.videos * estimate.perVideoUsd);
  const note = !b ? 'No Modal token is stored for this workspace, or its spend has not been read yet.'
    : b.status === 'ok' ? 'The last read was for an earlier month.'
    : b.message || 'Modal\'s billing report could not be read.';
  return { source: 'estimate', usd: est, creditLeftUsd: Math.max(0, usd(free - est)), freeCreditUsd: free, byApp: null, asOf: null, lastInterval: null, stale: false, note };
}

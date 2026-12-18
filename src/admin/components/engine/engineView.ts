// What the AI Engine page shows, worked out from what the server sends. Pure functions, so the rules (what counts as working, what needs attention) are tested.
import { PROVIDER_INFO, PROVIDERS, type Engine, type EngineAccount, type Provider, type WorkerProbe, type Workspace } from './engineApi';

export const ago = (iso?: string | null, now = Date.now()) => {
  if (!iso) return 'never';
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`;
};
export const clock = (iso?: string | null) => { if (!iso) return ''; const d = new Date(iso); return isNaN(+d) ? '' : d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); };

/** The prefix of the daily-use keys that belong to one account: "gemini:" for slot 1, "gemini#2:" for slot 2. */
export const keyPrefix = (provider: string, slot: number) => (slot === 1 ? `${provider}:` : `${provider}#${slot}:`);

export type Status = 'working' | 'not_working' | 'not_tested' | 'no_key' | 'off';
export const STATUS_TEXT: Record<Status, string> = { working: 'Working', not_working: 'Not working', not_tested: 'Not tested', no_key: 'No key', off: 'Switched off' };

export interface AccountRow {
  account: EngineAccount | null;                  // null: the worker holds a key that nobody has listed
  id: string; provider: Provider; providerName: string; slot: number; label: string; variable: string;
  enabled: boolean; cap: number | null;
  status: Status; ok: boolean | null; ms: number | null;
  present: boolean | undefined; source?: 'vault' | 'secret';
  callsToday: number; callsLimit: number;          // callsLimit 0 = no limit known
  tokensToday: number; tokensLimit: number;
  concurrency: number | null;
  cooldownUntil: string | null; cooldownReason: string;
  lastError: string;
}

/** One row per connected account, plus one per key the worker holds that is not listed. Every fact the table shows is worked out here. */
export function accountRows(e: Engine, now = Date.now()): AccountRow[] {
  const snap = e.snapshot;
  const present = new Map((snap?.accounts || []).map(a => [`${a.provider}#${a.slot}`, a]));
  const rows: AccountRow[] = e.accounts.map(a => {
    const entries = (snap?.entries || []).filter(x => x.provider === a.provider && x.slot === a.slot);
    const ok = entries.length ? (entries.some(x => x.ok === false) ? false : entries.some(x => x.ok === true) ? true : null) : null;
    const p = present.get(`${a.provider}#${a.slot}`);
    const mine = e.today.filter(t => t.key.startsWith(keyPrefix(a.provider, a.slot)));
    const info = PROVIDER_INFO[a.provider];
    const rpd = Math.max(0, ...entries.map(x => x.limits.rpd || 0)) || info.callsPerDay;
    const tpd = Math.max(0, ...entries.map(x => x.limits.tpd || 0)) || info.tokensPerDay;
    const conc = Math.max(0, ...entries.map(x => x.limits.concurrency || 0)) || null;
    const cooling = mine.filter(t => t.cooldownUntil && new Date(t.cooldownUntil).getTime() > now).sort((x, y) => String(y.cooldownUntil).localeCompare(String(x.cooldownUntil)))[0];
    const err = entries.find(x => x.error)?.error || (a.key?.test.ok === false ? a.key.test.message : '') || '';
    const hasKey = !!a.key || p?.present === true;
    const status: Status = !a.enabled ? 'off' : ok === true ? 'working' : ok === false ? 'not_working' : !hasKey && p !== undefined ? 'no_key' : 'not_tested';
    return {
      account: a, id: a.id, provider: a.provider, providerName: info.name, slot: a.slot, label: a.label, variable: info.vars(a.slot)[0], enabled: a.enabled, cap: a.cap,
      status, ok, ms: entries.find(x => x.ms)?.ms ?? null, present: p?.present, source: p?.source,
      callsToday: mine.reduce((n, t) => n + t.calls, 0), callsLimit: a.cap ? Math.min(a.cap, rpd || a.cap) : rpd,
      tokensToday: mine.reduce((n, t) => n + t.tokens, 0), tokensLimit: tpd, concurrency: conc,
      cooldownUntil: cooling?.cooldownUntil || null, cooldownReason: cooling?.reason || '', lastError: err,
    };
  });
  const known = new Set(e.accounts.map(a => `${a.provider}#${a.slot}`));
  for (const d of snap?.accounts || []) {
    if (!d.present || known.has(`${d.provider}#${d.slot}`) || !(PROVIDERS as readonly string[]).includes(d.provider)) continue;
    const info = PROVIDER_INFO[d.provider as Provider];
    rows.push({ account: null, id: `detected-${d.provider}-${d.slot}`, provider: d.provider as Provider, providerName: info.name, slot: d.slot, label: `${info.name} ${d.slot}`, variable: d.vars.join(', '), enabled: true, cap: null, status: 'not_tested', ok: null, ms: null, present: true, source: d.source,
      callsToday: 0, callsLimit: 0, tokensToday: 0, tokensLimit: 0, concurrency: null, cooldownUntil: null, cooldownReason: '', lastError: '' });
  }
  return rows;
}

export interface ModelRow { key: string; provider: string; providerName: string; slot: number; model: string; roles: string[]; ok: boolean | null; ms: number | null; error: string; rpm: number | null; rpd: number | null; tpm: number | null; tpd: number | null; callsToday: number; cooldownUntil: string | null; reason: string; off: boolean }
export function modelRows(e: Engine, now = Date.now()): ModelRow[] {
  const off = new Set(e.accounts.filter(a => !a.enabled).map(a => `${a.provider}#${a.slot}`));
  return (e.snapshot?.entries || []).map(x => ({
    key: x.key, provider: x.provider, providerName: (PROVIDER_INFO as any)[x.provider]?.name || x.provider, slot: x.slot, model: x.model.replace('@cf/', '').replace('openai/', ''), roles: x.roles,
    ok: x.ok, ms: x.ms, error: x.error || '', rpm: x.limits.rpm ?? null, rpd: x.limits.rpd ?? null, tpm: x.limits.tpm ?? null, tpd: x.limits.tpd ?? null,
    callsToday: Math.max(x.callsToday || 0, e.today.find(t => t.key === x.key)?.calls || 0),
    cooldownUntil: x.cooldownUntil && new Date(x.cooldownUntil).getTime() > now ? x.cooldownUntil : null, reason: x.reason || '', off: off.has(`${x.provider}#${x.slot}`),
  }));
}

export const ROLE_NAME: Record<string, string> = { script: 'Writing lesson scripts', script_strong: 'Hard scenes (second chance)', judge: 'Reviewing scripts', analyze: 'Reading documents', outline: 'Drafting outlines', fast: 'Quick tasks', small: 'Small edits', draft: 'Drafting', panel: 'Review panel' };

export interface RouteRow { role: string; roleName: string; step: number; key: string; model: string; account: string; ok: boolean | null; off: boolean; cooling: boolean }
export function routeRows(e: Engine, now = Date.now()): RouteRow[] {
  const snap = e.snapshot;
  if (!snap) return [];
  const by = new Map(modelRows(e, now).map(m => [m.key, m]));
  return Object.entries(snap.routes).flatMap(([role, keys]) => keys.map((k, i) => {
    const m = by.get(k);
    return { role, roleName: ROLE_NAME[role] || role, step: i + 1, key: k, model: m?.model || k, account: m ? `${m.providerName}${m.slot > 1 ? ` ${m.slot}` : ''}` : '', ok: m?.ok ?? null, off: !!m?.off, cooling: !!m?.cooldownUntil };
  }));
}

export const JOB_NAME: Record<string, string> = {
  lesson_script_write: 'Lesson script', lesson_script_review: 'Script review', lesson_video_render: 'Video render', lesson_video_edit: 'Video change', discovery_draft: 'Outline draft', ai_engine_check: 'Engine check',
  course_from_prompt: 'Course build', course_from_document: 'Course build', course_from_transcript: 'Course build', lesson_script_translate: 'Translation', lesson_voice: 'Voice-over',
};
export const took = (j: { started_at?: string | null; finished_at?: string | null }) => {
  if (!j.started_at || !j.finished_at) return '';
  const s = Math.round((new Date(j.finished_at).getTime() - new Date(j.started_at).getTime()) / 1000);
  return s < 90 ? `${s} s` : `${Math.round(s / 60)} min`;
};

export type Tab = 'overview' | 'accounts' | 'modal' | 'capacity' | 'queue' | 'failures' | 'spend';

/** The commit that last changed the video worker, set when the site was built. Empty when unknown: a worker's build is then not compared. */
declare const __RUNNER_SHA__: string | undefined;
export const RUNNER_SHA: string = typeof __RUNNER_SHA__ === 'string' ? __RUNNER_SHA__ : '';

/** A workspace as the tab and the overview see it: the database facts, the live probe when there is one, and the build check. */
export interface WorkspaceRow extends Workspace { probe: WorkerProbe | null; version: 'current' | 'behind' | 'unknown' }
export interface Attention { id: string; level: 'error' | 'warn' | 'info'; text: string; tab: Tab }

/** What needs a person: the short list at the top of the overview. Most urgent first. */
export function attention(e: Engine, failures: { paused?: { all: boolean }; summary?: { failed: number; parked: number; stuck: number; waiting: number }; repeats?: unknown[] } | null, now = Date.now(), workspaces: WorkspaceRow[] = []): Attention[] {
  const out: Attention[] = [];
  const add = (a: Attention) => out.push(a);
  const rows = accountRows(e, now);
  if (failures?.paused?.all) add({ id: 'paused', level: 'warn', text: 'The whole engine is paused. Nothing is being written, reviewed or rendered.', tab: 'failures' });
  if (!e.vault.ready) add({ id: 'vault', level: 'warn', text: 'Keys cannot be stored on this page yet.', tab: 'accounts' });
  const reported = e.snapshot?.updatedAt;
  if (!e.snapshot) add({ id: 'noreport', level: 'warn', text: 'No worker has reported yet. Press "Check everything".', tab: 'overview' });
  else if (reported && now - new Date(reported).getTime() > 24 * 3600_000) add({ id: 'stale', level: 'warn', text: `The last check was ${ago(reported, now)}. Check again.`, tab: 'overview' });
  for (const r of rows.filter(x => x.status === 'not_working')) add({ id: `bad-${r.id}`, level: 'error', text: `${r.label} is not working${r.lastError ? `: ${r.lastError}` : ''}.`, tab: 'accounts' });
  for (const r of rows.filter(x => x.status === 'no_key')) add({ id: `nokey-${r.id}`, level: 'warn', text: `${r.label} is listed but the worker has no key for it.`, tab: 'accounts' });
  for (const r of rows.filter(x => !x.account)) add({ id: `unlisted-${r.id}`, level: 'info', text: `The worker holds a ${r.providerName} key (slot ${r.slot}) that is not on the list.`, tab: 'accounts' });
  for (const r of rows.filter(x => x.cooldownUntil && x.enabled)) add({ id: `cool-${r.id}`, level: 'info', text: `${r.label} is waiting until ${clock(r.cooldownUntil)}${r.cooldownReason ? ` (${r.cooldownReason})` : ''}.`, tab: 'accounts' });
  if (e.capacity.waitingScripts > 0) add({ id: 'waiting', level: 'info', text: `${e.capacity.waitingScripts} lesson script${e.capacity.waitingScripts === 1 ? ' is' : 's are'} waiting; ${e.capacity.leftToday} can still be written today.`, tab: 'capacity' });
  const b = e.spend.budget;
  if (b?.state === 'over') add({ id: 'over', level: 'error', text: 'The monthly render budget is reached. New videos are refused.', tab: 'spend' });
  else if (b?.state === 'warn') add({ id: 'warn', level: 'warn', text: `The monthly render budget is ${b.pct}% used.`, tab: 'spend' });
  for (const w of workspaces) {
    if (w.probe?.state === 'unreachable') add({ id: `ws-down-${w.id}`, level: 'error', text: `Modal workspace ${w.id} cannot be reached: ${w.probe.message}`, tab: 'modal' });
    else if (w.version === 'behind') add({ id: `ws-behind-${w.id}`, level: 'warn', text: `Modal workspace ${w.id} runs an older build than the site. Deploy it again.`, tab: 'modal' });
    if (w.freeCreditUsd > 0 && w.creditLeftUsd / w.freeCreditUsd <= 0.1) add({ id: `ws-credit-${w.id}`, level: w.creditLeftUsd <= 0 ? 'error' : 'warn', text: `Modal workspace ${w.id} has ${w.creditLeftUsd <= 0 ? 'no' : 'almost no'} free credit left this month ($${w.creditLeftUsd.toFixed(2)}).`, tab: 'modal' });
  }
  const s = failures?.summary;
  if (s?.failed) add({ id: 'failed', level: 'error', text: `${s.failed} job${s.failed === 1 ? '' : 's'} failed in the last day.`, tab: 'failures' });
  if (s?.parked) add({ id: 'parked', level: 'error', text: `${s.parked} job${s.parked === 1 ? ' is' : 's are'} parked after repeated failures.`, tab: 'failures' });
  if (s?.stuck) add({ id: 'stuck', level: 'warn', text: `${s.stuck} job${s.stuck === 1 ? ' is' : 's are'} stuck: the worker stopped answering.`, tab: 'failures' });
  if (failures?.repeats?.length) add({ id: 'repeats', level: 'warn', text: `${failures.repeats.length} lesson${failures.repeats.length === 1 ? ' was' : 's were'} rendered more than three times.`, tab: 'failures' });
  const rank = { error: 0, warn: 1, info: 2 } as const;
  return out.sort((a, b2) => rank[a.level] - rank[b2.level]);
}

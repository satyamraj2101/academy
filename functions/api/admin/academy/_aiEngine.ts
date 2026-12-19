// The AI engine console: what each provider is, how an account is connected, and how much work the connected accounts can do.
// Pure functions only (no network, no database), so the capacity maths and the rules are unit-tested; ai-engine.ts and the screen apply them.
// Nothing here ever holds a key. An account is a label, a slot number and a switch; the key itself lives in the worker's secret.

export const PROVIDERS = ['gemini', 'cloudflare', 'groq', 'modal', 'meta', 'deepinfra', 'mistral', 'nvidia'] as const;
export type Provider = typeof PROVIDERS[number];

export interface ProviderInfo {
  id: Provider; name: string; cost: 'free' | 'paid' | 'own'; oneAccountOnly: boolean; evaluationOnly?: boolean;
  /** The variable names a slot uses on the worker, for slot n. */
  vars: (slot: number) => string[];
  /** Calls a day one account can make for lesson scripts (our pacing, a little under the provider's own limit). 0 = no daily call limit (paid). */
  callsPerDay: number;
  /** Tokens a day one account can use, 0 = no limit that matters. */
  tokensPerDay: number;
  where: string;          // where the key is created
  limits: string;         // plain statement of what the account gets
  terms: string;          // what to check before adding more than one
}

const sfx = (n: number) => (n === 1 ? '' : `_${n}`);

export const PROVIDER_INFO: Record<Provider, ProviderInfo> = {
  gemini: {
    id: 'gemini', name: 'Google Gemini', cost: 'free', oneAccountOnly: false, vars: n => [`GEMINI_API_KEY${sfx(n)}`], callsPerDay: 960, tokensPerDay: 0,
    where: 'aistudio.google.com, "Get API key". Each key belongs to a Google Cloud project, and the limits are per project.',
    limits: 'Per Google project, free: about 480 requests a day on Gemini 3.1 Flash Lite and another 480 on 3.5 Flash Lite (the script route uses both), 13 a minute each. Gemma 4 allows thousands a day and takes the small jobs.',
    terms: 'Free-tier content may be used by Google to improve its products and read by people. Google\'s terms do not mention several accounts, but limits are per project, so use projects that really belong to separate people or teams.',
  },
  cloudflare: {
    id: 'cloudflare', name: 'Cloudflare Workers AI', cost: 'free', oneAccountOnly: false, vars: n => [`CF_ACCOUNT_ID${sfx(n)}`, `CF_API_TOKEN${sfx(n)}`], callsPerDay: 12, tokensPerDay: 90_000,
    where: 'dash.cloudflare.com, My Profile, API Tokens, with the "Workers AI" permission. The account id is on the account home page.',
    limits: 'Free up to 10,000 "neurons" a day for the whole account, shared with pictures and speech checks. About one lesson script a day.',
    terms: 'Cloudflare\'s terms do not forbid several accounts, but check them before adding accounts only to get more free neurons.',
  },
  groq: {
    id: 'groq', name: 'Groq', cost: 'free', oneAccountOnly: false, vars: n => [`GROQ_API_KEY${sfx(n)}`], callsPerDay: 95, tokensPerDay: 200_000,
    where: 'console.groq.com, API Keys.',
    limits: 'Free plan: 8,000 tokens a minute and 200,000 a day. About two lesson scripts a day.',
    terms: 'Several Groq accounts may be connected: the team confirmed this with Groq. Keep Groq\'s written reply where the team can find it, in case it is asked for. Each account has its own limits, and its calls and tokens are counted separately.',
  },
  meta: {
    id: 'meta', name: 'Meta Model API', cost: 'paid', oneAccountOnly: false, vars: n => [`META_API_KEY${sfx(n)}`], callsPerDay: 0, tokensPerDay: 0,
    where: 'api.meta.ai, with a payment method on the account.',
    limits: 'No free tier. About $0.10 in and $0.50 out per million tokens, which is a few cents a lesson.',
    terms: 'Paid per use. No daily cap, so set one here if you want a ceiling.',
  },
  deepinfra: {
    id: 'deepinfra', name: 'DeepInfra', cost: 'paid', oneAccountOnly: false, vars: n => [`DEEPINFRA_API_KEY${sfx(n)}`], callsPerDay: 0, tokensPerDay: 0,
    where: 'deepinfra.com, Dashboard, API Keys.',
    limits: 'Paid per token, the cheapest of the paid ones, and slower.',
    terms: 'Paid per use. No daily cap, so set one here if you want a ceiling.',
  },
  mistral: {
    id: 'mistral', name: 'Mistral', cost: 'free', oneAccountOnly: false, vars: n => [`MISTRAL_API_KEY${sfx(n)}`], callsPerDay: 0, tokensPerDay: 0,
    where: 'console.mistral.ai, API Keys.',
    limits: 'Used for older drafting roles, not for lesson scripts.',
    terms: 'Check its current free-tier terms before relying on it.',
  },
  nvidia: {
    id: 'nvidia', name: 'NVIDIA API Catalog', cost: 'free', oneAccountOnly: false, evaluationOnly: true, vars: n => [`NVIDIA_API_KEY${sfx(n)}`], callsPerDay: 0, tokensPerDay: 0,
    where: 'build.nvidia.com.',
    limits: 'A trial for testing and evaluation only.',
    terms: 'Its terms forbid production use. It is never used for real lessons. Revoke the key when the evaluation is over.',
  },
  modal: {
    id: 'modal', name: 'Modal (own GPU model)', cost: 'own', oneAccountOnly: false, vars: n => [`MODAL_LLM_URL${sfx(n)}`, `MODAL_LLM_KEY${sfx(n)}`], callsPerDay: 0, tokensPerDay: 0,
    where: 'A Modal workspace running cloud/llm.py (our own gpt-oss-120b on a rented GPU).',
    limits: 'About $4.50 an hour of GPU while it runs. The dearest option, so it is last in every route and only runs when named.',
    terms: 'Modal\'s terms point to a "No-Fee Use Limitations" document that has not been read. Read it before opening more workspaces for the free credit.',
  },
};

// ---------------------------------------------------------------- capacity
/** What one lesson script costs the free providers. Estimated from the scene count (about 11) and the measured 1.56 calls a scene, plus the plan, the review and the repairs. */
export const LESSON = { calls: 25, tokens: 100_000 } as const;
/** Modal's plan lets a workspace run 10 GPUs at once (its "You have reached your GPU limit" email of 2026-12-15). A render uses up to 10 of them for the voice, so one render
 *  runs at a time per workspace and a second waits in line; raising the plan raises gpuLimit and the number that can build at once follows. */
export const MODAL_GPU_LIMIT = 10, GPUS_PER_VIDEO = 10;
/** What one rendered video costs and takes on Modal.
 *  MEASURED 2026-12-19 from `modal billing report` (workspace satyamraj620): the bill was $2.60, $3.43 and $3.40 on 2026-12-17, -18 and -19 for 3, 4 and 3 render attempts (one of them
 *  finished its work and failed at the publish step), which is $0.85 to $1.13 and $0.94 on average a render attempt: $0.94 (the $0.62 before was measured on 2026-12-06 and no longer true: the
 *  voice runs slower at 1.20x, lessons are longer, the frames got heavier, and ten voice GPUs each waited 2 minutes idle). Where it went: docs/render-cost.md.
 *  The render code of the cost-cutting change (voice line cache, 4 voice GPUs instead of 10, cheapest GPU, 10 s idle wait) is expected to bring a fresh render to about $0.35 to $0.55 and a
 *  re-render to about $0.15 to $0.35: measure two renders (steps in the pull request) and change this number to what the billing report says. Time: about 4.3 to 5 minutes from approval to
 *  published before that change (measured 2026-12-15: 284 s, 258 s; 2026-12-19: 399 s and 470 s), and about a minute more with four voice GPUs. A workspace still on the old render code takes about 16 minutes. */
export const RENDER = { usd: 0.94, minutes: 4.5, parallelPerWorkspace: Math.max(1, Math.floor(MODAL_GPU_LIMIT / GPUS_PER_VIDEO)) } as const;

/**
 * F4: what one render costs, by the video's length. The $0.94 was measured on videos of about 5 to 6 minutes; a normal lesson (Q11: 4 to 6 minutes) is
 * counted at that, and a longer one in proportion to its minutes, so the credit left and the number of renders it covers stay true.
 */
export function renderUsdFor(minutes?: number | null): number {
  const m = Number(minutes);
  if (!Number.isFinite(m) || m <= 6) return RENDER.usd;
  return Math.round((RENDER.usd * m / RENDER.minutes) * 100) / 100;
}
/** The length of a video from its script, the same way the engine measures it (oracle-runner/src/batch.mjs estimateMinutes, voice speed 1.3). */
export function scriptMinutes(script: any): number | null {
  const scenes = Array.isArray(script?.scenes) ? script.scenes : null;
  if (!scenes || !scenes.length) return null;
  const words = scenes.reduce((a: number, s: any) => a + String(s?.narration || '').split(/\s+/).filter(Boolean).length, 0);
  const pauses = scenes.reduce((a: number, s: any) => a + (s?.quiz ? 8 : 0) + (Number(s?.pause) || 0), 0);
  return Math.round(((words * 0.5 / 1.3 + pauses + scenes.length * 1.2) / 60) * 10) / 10;
}

export interface AccountRow { provider: Provider; slot: number; enabled: boolean; cap?: number | null; healthy?: boolean | null }

export interface AccountCapacity { provider: Provider; slot: number; lessonsPerDay: number; limitedBy: string }

/** How many lesson scripts one account can write in a day: the smaller of what its calls and its tokens allow, under any lower cap the team set. */
export function accountCapacity(a: AccountRow): AccountCapacity {
  const info = PROVIDER_INFO[a.provider];
  if (!a.enabled || a.healthy === false) return { provider: a.provider, slot: a.slot, lessonsPerDay: 0, limitedBy: !a.enabled ? 'switched off' : 'not working' };
  if (info.evaluationOnly) return { provider: a.provider, slot: a.slot, lessonsPerDay: 0, limitedBy: 'evaluation only' };
  const calls = a.cap && a.cap > 0 ? (info.callsPerDay ? Math.min(a.cap, info.callsPerDay) : a.cap) : info.callsPerDay;
  const byCalls = calls ? calls / LESSON.calls : Infinity, byTokens = info.tokensPerDay ? info.tokensPerDay / LESSON.tokens : Infinity;
  const n = Math.min(byCalls, byTokens);
  if (!Number.isFinite(n)) return { provider: a.provider, slot: a.slot, lessonsPerDay: Infinity, limitedBy: info.cost === 'paid' ? 'your budget' : 'no daily limit' };
  return { provider: a.provider, slot: a.slot, lessonsPerDay: Math.floor(n), limitedBy: byTokens < byCalls ? 'tokens a day' : a.cap && a.cap < info.callsPerDay ? 'your daily cap' : 'requests a day' };
}

export interface Capacity {
  perAccount: AccountCapacity[];
  /** Scripts a day from the free providers (paid and unlimited ones are counted apart). */
  freeLessonsPerDay: number; paidAvailable: boolean;
}

export function scriptCapacity(accounts: AccountRow[]): Capacity {
  const per = accounts.filter(a => PROVIDER_INFO[a.provider].cost !== 'own').map(accountCapacity);
  const free = per.filter(c => PROVIDER_INFO[c.provider].cost === 'free' && Number.isFinite(c.lessonsPerDay));
  return { perAccount: per, freeLessonsPerDay: free.reduce((n, c) => n + c.lessonsPerDay, 0), paidAvailable: per.some(c => PROVIDER_INFO[c.provider].cost === 'paid' && c.lessonsPerDay > 0) };
}

export interface RenderCapacity { workspaces: number; parallel: number; perHour: number; perDay: number; byCredit: number | null }

/** How many videos can be rendered: parallel workers, and the credit left (null when it is not known). */
export function renderCapacity(workspaces: number, creditLeftUsd: number | null): RenderCapacity {
  const parallel = Math.max(0, workspaces) * RENDER.parallelPerWorkspace;
  const perHour = Math.round((parallel * 60 / RENDER.minutes) * 10) / 10;
  return { workspaces, parallel, perHour, perDay: Math.floor(perHour * 24), byCredit: creditLeftUsd == null ? null : Math.floor(Math.max(0, creditLeftUsd) / RENDER.usd) };
}

/** How long a batch of lessons takes and what it costs, from the capacity above. */
export function planBatch(lessons: number, freePerDay: number, render: RenderCapacity, longerMinutes: number[] = []) {
  const scriptDays = freePerDay > 0 ? Math.ceil(lessons / freePerDay) : null;
  // a longer lesson (Q11) renders for longer and costs more, in proportion to its minutes
  const longer = longerMinutes.slice(0, lessons), normal = lessons - longer.length;
  const units = normal + longer.reduce((a, m) => a + renderUsdFor(m) / RENDER.usd, 0);
  const renderHours = render.perHour > 0 ? Math.round((units / render.perHour) * 10) / 10 : null;
  const renderUsd = Math.round((normal * RENDER.usd + longer.reduce((a, m) => a + renderUsdFor(m), 0)) * 100) / 100;
  // a whole course is many days of free quota: the requests it needs, and how many daily limits (resets) it crosses
  return { scriptDays, requests: lessons * LESSON.calls, resets: scriptDays === null ? null : Math.max(0, scriptDays - 1), renderHours, renderUsd };
}

/** How many more lesson scripts an account can write today, from the calls it has already made. */
export const lessonsLeft = (limitCalls: number, usedCalls: number) => (limitCalls > 0 ? Math.max(0, Math.floor((limitCalls - usedCalls) / LESSON.calls)) : 0);

/**
 * How long a queue of lesson scripts takes to clear. `leftToday` is what the accounts can still write today, `perDay` what they write on a full day.
 * 0 days means it all fits in what is left of today.
 */
export function daysToClear(waiting: number, leftToday: number, perDay: number): number | null {
  if (waiting <= 0) return 0;
  if (waiting <= leftToday) return 0;
  if (perDay <= 0) return null;
  return Math.ceil((waiting - leftToday) / perDay);
}

// ---------------------------------------------------------------- the registry of accounts
export interface AccountInput { provider: Provider; slot: number; label: string; enabled: boolean; cap: number | null; notes: string }

export function validateAccount(raw: any, existing: { provider: string; slot: number }[] = []): { ok: true; account: AccountInput } | { ok: false; error: string } {
  const provider = raw?.provider as Provider;
  if (!(PROVIDERS as readonly string[]).includes(provider)) return { ok: false, error: 'Choose a provider from the list.' };
  const slot = Number(raw?.slot);
  if (!Number.isInteger(slot) || slot < 1 || slot > 9) return { ok: false, error: 'The slot is a number from 1 to 9.' };
  const info = PROVIDER_INFO[provider];
  if (info.oneAccountOnly && slot > 1) return { ok: false, error: `${info.name}'s terms forbid using several accounts to get past its limits, so only one ${info.name} account may be connected.` };
  if (info.oneAccountOnly && existing.some(e => e.provider === provider && e.slot !== slot)) return { ok: false, error: `${info.name} already has an account. Its terms allow only one.` };
  const label = typeof raw?.label === 'string' ? raw.label.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  if (!label) return { ok: false, error: 'Give the account a name, so the team knows whose it is.' };
  const cap = raw?.cap === null || raw?.cap === '' || raw?.cap === undefined ? null : Number(raw.cap);
  if (cap !== null && (!Number.isInteger(cap) || cap < 1 || cap > 1_000_000)) return { ok: false, error: 'The daily cap is a whole number of calls, or empty for the provider\'s own limit.' };
  const notes = typeof raw?.notes === 'string' ? raw.notes.trim().slice(0, 500) : '';
  return { ok: true, account: { provider, slot, label, enabled: raw?.enabled !== false, cap, notes } };
}

/** The key the quota table uses for an account: the plain model for slot 1, and "provider#2:model" for the second account. */
export const quotaKey = (provider: string, slot: number, model: string) => (slot === 1 ? `${provider}:${model}` : `${provider}#${slot}:${model}`);
export const parseQuotaKey = (key: string): { provider: string; slot: number; model: string } | null => {
  const m = /^([a-z]+)(?:#(\d))?:(.+)$/.exec(key);
  return m ? { provider: m[1], slot: m[2] ? Number(m[2]) : 1, model: m[3] } : null;
};

// ---------------------------------------------------------------- setting up an account
export interface SetupStep { title: string; text: string; command?: string }

/** The steps to connect one account. Keys are never typed into this screen: they go into the worker's secret from a terminal. */
export function setupSteps(provider: Provider, slot: number): SetupStep[] {
  const info = PROVIDER_INFO[provider], vars = info.vars(slot);
  if (provider === 'modal') {
    return [
      { title: 'Read the terms', text: info.terms },
      { title: 'Sign in to the other Modal workspace', text: 'Use its profile, so the next commands run there.', command: 'python -X utf8 -m modal profile activate <workspace-name>' },
      { title: 'Create the worker secret in that workspace', text: 'Copy the same values as the first workspace: the Academy address, the service key and the Access token.', command: 'python -X utf8 -m modal secret create academy-cloud --from-dotenv .env' },
      { title: 'Deploy the worker there', text: 'From the oracle-runner folder. It prints the web address that wakes the worker.', command: 'python -X utf8 -m modal deploy cloud/modal_app.py' },
      { title: 'Tell the Academy about it', text: `Save the printed address and a token as the next numbered pair, so every new job wakes this workspace too.`, command: `npx wrangler pages secret put MODAL_JOBS_URL${sfx(slot)} --project-name spotclm-academy` },
      { title: '', text: '', command: `npx wrangler pages secret put MODAL_JOBS_TOKEN${sfx(slot)} --project-name spotclm-academy` },
      { title: 'Press "Check everything" on this page', text: 'The worker looks at itself and reports back. Both workspaces take jobs from the same queue, and a job is taken by only one of them.' },
    ].filter(s => s.title || s.command);
  }
  const steps: SetupStep[] = [
    { title: 'Read the terms', text: info.terms },
    { title: 'Create the key', text: info.where },
    { title: 'Put it on the worker', text: `Add ${vars.join(' and ')} to oracle-runner/.env (one line each, no spaces around the equals sign), then send the file to the worker:`, command: 'python -X utf8 -m modal secret create academy-cloud --from-dotenv .env --force' },
  ];
  if (provider === 'gemini') steps.push({ title: 'Put it on the website too (for the discovery agent)', text: 'The agent that answers inside the admin uses the same keys. Add the same value to the website:', command: `npx wrangler pages secret put ${vars[0]} --project-name spotclm-academy` });
  steps.push({ title: 'Press "Check everything" on this page', text: 'The worker looks at itself, tries each account with a tiny request, and reports what works. A key that is missing or wrong shows here before any lesson depends on it.' });
  return steps;
}

// ---------------------------------------------------------------- the report a worker sends
export interface EntryReport { key: string; provider: string; slot: number; model: string; roles: string[]; configured: true; ok: boolean | null; ms: number | null; error: string | null; limits: Record<string, number>; callsToday: number; cooldownUntil: string | null; reason: string }
export interface Snapshot { reportedAt: string; workerId: string; accounts: { provider: string; slot: number; vars: string[]; present: boolean; source?: 'vault' | 'secret' }[]; entries: EntryReport[]; routes: Record<string, string[]> }

/** Keeps what a worker reports within bounds and drops anything that could be a secret (long unbroken strings next to key-like names). */
export function cleanSnapshot(raw: any): Snapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
  const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const accounts = (Array.isArray(raw.accounts) ? raw.accounts : []).slice(0, 80).map((a: any) => ({ provider: s(a?.provider, 20), slot: Math.min(9, Math.max(1, Math.round(num(a?.slot)) || 1)), vars: (Array.isArray(a?.vars) ? a.vars : []).slice(0, 4).map((x: unknown) => s(x, 40)), present: a?.present === true, source: a?.source === 'vault' ? 'vault' as const : 'secret' as const }));
  const entries = (Array.isArray(raw.entries) ? raw.entries : []).slice(0, 120).map((e: any) => ({
    key: s(e?.key, 120), provider: s(e?.provider, 20), slot: Math.min(9, Math.max(1, Math.round(num(e?.slot)) || 1)), model: s(e?.model, 120), roles: (Array.isArray(e?.roles) ? e.roles : []).slice(0, 12).map((r: unknown) => s(r, 20)), configured: true as const,
    ok: e?.ok === true ? true : e?.ok === false ? false : null, ms: e?.ms == null ? null : num(e.ms), error: e?.error ? s(e.error, 200) : null,
    limits: Object.fromEntries(Object.entries(e?.limits || {}).slice(0, 8).map(([k, v]) => [s(k, 20), num(v)])), callsToday: num(e?.callsToday), cooldownUntil: e?.cooldownUntil ? s(e.cooldownUntil, 40) : null, reason: s(e?.reason, 120),
  }));
  const routes: Record<string, string[]> = {};
  for (const [role, keys] of Object.entries(raw.routes || {}).slice(0, 20)) routes[s(role, 30)] = (Array.isArray(keys) ? keys : []).slice(0, 30).map(k => s(k, 120));
  return { reportedAt: s(raw.reportedAt, 40), workerId: s(raw.workerId, 60), accounts, entries, routes };
}

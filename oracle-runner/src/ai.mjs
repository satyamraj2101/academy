// Multi-provider AI gateway. Every step asks for a *role* (draft / review / fast) and gets the first provider in that
// role's route that has room, so a rate limit or outage on one vendor never stalls the queue. Routes are plain env strings:
//   AI_DRAFT="groq:openai/gpt-oss-120b,gemini:gemini-2.5-flash,cloudflare:@cf/meta/llama-3.3-70b-instruct-fp8-fast"
//   AI_REVIEW="gemini:gemini-2.5-flash-lite"
// A provider is only usable when its key is set. An empty route disables that role (no review = the review pass is skipped).
//
// Free tiers are small, so the gateway paces itself instead of finding the limit by hitting it:
//   - per provider+model: requests per minute, tokens per minute, requests per day and parallel calls (DEFAULT_LIMITS, or the
//     AI_LIMITS env as JSON, e.g. {"groq":{"rpm":20}});
//   - a request too big for a provider's per-minute token limit goes to one that can take it;
//   - a 429 puts that provider on cooldown (its Retry-After, or until midnight UTC if the limit is a daily one) and the call moves
//     straight on to the next provider, with no retry storm;
//   - when every provider is cooling the call waits for the earliest one (up to AI_MAX_WAIT_MS); beyond that it throws
//     AI_EXHAUSTED with `retryAt`, so a job can pause and resume instead of failing.
// This pacing is per process. Many cloud workers each pace themselves and learn from 429s; a shared counter is the next step.
//
// ACCOUNTS. A provider can have several accounts: the keys are read from NAME_API_KEY, NAME_API_KEY_2 ... NAME_API_KEY_9
// (Modal: MODAL_LLM_URL / MODAL_LLM_KEY and the same with _2; Cloudflare: CF_ACCOUNT_ID / CF_API_TOKEN and _2). One route entry
// ("meta:muse-ember-1.0") expands to one entry per account, in order. Each account has its own pacing, cooldown and usage, so when the
// first is limited the call moves to the second. Use this for accounts that really are separate (your own teams, billing owners,
// a paid account next to a startup-credit one). Groq used to be the exception (one account only); the team has confirmed with Groq that several accounts are
// allowed, so ONE_ACCOUNT_ONLY is empty now. Keep Groq's written reply. Each Groq account still has its own pacing, cooldown and counts.
import { sharedQuota } from './shared-quota.mjs';
import { record } from './telemetry.mjs';
import { autoRoute } from './catalog.mjs';
import { isOff, capFor, refreshRegistry } from './engine-registry.mjs';

const ROLE_DEFAULTS = {
  draft: 'gemini:gemini-2.5-flash',
  review: '',
  // Lesson video scripts need the strongest writer available. The chain tries, in order: Groq (gpt-oss-120b, fast, 50% off cached
  // prompts), Meta Model API (Muse Ember, high limits), DeepInfra (same gpt-oss-120b weights, cheapest, slow), and last our own
  // gpt-oss-120b on Modal (a GPU by the second, so the dearest). A provider with no key is skipped.
  script: 'gemini:gemini-3.1-flash-lite,gemini:gemini-3.5-flash-lite,groq:openai/gpt-oss-120b,meta:muse-ember-1.0,deepinfra:openai/gpt-oss-120b',
  // A scene that still fails its checks on the third try is written by a stronger resource: gpt-oss-120b (Groq, free; one or two scenes a lesson
  // is well inside its limits), then the paid ones, and our own GPU last. The bigger free Gemini models were tried and left out: on 2026-11-29
  // 3.8 Flash did not answer a 5-token prompt in 150 s and 4 Hydrogen returned 503. See writeScene in stage/write-chunked.mjs.
  script_strong: 'groq:openai/gpt-oss-120b,gemini:gemini-3.6-flash,gemini:gemini-3.5-flash,meta:muse-ember-1.0,deepinfra:openai/gpt-oss-120b',
  // The reviewer that scores finished scenes against the teaching rubric (stage/review.mjs). Deliberately NOT the writer's model family
  // (judges favour text from their own family): gpt-oss on Cloudflare (free, no per-minute limit), then Groq, Meta, DeepInfra. A Google
  // model is the last resort. Never our own GPU: a review is not worth a rented H200.
  judge: 'cloudflare:@cf/openai/gpt-oss-120b,groq:openai/gpt-oss-120b,meta:muse-ember-1.0,deepinfra:openai/gpt-oss-120b,gemini:gemini-3.5-flash,gemini:gemini-3.6-flash,gemini:gemini-3-flash-preview,gemini:gemini-2.5-flash,gemini:gemini-3.7-flash,gemini:gemini-3.8-flash',
  // The last stage of a review (stage/review.mjs, judgeWithFallback): our own gpt-oss-120b on Modal. It is independent of the writer but it is rented GPU
  // time, so it only runs when every free reviewer in the judge chain is used up for now. Empty when no Modal LLM is connected.
  judge_paid: 'modal:gpt-oss-120b',
  // The review PANEL (stage/review.mjs, AI_REVIEW_PANEL=on): one model of each family, so the judges' leanings differ. Two answer, a third breaks a tie. Order is the order
  // they are asked in; a model of a family already listed (the second gpt-oss) only replaces a member that is used up. Add a Mistral or other key and its entry is used.
  panel: 'groq:openai/gpt-oss-120b,gemini:gemini-3.5-flash,cloudflare:@cf/meta/llama-3.3-70b-instruct-fp8-fast,mistral:mistral-small-latest,cloudflare:@cf/openai/gpt-oss-120b',
  // Study aids (src/study-aids.mjs): quiz explanations, lesson recaps and checkpoint hints, written ahead of time as drafts for an author to review. Short, grounded in the
  // lesson text, so the free chain is enough: Gemini Flash Lite (both allowances), then Groq, then Workers AI. Nothing paid; AI_ALLOW_PAID still decides about the rest.
  study_aids: 'gemini:gemini-3.1-flash-lite,gemini:gemini-3.5-flash-lite,groq:openai/gpt-oss-120b,cloudflare:@cf/openai/gpt-oss-120b',
  fast: 'cloudflare:@cf/meta/llama-3.1-8b-instruct,gemini:gemini-2.5-flash,gemini:gemma-4-26b-a4b-it',
  // Small jobs (rewrite a card text shorter, one-line fixes). Google's open Gemma models allow thousands of requests a day but were measured on
  // 2026-12-07 to be slow and unreliable on the free Gemini API (4 to 25 s for a one-word answer, no answer within 50 s for a short rewrite, JSON
  // that did not parse), so they are a last resort here and never the first choice. Flash Lite 3.5 goes first so these calls use the second
  // Flash Lite allowance and leave 3.1's for the scripts.
  small: 'gemini:gemini-3.5-flash-lite,gemini:gemini-3.1-flash-lite,cloudflare:@cf/openai/gpt-oss-120b,gemini:gemma-4-26b-a4b-it',
  // Course discovery (src/discovery). Reading a long document part by part needs a big context and many cheap calls: Gemini Flash Lite first
  // (free, large window), then the free gpt-oss-120b on Cloudflare and Groq. Designing the outline wants the strongest free reasoning:
  // the same families, with Groq's gpt-oss-120b second (a prompt too big for its per-minute limit goes to the next one automatically).
  analyze: 'gemini:gemini-3.1-flash-lite,gemini:gemini-3.5-flash-lite,cloudflare:@cf/openai/gpt-oss-120b,groq:openai/gpt-oss-120b,meta:muse-ember-1.0,deepinfra:openai/gpt-oss-120b',
  outline: 'gemini:gemini-3.1-flash-lite,gemini:gemini-3.5-flash-lite,groq:openai/gpt-oss-120b,cloudflare:@cf/openai/gpt-oss-120b,meta:muse-ember-1.0,deepinfra:openai/gpt-oss-120b',
};

// Deliberately a little under each plan's real limit. Groq's free limits are per MODEL (1,000 requests a day, 8,000 tokens a
// minute, read from its response headers). On the Developer plan set GROQ_PLAN=developer (GROQ_DEVELOPER below).
export const DEFAULT_LIMITS = {
  gemini: { rpm: 8, rpd: 150, tpm: 200000, concurrency: 2 },
  groq: { rpm: 25, rpd: 95, tpm: 7500, tpd: 190_000, concurrency: 2 },        // Groq's own response headers (2026-12-14): 100 requests a day and 8,000 tokens a minute on gpt-oss-120b; kept a little under
  mistral: { rpm: 30, tpm: 400000, concurrency: 2 },
  cloudflare: { rpm: 30, concurrency: 3 },
  modal: { rpm: 120, concurrency: 4 },
  anthropic: { rpm: 40, concurrency: 4 },
  openai: { rpm: 40, concurrency: 4 },
  meta: { rpm: 1500, tpm: 2000000, concurrency: 4 },        // the published limit is 3,000 requests and 4M tokens a minute per team
  deepinfra: { rpm: 60, concurrency: 3 },
  nvidia: { rpm: 20, concurrency: 2 },                        // NVIDIA states no limit on the pages we read: a careful default (the trial credits are the real limit)                    // no published figure: a polite default
};
export const GROQ_DEVELOPER = { rpm: 600, rpd: 100000, tpm: 200000, concurrency: 4 };   // the Developer plan lists 1K requests and 250K tokens a minute

// List prices in US dollars per million tokens [input, output, cached input], as published in November 2026. Only used to report what
// the work would cost at list price (a free tier costs nothing); the real bill is the provider's.
export const PRICES = {
  'groq:openai/gpt-oss-120b': [0.15, 0.60, 0.075],
  'groq:openai/gpt-oss-20b': [0.075, 0.30, 0.0375],
  'meta:muse-ember-1.0': [0.10, 0.50, 0.004],
  'deepinfra:openai/gpt-oss-120b': [0.037, 0.17, 0.0185],
  'gemini:gemini-3.5-flash-lite': [0.30, 2.50, 0.30],             // free tier on our project: 15 requests/min, 250K tokens/min, 500 requests/day
  'gemini:gemini-3.1-flash-lite': [0.25, 1.50, 0.25],             // the same free limits
  'gemini:gemini-3.8-flash': [0.75, 3.75, 0.75],                  // free tier: only 5 requests/min and 20 a day, so it is kept for scenes that need a second opinion
  'cloudflare:@cf/openai/gpt-oss-120b': [0.35, 0.75, 0.35],      // free up to 10,000 "neurons" a day for the whole account, then these prices
};

// Cloudflare Workers AI is paid in "neurons": 1,000 neurons cost $0.011, and every account gets 10,000 FREE neurons a day (reset at 00:00 UTC) that are shared by ALL
// of its models. A call's neurons = its tokens x the model's rate. The rates are Cloudflare's list prices (US dollars per million tokens) divided by $0.000011, in
// neurons per million tokens [input, output]; a model that is not listed is counted at the dearest rate, so it is never under-counted.
export const NEURON_USD = 0.000011;
export const CF_FREE_NEURONS = 10_000;
const NEURON_RATES = {
  '@cf/openai/gpt-oss-120b': [31_818, 68_182],
  '@cf/meta/llama-3.1-8b-instruct': [25_636, 75_182],
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast': [26_636, 204_818],
};
const NEURON_DEAREST = [31_818, 204_818];
export const neuronsFor = (model, tokensIn, tokensOut) => { const r = NEURON_RATES[model] || NEURON_DEAREST; return Math.ceil((Math.max(0, tokensIn) * r[0] + Math.max(0, tokensOut) * r[1]) / 1e6); };
/** What one Cloudflare account may spend in a day: 90% of the free 10,000 (the rest is a margin for the estimate), or AI_CF_NEURONS_PER_DAY; 0 switches the budget off (a Workers Paid account). */
export const neuronBudget = (env = process.env) => { const v = env.AI_CF_NEURONS_PER_DAY; const n = v === undefined || v === '' ? Math.floor(CF_FREE_NEURONS * 0.9) : Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };

const KEY_VAR = { gemini: 'GEMINI_API_KEY', anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY', groq: 'GROQ_API_KEY', mistral: 'MISTRAL_API_KEY', meta: 'META_API_KEY', deepinfra: 'DEEPINFRA_API_KEY', nvidia: 'NVIDIA_API_KEY' };
export const ONE_ACCOUNT_ONLY = new Set();   // providers whose policy limits a team to one account. None now: Groq confirmed that several are allowed.
const SUFFIXES = ['', ...Array.from({ length: 8 }, (_, i) => `_${i + 2}`)];
let warnedMulti = false;

/** The accounts of a provider, in order: [{ n, key }] (Modal { n, url, key }, Cloudflare { n, id, token }). */
export function accountsFor(provider, env = process.env) {
  const out = [];
  SUFFIXES.forEach((sfx, i) => {
    const n = i + 1;
    if (provider === 'modal') { if (env[`MODAL_LLM_URL${sfx}`] && env[`MODAL_LLM_KEY${sfx}`]) out.push({ n, url: env[`MODAL_LLM_URL${sfx}`], key: env[`MODAL_LLM_KEY${sfx}`] }); }
    else if (provider === 'cloudflare') { if (env[`CF_ACCOUNT_ID${sfx}`] && env[`CF_API_TOKEN${sfx}`]) out.push({ n, id: env[`CF_ACCOUNT_ID${sfx}`], token: env[`CF_API_TOKEN${sfx}`] }); }
    else if (KEY_VAR[provider] && env[`${KEY_VAR[provider]}${sfx}`]) out.push({ n, key: env[`${KEY_VAR[provider]}${sfx}`] });
  });
  if (ONE_ACCOUNT_ONLY.has(provider) && out.length > 1) {
    if (!warnedMulti) { warnedMulti = true; console.error(`[ai] ${provider}: more than one key is set, but its acceptable-use policy forbids using several accounts to get past rate limits, so only the first is used`); }
    return out.slice(0, 1);
  }
  return out;
}

// AI_<ROLE>="provider:model,provider:model" is tried in that order. AI_<ROLE>=auto lets the orchestrator (catalog.mjs) pick: only resources
// with a passing benchmark verdict, ordered by AI_POLICY, and re-ordered on every call by what has room right now (see complete()).
// True zero spend (C1, C2): the providers that charge money are left out of every route unless a person sets AI_ALLOW_PAID=1 on the worker. The free ones
// (Gemini, Groq, Cloudflare's free neurons, Mistral, NVIDIA) always stay. A paid provider with no key was skipped anyway; this makes sure that adding a key cannot
// start spending by accident.
export const PAID_PROVIDERS = new Set(['meta', 'deepinfra', 'modal', 'anthropic', 'openai']);
export const paidAllowed = (env = process.env) => ['1', 'true', 'yes', 'on'].includes(String(env.AI_ALLOW_PAID ?? process.env.AI_ALLOW_PAID ?? '').trim().toLowerCase());

export function routeFor(role, env = process.env) {
  const raw = (env[`AI_${role.toUpperCase()}`] ?? ROLE_DEFAULTS[role] ?? '').trim();
  const auto = raw === 'auto';
  const pairs = auto ? autoRoute(role, env, { configured: (p) => isConfigured(p, env) })
    : raw.split(',').map(s => s.trim()).filter(Boolean).map(entry => { const i = entry.indexOf(':'); return { provider: entry.slice(0, i), model: entry.slice(i + 1) }; });
  const route = pairs.filter(r => r.provider && r.model && (paidAllowed(env) || !PAID_PROVIDERS.has(r.provider))).flatMap(r => entriesFor(r.provider, r.model, env));
  route.auto = auto;
  return route;
}

export const isConfigured = (provider, env = process.env) => accountsFor(provider, env).length > 0;

/** One route entry per account of a provider for a model. */
export const entriesFor = (provider, model, env = process.env) => accountsFor(provider, env).map(account => ({
  provider, model, account,
  mkey: `${provider}:${model}`,                                                             // the model, whichever account
  key: account.n === 1 ? `${provider}:${model}` : `${provider}#${account.n}:${model}`,      // this account's pacing and usage
}));

// A request that never answers must not stall a whole job (or burn cloud credit while it waits): give up after AI_TIMEOUT_MS
// (default 2 minutes) and let the normal retry / fallback handle it.
const timed = (env) => ({ signal: AbortSignal.timeout(Number(env.AI_TIMEOUT_MS) || 120_000) });

// An error that carries what the gateway needs to react: the HTTP status, how long to back off and whether the limit is a daily one.
class AiError extends Error {
  constructor(message, { status, retryAfterMs, daily, fatal, detail } = {}) { super(message); Object.assign(this, { status, retryAfterMs, daily, fatal, detail }); }
}

// "1m26.4s", "23s", "350ms" or plain seconds -> milliseconds.
export function parseDuration(v) {
  if (v == null) return null;
  const s = String(v).trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(parseFloat(s) * 1000);
  let ms = 0, found = false;
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)) { found = true; ms += parseFloat(m[1]) * { ms: 1, s: 1000, m: 60000, h: 3600000 }[m[2]]; }
  return found ? Math.round(ms) : null;
}

const untilMidnightUtc = () => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - d.getTime() + 1000; };
// Google's daily request limit starts again at midnight Pacific time (08:00 UTC in winter, 07:00 in summer), not at midnight UTC.
// Waiting for UTC midnight would try again too early, get refused again, and then wait a whole extra day.
/** The day a provider's daily limit is counted in: Google's free quota restarts at midnight Pacific time, everything else at midnight UTC. Mirrors dayFor in _aiQuota.ts. */
export const dayOf = (provider, now = Date.now()) => (/^gemini/.test(provider || '')
  ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now))
  : new Date(now).toISOString().slice(0, 10));
export const untilPacificMidnight = (now = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(now).map(x => [x.type, Number(x.value)]));
  return 86_400_000 - ((p.hour * 60 + p.minute) * 60 + p.second) * 1000 - now.getMilliseconds() + 1000;
};
/** How long until a provider's daily limit starts again. */
export const untilReset = (provider) => (/gemini/i.test(provider || '') ? untilPacificMidnight() : untilMidnightUtc());

async function failure(res, name) {
  const body = await res.text().catch(() => '');
  if (res.status === 429) {
    const daily = /per[ _-]?day|\bTPD\b|\bRPD\b|daily|PerDay/i.test(body);
    const hinted = parseDuration(res.headers.get('retry-after')) ?? parseDuration(/"retryDelay"\s*:\s*"([^"]+)"/.exec(body)?.[1]) ?? parseDuration(res.headers.get('x-ratelimit-reset-requests'));
    return new AiError(`${name} 429${daily ? ' (daily limit)' : ''}`, { status: 429, daily, retryAfterMs: daily ? Math.max(hinted ?? 0, untilReset(name)) : (hinted ?? 60_000), detail: body.replace(/\s+/g, ' ').slice(0, 220) });
  }
  if (res.status >= 500) return new AiError(`${name} ${res.status}`, { status: res.status });
  return new AiError(`${name} ${res.status}: ${body.slice(0, 200)}`, { status: res.status, fatal: true });
}
async function ok(res, name) {
  if (!res.ok) throw await failure(res, name);
  return res.json();
}

// Any OpenAI-compatible host. `extra` adds fields such as reasoning_effort; `report` receives the usage block of the answer.
async function chatCompletions({ base, key, model, prompt, json, env, name, extra, report, learn }) {
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST', ...timed(env),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], ...(json ? { response_format: { type: 'json_object' } } : {}), ...extra }),
  });
  if (learn) learn(res.headers);       // the limits the provider itself reports, even on an error
  const data = await ok(res, name);
  report?.(data?.usage);
  return data?.choices?.[0]?.message?.content;
}

// Our model on Modal starts on demand (a GPU, a few minutes the first time in a while). Wait for it to be ready before the real request.
const warmed = new Map();
async function warmModal(base, env) {
  if ((warmed.get(base) || 0) > Date.now() - 5 * 60_000) return;
  const deadline = Date.now() + (Number(env.AI_MODAL_WARM_MS) || 25 * 60_000);
  for (;;) {
    try { const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(120_000) }); if (r.ok) { warmed.set(base, Date.now()); return; } } catch { /* still starting */ }
    if (Date.now() > deadline) throw new AiError('the Modal model did not start in time', { status: 503 });
    await sleep(10_000);
  }
}

// How long a model thinks before it answers is a dial: scoring a scene against a rubric needs far less thinking than writing one, and a model that
// thinks for 30 seconds to score four scenes makes a script wait minutes. Gemini 3 takes a level (minimal | low | medium | high), Gemini 2.5 a token
// budget; every other model ignores it. A model that refuses the setting is asked again without it, and remembered (see NO_THINKING_DIAL in attempt).
export const THINKING_LEVELS = ['minimal', 'low', 'medium', 'high'];
/** gpt-oss takes an effort (low | medium | high): its reasoning tokens are what fill a daily token budget, so the thinking level maps onto it. No level: the usual medium. */
export const reasoningEffortFor = (level) => (level === 'minimal' || level === 'low' ? 'low' : level === 'high' ? 'high' : 'medium');
const NO_THINKING_DIAL = new Set();
export function thinkingConfigFor(model, level) {
  if (!THINKING_LEVELS.includes(level) || NO_THINKING_DIAL.has(model)) return {};
  if (/^gemini-3/.test(model)) return { thinkingConfig: { thinkingLevel: level } };
  if (/^gemini-2\.5/.test(model)) return { thinkingConfig: { thinkingBudget: { minimal: 0, low: 1024, medium: 4096, high: -1 }[level] } };
  return {};
}
/**
 * The thinking level for a call: the call's own, else AI_THINKING_<ROLE> in the environment, else the role's default. "default" in any of them means "send
 * nothing, the model thinks as it likes" (so a role default can be switched off without a deploy). undefined = the model's own.
 */
export const thinkingFor = (role, env, given) => {
  const pick = [given, env[`AI_THINKING_${String(role).toUpperCase()}`], ROLE_THINKING[role]].find(v => v === 'default' || THINKING_LEVELS.includes(v));
  return pick === 'default' ? undefined : pick;
};
// Scoring scenes against a rubric is the lightest job the engine gives a model, and a thinking reviewer takes 30 seconds and more for four scenes (a script's
// review was 91% of its time). The whole-lesson review (repeats, order, coverage) is left to think as it likes: it moved more when thinking was cut.
// Set AI_THINKING_JUDGE_SCENES=default to put the old behaviour back.
export const ROLE_THINKING = { judge_scenes: 'low' };

// A reviewer that has not answered in this long is given up on and the next model is asked at once, with no retry on the same one: on 2026-12-14 Gemini 3.7 and
// 3.8 Flash needed about 150 seconds to answer "Reply: ok", and the default 120 second wait with four tries could hold a script for minutes on one reviewer.
// AI_TIMEOUT_<ROLE>_MS overrides it. Roles not listed keep the long wait and the retries (a writer that is slow may still be worth waiting for).
export const ROLE_FAST_FAIL_MS = { judge: 45_000, script_strong: 75_000 };
export const fastFailFor = (role, env) => { const v = Number(env[`AI_TIMEOUT_${String(role).toUpperCase()}_MS`] ?? ROLE_FAST_FAIL_MS[role]); return Number.isFinite(v) && v > 0 ? v : 0; };

/**
 * Entries of the same model but different accounts (two Google projects) are tried fewest-calls-today first, so both accounts share the work instead of
 * the first one taking everything until it is limited (the second account made no calls at all in four days). A stable sort: ties keep the configured order.
 */
export function balanceAccounts(route, callsToday) {
  const out = [];
  for (let i = 0; i < route.length;) {
    let j = i; while (j + 1 < route.length && route[j + 1].mkey === route[i].mkey) j++;
    const group = route.slice(i, j + 1);
    out.push(...(group.length > 1 ? group.map((e, k) => ({ e, k, n: callsToday(e) })).sort((a, b) => a.n - b.n || a.k - b.k).map(x => x.e) : group));
    i = j + 1;
  }
  return out;
}

const adapters = {
  async modal({ model, prompt, maxOut, thinking, account }, env) {
    const base = String(account.url).replace(/\/$/, '');
    await warmModal(base, env);
    // the model's window is 32k tokens: the reply (which includes its thinking) gets what the prompt leaves
    const room = 32768 - Math.ceil(prompt.length / 3) - 300;
    const max_tokens = Math.max(2000, Math.min(room, (maxOut || 8000) + 8000, 26000));
    const res = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST', signal: AbortSignal.timeout(Number(env.AI_MODAL_TIMEOUT_MS) || 15 * 60_000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${account.key}` },
      body: JSON.stringify({ model: 'llm', max_tokens, temperature: 0.6, messages: [{ role: 'system', content: `Reasoning: ${env.MODAL_LLM_REASONING || (thinking === 'minimal' || thinking === 'low' ? 'low' : 'medium')}` }, { role: 'user', content: prompt }] }),
    });
    return (await ok(res, 'modal'))?.choices?.[0]?.message?.content;
  },
  async gemini({ model, prompt, json, thinking, account, report }, env) {
    const base = env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta';
    // Gemma on the Gemini API answers in 4 to 25 seconds, and sometimes not at all: a short limit, so a stuck call moves to the next model quickly
    const res = await fetch(`${base}/models/${model}:generateContent`, {
      method: 'POST', ...(/^gemma/.test(model) ? { signal: AbortSignal.timeout(Number(env.AI_GEMMA_TIMEOUT_MS) || 40_000) } : timed(env)),
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': account.key },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { ...(json && !/^gemma/.test(model) ? { response_mime_type: 'application/json' } : {}), ...thinkingConfigFor(model, thinking) } }),   // Gemma has no JSON mode: its JSON is checked by the engine
    });
    const data = await ok(res, 'gemini');
    const um = data?.usageMetadata;
    if (um) report?.({ prompt_tokens: um.promptTokenCount, completion_tokens: (um.candidatesTokenCount || 0) + (um.thoughtsTokenCount || 0), prompt_tokens_details: { cached_tokens: um.cachedContentTokenCount || 0 } });
    return data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('');
  },
  async anthropic({ model, prompt, account }, env) {
    const base = env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com';
    const res = await fetch(`${base}/v1/messages`, {
      method: 'POST', ...timed(env),
      headers: { 'Content-Type': 'application/json', 'x-api-key': account.key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: 8192, messages: [{ role: 'user', content: prompt }] }),
    });
    const data = await ok(res, 'anthropic');
    return data?.content?.map(b => b.text || '').join('');
  },
  openai: ({ model, prompt, json, account, report }, env) => chatCompletions({ base: env.OPENAI_BASE_URL || 'https://api.openai.com/v1', key: account.key, model, prompt, json, env, name: 'openai', report }),
  // gpt-oss models think before they answer; the effort is a quality/cost dial (GROQ_REASONING: low | medium | high). Groq's JSON mode rejects replies
  // with a 400 ("Failed to validate JSON") that a plain reply would have survived, so for gpt-oss the engine's own JSON check is used instead.
  groq: ({ model, prompt, json, thinking, account, report, learn }, env) => chatCompletions({ base: env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1', key: account.key, model, prompt, json: json && !/gpt-oss/.test(model), env, name: 'groq', report, learn, extra: /gpt-oss/.test(model) ? { reasoning_effort: env.GROQ_REASONING || reasoningEffortFor(thinking) } : undefined }),
  mistral: ({ model, prompt, json, account, report }, env) => chatCompletions({ base: env.MISTRAL_BASE_URL || 'https://api.mistral.ai/v1', key: account.key, model, prompt, json, env, name: 'mistral', report }),
  // Meta Model API (Muse Ember, Standard mode: not used for training). Without a reasoning_effort it thinks at "max" and burns hidden
  // tokens, so one is always sent. No response_format: its JSON mode is json_schema only, and the engine already validates the reply.
  meta: ({ model, prompt, account, report }, env) => chatCompletions({ base: env.META_BASE_URL || 'https://api.meta.ai/v1', key: account.key, model, prompt, json: false, env, name: 'meta', report, extra: { reasoning_effort: env.META_REASONING || 'medium' } }),
  // NVIDIA API Catalog (build.nvidia.com): TRIAL ONLY by its terms (testing and evaluation, never production; NVIDIA may use the content to improve its models). Used for benchmarks only:
  // the catalog marks it trialOnly so AI_SCRIPT=auto never picks it. Its default is a streamed reply, so streaming is switched off.
  nvidia: ({ model, prompt, account, report }, env) => chatCompletions({ base: env.NVIDIA_BASE_URL || 'https://integrate.api.nvidia.com/v1', key: account.key, model, prompt, json: false, env, name: 'nvidia', report, extra: { stream: false, max_tokens: 16000, reasoning_effort: env.NVIDIA_REASONING || 'low' } }),
  // DeepInfra serves the same open gpt-oss-120b weights, cheaply but slowly (a safety net, not the first choice).
  deepinfra: ({ model, prompt, account, report }, env) => chatCompletions({ base: env.DEEPINFRA_BASE_URL || 'https://api.deepinfra.com/v1/openai', key: account.key, model, prompt, json: false, env, name: 'deepinfra', report }),
  async cloudflare({ model, prompt, json, maxOut, account, report }, env) {
    const base = env.CF_API_BASE || 'https://api.cloudflare.com/client/v4';
    // gpt-oss thinks before it answers and the thinking counts against max_tokens; it replies in the chat.completion shape, and its JSON is
    // checked by the engine instead of a response_format.
    const oss = /gpt-oss|glm-|deepseek|qwen3|inkling|nemotron/i.test(model);     // models that think first: more room for the reply, and no response_format
    const res = await fetch(`${base}/accounts/${account.id}/ai/run/${model}`, {
      method: 'POST', ...timed(env),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${account.token}` },
      body: JSON.stringify({ messages: [{ role: 'user', content: prompt }], max_tokens: oss ? Math.min(16000, (maxOut || 4000) + 6000) : 4096, ...(json && !oss ? { response_format: { type: 'json_object' } } : {}) }),
    });
    const data = await ok(res, 'cloudflare');
    report?.(data?.result?.usage);
    const out = data?.result?.choices?.[0]?.message?.content ?? data?.result?.response;
    // In JSON mode Workers AI may hand back an already-parsed object instead of text.
    return out !== null && typeof out === 'object' ? JSON.stringify(out) : out;
  },
};

export const stripFences = (t) => t.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---- pacing: what each provider+model has used, in this process ----
const usage = new Map();
const slot = (e) => { const k = e.key; if (!usage.has(k)) usage.set(k, { starts: [], tokens: [], day: '', dayCount: 0, dayTokens: 0, cooldownUntil: 0, cooldownReason: '', active: 0, tokensIn: 0, tokensCached: 0, tokensOut: 0, listUsd: 0, learned: null }); return usage.get(k); };
/** The usage record of one account (for tests and the status report). */
export const usageOf = slot;
// The neurons a Cloudflare ACCOUNT has used today, over all its models (the daily allowance belongs to the account, not to a model).
const neurons = new Map();      // "cloudflare#2" -> { day, used }
const neuronKey = (e) => `${e.provider}#${e.account?.n ?? 1}:neurons`;
const neuronSlot = (e, now = Date.now()) => {
  const k = neuronKey(e), today = dayOf(e.provider, now);
  let s = neurons.get(k);
  if (!s || s.day !== today) { s = { day: today, used: 0 }; neurons.set(k, s); }
  return s;
};
export const neuronsUsedOf = (e, now) => neuronSlot(e, now).used;
export const resetAiState = () => { usage.clear(); breakers.clear(); neurons.clear(); };

// ---------------------------------------------------------------- the circuit breaker
// A model that has just failed three calls in a row (a timeout, a 5xx, an answer that is not JSON) is left alone for a few minutes instead of being tried again by
// every call that follows, each waiting for its own failure; after that one call is let through, and a success closes the breaker. Counted per MODEL, not per
// account: a "high demand" 503 is the same on every key. A 429 is not a failure (it has its own cooldown).
const breakers = new Map();      // model key -> { streak, until }
const breakerAfter = (env) => Number(env?.AI_BREAKER_AFTER) || 3;
const breakerMs = (env) => Number(env?.AI_BREAKER_MS) || 5 * 60_000;
export function noteFailure(mkey, env = process.env, now = Date.now()) {
  const b = breakers.get(mkey) || { streak: 0, until: 0 };
  b.streak++;
  if (b.streak >= breakerAfter(env)) b.until = now + breakerMs(env);
  breakers.set(mkey, b);
}
export const noteSuccess = (mkey) => { breakers.delete(mkey); };
export const breakerOpen = (mkey, now = Date.now()) => (breakers.get(mkey)?.until || 0) > now;
export const breakerState = (mkey) => breakers.get(mkey) || { streak: 0, until: 0 };

/** The limits a provider reports in its response headers (Groq: x-ratelimit-limit-tokens per minute, x-ratelimit-limit-requests per day).
 *  These replace our defaults, kept a little under the real limit, so a plan change (free -> Developer) is noticed without a setting. */
function learnFrom(entry, headers) {
  if (!headers?.get) return;
  const num = (n) => { const v = Number(headers.get(n)); return Number.isFinite(v) && v > 0 ? v : null; };
  const tpm = num('x-ratelimit-limit-tokens'), rpd = num('x-ratelimit-limit-requests'), s = slot(entry);
  if (!tpm && !rpd) return;
  s.learned = { limits: { ...(tpm ? { tpm: Math.floor(tpm * 0.9) } : {}), ...(rpd ? { rpd: Math.floor(rpd * 0.9) } : {}) }, remainingTokens: num('x-ratelimit-remaining-tokens'), remainingRequests: num('x-ratelimit-remaining-requests'), at: Date.now() };
}

/** Adds what a finished call really used (the provider's own count) to its account, with its list price. */
function addUsage(entry, u) {
  if (!u) return;
  const s = slot(entry), input = Number(u.prompt_tokens) || 0, cached = Number(u.prompt_tokens_details?.cached_tokens) || 0, out = Number(u.completion_tokens) || 0;
  s.tokensIn += input; s.tokensCached += cached; s.tokensOut += out;
  const p = PRICES[entry.mkey];
  if (p) s.listUsd += ((input - cached) * p[0] + cached * p[2] + out * p[1]) / 1e6;
}

function explicitLimits(provider, env) {
  try { return env.AI_LIMITS ? JSON.parse(env.AI_LIMITS)[provider] || {} : {}; } catch { return {}; }   // a malformed override is ignored
}
// Limits that belong to one MODEL of a provider (read from the Gemini AI Studio rate-limit page for our project on 2026-11-29, kept a little under).
// Gemini limits are per project, so each Google account's project has its own.
export const MODEL_LIMITS = {
  'gemini:gemini-3.5-flash-lite': { rpm: 13, rpd: 480, tpm: 225000, concurrency: 3 },
  'gemini:gemini-3.1-flash-lite': { rpm: 13, rpd: 480, tpm: 225000, concurrency: 3 },
  'gemini:gemma-4-31b-it': { rpm: 25, rpd: 13000, tpm: 14000, concurrency: 2 },      // open Gemma models on the Gemini API: many requests, a small token limit
  'gemini:gemma-4-26b-a4b-it': { rpm: 25, rpd: 13000, tpm: 14000, concurrency: 2 },
  'gemini:gemini-2.5-flash-lite': { rpm: 8, rpd: 18, tpm: 225000, concurrency: 2 },
  'gemini:gemini-3.8-flash': { rpm: 4, rpd: 18, tpm: 225000, concurrency: 1 },
  // the other Flash models are limited like 3.6 and 3.8 (about 5 a minute, 20 a day per project; read from the AI Studio rate-limit page on 2026-12-13): they are the reviewer pool
  'gemini:gemini-3.5-flash': { rpm: 4, rpd: 18, tpm: 225000, concurrency: 1 },
  'gemini:gemini-3.7-flash': { rpm: 4, rpd: 18, tpm: 225000, concurrency: 1 },
  'gemini:gemini-3-flash-preview': { rpm: 4, rpd: 18, tpm: 225000, concurrency: 1 },
  'gemini:gemini-3.6-flash': { rpm: 4, rpd: 18, tpm: 225000, concurrency: 1 },
  'gemini:gemini-2.5-flash': { rpm: 4, rpd: 18, tpm: 225000, concurrency: 1 },
};
export function limitsFor(provider, env, model) {
  const plan = provider === 'groq' && /^dev/i.test(env.GROQ_PLAN || '') ? GROQ_DEVELOPER : DEFAULT_LIMITS[provider];
  return { ...plan, ...(MODEL_LIMITS[`${provider}:${model}`] || {}), ...explicitLimits(provider, env) };
}
const windowMs = (env) => Number(env.AI_WINDOW_MS) || 60_000;
// Rough size of a call: the prompt, plus the reply we expect (about as long as the prompt for a review, 2-3k for a lesson).
export const estimateTokens = (prompt, maxOut) => Math.ceil(prompt.length / 4) + (maxOut ?? Math.min(4000, Math.max(1800, Math.ceil(prompt.length / 6))));

/** Brings in what other workers have used today and any cooldown they recorded, so this worker does not repeat their mistakes. */
async function foldInShared(route, env, now) {
  const shared = sharedQuota(env);
  if (!shared) return;
  const accounts = new Map(route.filter(e => e.provider === 'cloudflare').map(e => [neuronKey(e), e]));
  const keys = [...route.map(e => e.key), ...accounts.keys()];
  const state = await shared.hydrate(keys);
  for (const [k, e] of accounts) { const n = neuronSlot(e, now); n.used = Math.max(n.used, state[k]?.tokens || 0); }
  for (const e of route) {
    const today = dayOf(e.provider, now);
    const u = slot(e), st = state[e.key];
    if (!st) continue;
    if (u.day !== today) { u.day = today; u.dayCount = 0; u.dayTokens = 0; }
    u.dayCount = Math.max(u.dayCount, st.calls);
    u.dayTokens = Math.max(u.dayTokens, st.tokens || 0);
    if (st.cooldownUntil > u.cooldownUntil) { u.cooldownUntil = st.cooldownUntil; u.cooldownReason = st.reason || 'cooling (another worker)'; }
  }
}

/** Can this entry take the call right now? Returns { ok } or { ok:false, waitMs } (wait this long) or { ok:false, skip } (never, for this call). */
export function readiness(entry, est, env, now, estN) {
  const u = slot(entry), win = windowMs(env);
  const lim = { ...limitsFor(entry.provider, env, entry.model), ...(u.learned?.limits || {}), ...explicitLimits(entry.provider, env) };   // defaults, then what the provider reported, then an explicit AI_LIMITS
  const cap = capFor(entry);                                                       // a daily cap set in the engine console, lower than the provider's own
  if (cap) lim.rpd = Math.min(lim.rpd || Infinity, cap);
  const today = dayOf(entry.provider, now);
  if (u.day !== today) { u.day = today; u.dayCount = 0; u.dayTokens = 0; }
  if (u.cooldownUntil > now) return { ok: false, waitMs: u.cooldownUntil - now, why: u.cooldownReason };
  if (breakerOpen(entry.mkey, now)) return { ok: false, skip: true, why: 'left alone for a few minutes after repeated failures' };
  if (lim.tpm && est > lim.tpm) return { ok: false, skip: true, why: `needs about ${est} tokens, over its ${lim.tpm} a minute` };
  if (lim.rpd && u.dayCount >= lim.rpd) return { ok: false, waitMs: untilReset(entry.provider), why: 'daily request limit reached' };
  if (lim.tpd && u.dayTokens + est > lim.tpd) return { ok: false, waitMs: untilReset(entry.provider), why: 'daily token limit reached' };
  if (estN !== undefined && entry.provider === 'cloudflare') {          // the account's free neurons for today, shared by its models
    const budget = neuronBudget(env);
    if (budget) {
      if (estN > budget) return { ok: false, skip: true, why: `needs about ${estN} neurons, over the ${budget} a day` };
      if (neuronSlot(entry, now).used + estN > budget) return { ok: false, waitMs: untilReset(entry.provider), why: 'daily neuron budget used' };
    }
  }
  u.starts = u.starts.filter(t => now - t < win);
  u.tokens = u.tokens.filter(t => now - t[0] < win);
  if (lim.rpm && u.starts.length >= lim.rpm) return { ok: false, waitMs: u.starts[0] + win - now + 1, why: 'requests per minute' };
  if (lim.tpm) {
    let used = u.tokens.reduce((n, t) => n + t[1], 0);
    if (used + est > lim.tpm) {
      for (const t of u.tokens) { used -= t[1]; if (used + est <= lim.tpm) return { ok: false, waitMs: t[0] + win - now + 1, why: 'tokens per minute' }; }
      return { ok: false, waitMs: win, why: 'tokens per minute' };
    }
  }
  if (lim.concurrency && u.active >= lim.concurrency) return { ok: false, waitMs: 250, why: 'busy' };
  return { ok: true };
}

// One reserved call: 5xx and timeouts are retried with backoff on the same provider; a 429 is not (it cools the provider).
async function attempt(entry, args, env, est, retries, estN) {
  const u = slot(entry), now = Date.now();
  u.starts.push(now); u.tokens.push([now, est]); u.dayCount++; u.dayTokens += est; u.active++;
  const shared = sharedQuota(env), sharedKey = entry.key;
  shared?.record(sharedKey, est);
  // a Cloudflare call reserves its expected neurons now (so calls running together cannot overspend) and is corrected to the real use when the answer reports it
  const acct = estN !== undefined ? neuronSlot(entry, now) : null;
  let reported = null, settled = false;
  if (acct) acct.used += estN;
  const settle = (final) => { if (!acct || settled) return; settled = true; acct.used += final - estN; shared?.record(neuronKey(entry), final); };
  let last;
  try {
    for (let n = 0; n < retries; n++) {
      try {
        const text = await adapters[entry.provider]({ ...args, model: entry.model, account: entry.account, report: (usageBlock) => { addUsage(entry, usageBlock); if (usageBlock) reported = neuronsFor(entry.model, Number(usageBlock.prompt_tokens) || 0, Number(usageBlock.completion_tokens) || 0); }, learn: (h) => learnFrom(entry, h) }, env);
        if (!text) throw new AiError(`${entry.provider} returned no text`);
        settle(reported ?? estN);
        return text;
      } catch (e) {
        // a model that does not take the thinking setting is asked again without it, once, and remembered
        if (args.thinking && e.status === 400 && /think/i.test(String(e.message)) && Object.keys(thinkingConfigFor(entry.model, args.thinking)).length) { NO_THINKING_DIAL.add(entry.model); n--; continue; }
        last = e;
        if (e.fatal || e.status === 429) break;
        if (args.fastFail && (e.name === 'TimeoutError' || /aborted|timed? ?out/i.test(String(e.message)))) break;       // too slow: the next model gets the call, not another try here
        if (n < retries - 1) await sleep((env.AI_RETRY_BASE_MS ? Number(env.AI_RETRY_BASE_MS) : 2000) * 2 ** n);
      }
    }
  } finally { u.active--; }
  if (acct && last?.status === 429 && last.daily) {          // Cloudflare says the account's day is used: every model of it stops until the reset
    const budget = neuronBudget(env) || CF_FREE_NEURONS, gap = Math.max(0, budget - acct.used);
    acct.used = Math.max(acct.used, budget); settled = true;
    if (gap) shared?.record(neuronKey(entry), gap);
  } else settle(estN);          // a call that failed may still have been billed: its estimate stays counted
  if (last?.status === 429) {
    u.cooldownUntil = Date.now() + (last.retryAfterMs ?? 60_000); u.cooldownReason = last.daily ? 'daily limit (provider)' : 'rate limited (provider)';
    shared?.cool(sharedKey, u.cooldownUntil, u.cooldownReason);
    console.error(`[ai] ${entry.key} is rate limited, cooling for ${Math.round((last.retryAfterMs ?? 60_000) / 1000)}s${last.daily ? ' (daily)' : ''}: ${last.detail || ''}`);
  }
  throw last;
}

// `estOut`: how many tokens the answer is EXPECTED to take, for the budgets (a day's tokens, a minute's tokens). It defaults to maxOut, the most the answer may take, which
// for a short JSON answer is several times too many and used up a third of Groq's daily allowance on paper.
export async function complete(role, prompt, { json = false, env = process.env, maxOut, estOut, thinking } = {}) {
  await refreshRegistry(env);
  const all = routeFor(role, env);
  const route = Object.assign(all.filter(e => !isOff(e)), { auto: all.auto });       // accounts switched off in the engine console are not used
  if (!all.length) throw new Error(`No configured AI provider for role "${role}" — check AI_${role.toUpperCase()} and the matching API key`);
  if (!route.length) throw new Error(`Every AI account for role "${role}" is switched off in the engine console`);
  const think = thinkingFor(role, env, thinking);
  const fastFail = fastFailFor(role, env), callEnv = fastFail ? { ...env, AI_TIMEOUT_MS: String(fastFail) } : env;      // adapters read their wait from AI_TIMEOUT_MS
  const est = estimateTokens(prompt, estOut ?? maxOut), estIn = Math.ceil(prompt.length / 4), estNOf = (e) => (e.provider === 'cloudflare' ? neuronsFor(e.model, estIn, est - estIn) : undefined), maxWait = Number(env.AI_MAX_WAIT_MS ?? 300_000), started = Date.now();
  const errors = [], failed = new Set(), hard = new Set();      // hard: a model that really failed for this call (not just one that cannot take it right now)

  for (;;) {
    const now = Date.now();
    let soonest = Infinity, soonestWhy = '';
    await foldInShared(route, env, now);
    // an "auto" route is re-ranked on every pass: what has room right now goes first, in the catalog's order (a stable sort)
    const order = route.auto ? [...route].sort((a, b) => Number(!readiness(a, est, env, now, estNOf(a)).ok) - Number(!readiness(b, est, env, now, estNOf(b)).ok)) : balanceAccounts(route, (e) => (e.provider === 'cloudflare' ? neuronSlot(e, now).used : slot(e).dayCount || 0));
    for (const entry of order) {
      const key = entry.key;
      if (failed.has(entry.mkey)) continue;     // a real failure of this model for this call: its other accounts would fail the same way
      const r = readiness(entry, est, env, now, estNOf(entry));
      if (r.skip) { errors.push(`${key} — ${r.why}`); failed.add(entry.mkey); continue; }
      if (!r.ok) { if (r.waitMs < soonest) { soonest = r.waitMs; soonestWhy = `${key}: ${r.why}`; } continue; }
      const t0 = Date.now();
      try {
        let text = await attempt(entry, { prompt, json, maxOut, thinking: think, fastFail: fastFail > 0 }, callEnv, est, 4, estNOf(entry));
        if (json) {
          text = stripFences(text); // providers without a JSON mode wrap output in ```json fences
          try { JSON.parse(text); } catch { throw new AiError('invalid JSON'); }
        }
        noteSuccess(entry.mkey);
        record({ role, provider: entry.provider, model: entry.model, ms: Date.now() - t0, inChars: prompt.length, outChars: String(text || '').length, ok: true });
        return { text, provider: entry.provider, model: entry.model, account: entry.account.n };
      } catch (e) {
        record({ role, provider: entry.provider, model: entry.model, ms: Date.now() - t0, inChars: prompt.length, outChars: 0, ok: false, status: e.status });
        errors.push(`${key} — ${e.message}`);
        if (e.status === 429) continue; // cooled; the loop picks another or waits
        console.error(`[ai] ${key} failed for this call: ${String(e.message).slice(0, 240)}`);
        noteFailure(entry.mkey, env);
        failed.add(entry.mkey); hard.add(entry.mkey); // a real failure for this call: do not try this model again for it
      }
    }
    const live = route.filter(e => !failed.has(e.mkey));
    if (!live.length) throw new Error(`All providers failed for "${role}": ${errors.join('; ')}`);
    // Everything left is cooling or at its limit: wait for the earliest, or give up (a job can pause and come back).
    if (soonest === Infinity) continue; // someone became ready during the pass
    if (Date.now() - started + soonest > maxWait) {
      // Some providers failed for THIS call and the rest are rate limited: that is a failed call, not "out of capacity".
      // Only when every provider is limited is the whole role exhausted (and a job may pause until retryAt).
      if (hard.size) throw new Error(`All usable providers failed for "${role}": ${errors.join('; ')}; the rest are limited (${soonestWhy})`);
      const err = new Error(`AI capacity for "${role}" is used up for now (${soonestWhy}); next slot in about ${Math.ceil(soonest / 60000)} min`);
      err.code = 'AI_EXHAUSTED'; err.retryAt = new Date(Date.now() + soonest).toISOString();
      throw err;
    }
    await sleep(Math.min(soonest, 5000));
  }
}

/** What each provider has used this session; for logs and a future Studio panel. */
export function quotaSnapshot(env = process.env) {
  const now = Date.now(), win = windowMs(env), out = {};
  for (const [k, u] of usage) out[k] = { callsLastMinute: u.starts.filter(t => now - t < win).length, tokensLastMinute: u.tokens.filter(t => now - t[0] < win).reduce((n, t) => n + t[1], 0), callsToday: u.dayCount, coolingForMs: Math.max(0, u.cooldownUntil - now), reason: u.cooldownReason, tokensIn: u.tokensIn, tokensCached: u.tokensCached, tokensOut: u.tokensOut, listPriceUsd: Math.round(u.listUsd * 10000) / 10000 };
  return out;
}

/** A tiny live call to one account (about 100 tokens): is the key good, how fast is it, and what limits does the provider report? */
export async function probeEntry(entry, env = process.env) {
  const t = Date.now();
  try {
    const text = await adapters[entry.provider]({ model: entry.model, prompt: 'Reply with exactly: ok', json: false, maxOut: 200, account: entry.account, report: (u) => addUsage(entry, u), learn: (h) => learnFrom(entry, h) }, env);
    return { ok: !!text, ms: Date.now() - t, reply: String(text || '').trim().slice(0, 20) };
  } catch (e) { return { ok: false, ms: Date.now() - t, error: String(e.message).slice(0, 160), status: e.status }; }
}

/** What an entry has used or learned so far in this process (for the status report). */
export const stateOf = (entry) => { const u = slot(entry); return { neuronsToday: entry.provider === 'cloudflare' ? neuronSlot(entry).used : undefined, neuronBudget: entry.provider === 'cloudflare' ? neuronBudget() : undefined, calls: u.dayCount, tokensIn: u.tokensIn, tokensOut: u.tokensOut, listUsd: u.listUsd, cooldownUntil: u.cooldownUntil, cooldownReason: u.cooldownReason, learned: u.learned }; };

export const generateText = async (prompt, role = 'draft') =>(await complete(role, prompt)).text;
export const generateJson = async (prompt, role = 'draft') => JSON.parse((await complete(role, prompt, { json: true })).text);
export const reviewEnabled = (env = process.env) => routeFor('review', env).length > 0;

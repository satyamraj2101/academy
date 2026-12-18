// What we know about every AI resource, and the rule for choosing among them. Pure data and sorting: no network, no secrets.
//
// A resource may be used for scripts ("auto" routing) only when it has a PASSING verdict from the benchmark (scripts/provider-bench.mjs --record,
// stored in config/provider-verdicts.json). A candidate that was never benchmarked, or failed a gate, is not used by "auto"; an explicit route
// (AI_SCRIPT="provider:model,...") still works for tests and emergencies.
//   AI_SCRIPT=auto                 use the catalog and verdicts (below)
//   AI_POLICY=free-first           (default) free tiers first, then paid, then our own GPU; inside a class the better benchmark result first
//            quality-first         the best benchmark result first, whatever it costs
//            cheapest              the lowest estimated cost per lesson first
//   AI_ALLOW_UNVERIFIED=1          also use resources that have no verdict yet
//   AI_ALLOW_TRAINING_TIER=no      never send lesson text to a tier where the vendor may train on it or have people read it
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERDICT_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'config', 'provider-verdicts.json');

// cost: 'free' (a free tier), 'paid' (pay per token), 'own' (a GPU we rent by the second: the dearest). trains: the vendor may use the content to
// improve its products or let people read it (true for Google's free tier). oneAccount: its policy limits a team to one account (none of the listed providers now).
export const CATALOG = [
  { provider: 'cloudflare', model: '@cf/openai/gpt-oss-120b', roles: ['script'], cost: 'free', trains: false, note: 'free up to 10,000 "neurons" a day for the whole Cloudflare account (shared with pictures and speech checks); same open weights as Groq and Meta' },
  { provider: 'gemini', model: 'gemini-3.5-flash-lite', roles: ['script'], cost: 'free', trains: true, note: 'free tier per project: 15 requests/min, 250K tokens/min, 500/day; Google may use free-tier content and people may read it' },
  { provider: 'gemini', model: 'gemini-3.1-flash-lite', roles: ['script'], cost: 'free', trains: true, note: 'same free limits as 3.5 Flash Lite' },
  { provider: 'gemini', model: 'gemma-4-31b-it', roles: ['script'], cost: 'free', trains: true, note: 'open Gemma 4 on the Gemini API: 25 requests/min, 14.4K requests/day but only 16K tokens/min per project; same Google free-tier data terms' },
  { provider: 'gemini', model: 'gemma-4-26b-a4b-it', roles: ['script'], cost: 'free', trains: true, note: 'smaller, faster Gemma 4 (4B active); same limits and terms' },
  { provider: 'nvidia', model: 'moonshotai/kimi-k3.1-pro', roles: ['script'], cost: 'free', trains: true, trialOnly: true, note: 'NVIDIA API Catalog trial: testing and evaluation ONLY (its terms forbid production use), NVIDIA may use content to improve its models; credits limited, amount not stated. Benchmarks only.' },
  { provider: 'groq', model: 'openai/gpt-oss-120b', roles: ['script'], cost: 'free', trains: false, oneAccount: false, note: 'free plan 8K tokens/min and 200K/day per account; several accounts are allowed (confirmed with Groq); the Developer plan (pay per token) lifts the limits' },
  { provider: 'meta', model: 'muse-ember-1.0', roles: ['script'], cost: 'paid', trains: false, note: 'no free tier (a payment method is needed); $0.10 in / $0.50 out per million tokens; 3,000 requests/min' },
  { provider: 'deepinfra', model: 'openai/gpt-oss-120b', roles: ['script'], cost: 'paid', trains: false, note: 'cheapest per token, slow' },
  { provider: 'modal', model: 'llm', roles: ['script'], cost: 'own', trains: false, note: 'our own gpt-oss-120b on an H200: about $4.50 an hour of GPU, the dearest' },
];

const COST_ORDER = { free: 0, paid: 1, own: 2 };
export const catalogEntry = (provider, model) => CATALOG.find(c => c.provider === provider && c.model === model) || null;

export function loadVerdicts(file = VERDICT_FILE) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; }
}

/** The usable resources for a role, best first, as [{ provider, model }]. `configured(provider)` says whether a key exists. */
export function autoRoute(role, env = process.env, { configured = () => true, verdicts = loadVerdicts(env.AI_VERDICTS_FILE || VERDICT_FILE) } = {}) {
  const policy = env.AI_POLICY || 'free-first', unverified = /^(1|yes|true)$/i.test(env.AI_ALLOW_UNVERIFIED || ''), noTraining = /^(no|0|false)$/i.test(env.AI_ALLOW_TRAINING_TIER || '');
  const rows = CATALOG.filter(c => c.roles.includes(role) && configured(c.provider) && !(noTraining && c.trains))
    .filter(c => !c.trialOnly)       // a trial-only resource is never used for real work, whatever its benchmark says (its licence forbids production use)
    .map(c => ({ ...c, verdict: verdicts[`${c.provider}:${c.model}`] || null }))
    .filter(c => c.verdict ? c.verdict.passes === true : unverified);
  const q = (c) => c.verdict ? -(c.verdict.passWithinTries ?? 0) : 0, usd = (c) => c.verdict?.lessonUsd ?? 99, secs = (c) => c.verdict?.p50Seconds ?? 999;
  rows.sort(policy === 'quality-first' ? (a, b) => q(a) - q(b) || (COST_ORDER[a.cost] - COST_ORDER[b.cost]) || usd(a) - usd(b)
    : policy === 'cheapest' ? (a, b) => usd(a) - usd(b) || q(a) - q(b)
      : (a, b) => (COST_ORDER[a.cost] - COST_ORDER[b.cost]) || q(a) - q(b) || usd(a) - usd(b) || secs(a) - secs(b));
  return rows.map(({ provider, model }) => ({ provider, model }));
}

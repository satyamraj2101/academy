// "Check everything": the worker looks at itself and tells the Academy what it found, so the console shows the truth instead of a guess.
// For each provider it lists which key variables are present (names only, never a value), the route of every role, the limits, and
// the result of one tiny live request per account. A rented GPU model is never probed (a request would start it and cost money).
import os from 'node:os';
import { accountsFor, routeFor, limitsFor, probeEntry, stateOf } from './ai.mjs';
import { isOff, refreshRegistry, vaultNames } from './engine-registry.mjs';
import { api } from './api.mjs';

const ROLES = ['script', 'script_strong', 'judge', 'judge_paid', 'panel', 'analyze', 'outline', 'study_aids', 'fast', 'small'];
const PROVIDERS = { gemini: n => [`GEMINI_API_KEY${n}`], cloudflare: n => [`CF_ACCOUNT_ID${n}`, `CF_API_TOKEN${n}`], groq: n => [`GROQ_API_KEY${n}`], meta: n => [`META_API_KEY${n}`], deepinfra: n => [`DEEPINFRA_API_KEY${n}`], mistral: n => [`MISTRAL_API_KEY${n}`], nvidia: n => [`NVIDIA_API_KEY${n}`], modal: n => [`MODAL_LLM_URL${n}`, `MODAL_LLM_KEY${n}`] };
const NO_PROBE = new Set(['modal', 'nvidia']);

/** Which key variables the worker holds, by provider and slot (true or false, never the value). */
export function presence(env = process.env) {
  const out = [];
  for (const [provider, vars] of Object.entries(PROVIDERS)) {
    for (let slot = 1; slot <= 9; slot++) {
      const names = vars(slot === 1 ? '' : `_${slot}`);
      const present = names.every(n => !!env[n]);
      if (present || slot === 1) out.push({ provider, slot, vars: names, present, source: present && vaultNames().has(names[0]) ? 'vault' : 'secret' });
    }
  }
  return out;
}

/** The snapshot to send. `probe(entry)` is a live test of one account; it is skipped when `probe` is null. */
export async function buildSnapshot(env = process.env, { probe = probeEntry, workerId = `${os.hostname()}` } = {}) {
  const routes = {}, entries = new Map();
  for (const role of ROLES) {
    const route = routeFor(role, env);
    routes[role] = route.map(e => e.key);
    for (const e of route) {
      const cur = entries.get(e.key) || { entry: e, roles: [] };
      cur.roles.push(role); entries.set(e.key, cur);
    }
  }
  // one live request per account (not per model), then the same answer for that account's other models
  const results = new Map();
  if (probe) {
    for (const { entry } of entries.values()) {
      const acct = `${entry.provider}#${entry.account.n}`;
      if (results.has(acct) || NO_PROBE.has(entry.provider) || isOff(entry)) continue;
      results.set(acct, await probe(entry, env));
    }
  }
  const list = [...entries.values()].map(({ entry, roles }) => {
    const r = results.get(`${entry.provider}#${entry.account.n}`), st = stateOf(entry), lim = limitsFor(entry.provider, env, entry.model);
    return {
      key: entry.key, provider: entry.provider, slot: entry.account.n, model: entry.model, roles, configured: true,
      ok: r ? !!r.ok : null, ms: r ? r.ms : null, error: r && !r.ok ? (r.error || 'no answer') : null,
      limits: Object.fromEntries(['rpm', 'rpd', 'tpm', 'concurrency'].filter(k => lim?.[k]).map(k => [k, lim[k]])),
      callsToday: st.calls, neuronsToday: st.neuronsToday, neuronBudget: st.neuronBudget, cooldownUntil: st.cooldownUntil > Date.now() ? new Date(st.cooldownUntil).toISOString() : null, reason: st.cooldownReason || '',
    };
  });
  return { reportedAt: new Date().toISOString(), workerId, accounts: presence(env), entries: list, routes };
}

/** The job: look, probe, report. */
export async function runEngineCheck(job, report, deps = {}) {
  const { call = api, build = buildSnapshot } = deps;
  report.setStep('Fetching the keys stored in the console');
  await refreshRegistry(process.env, fetch, { force: true });
  report.setStep('Looking at the accounts this worker holds');
  const snapshot = await build(process.env, { probe: deps.probe === null ? null : (deps.probe || probeEntry) });
  report.setStep('Reporting what was found');
  await call('/academy/ai-engine', { method: 'POST', body: { action: 'report', snapshot } });
  const ok = snapshot.entries.filter(e => e.ok === true).length, bad = snapshot.entries.filter(e => e.ok === false).length;
  return { checked: snapshot.entries.length, working: ok, failing: bad, accountsPresent: snapshot.accounts.filter(a => a.present).length };
}
export { accountsFor };

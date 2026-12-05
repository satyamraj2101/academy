// The resource orchestrator's report: every AI resource we know (catalog.mjs), whether it is connected, which plan and limits it really has,
// what has been used, whether it is cooling down, what the benchmark said, and whether it has room for a call of a given size right now.
import { CATALOG, VERDICT_FILE, loadVerdicts, autoRoute } from './catalog.mjs';
import { accountsFor, entriesFor, limitsFor, readiness, probeEntry, stateOf, isConfigured } from './ai.mjs';
import { sharedQuota } from './shared-quota.mjs';

const providersWithCost = new Set(['modal']);      // a probe would start a rented GPU: never probed

/** Rows for every catalog resource of a role: one per connected account, or one "not connected" row. `est` is the call size in tokens. */
export async function resourceStatus(env = process.env, { role = 'script', probe = false, est = 6000 } = {}) {
  const verdicts = loadVerdicts(env.AI_VERDICTS_FILE || VERDICT_FILE), shared = sharedQuota(env), now = Date.now(), rows = [];
  const items = CATALOG.filter(c => c.roles.includes(role));
  const all = items.flatMap(c => entriesFor(c.provider, c.model, env));
  const sharedState = shared && all.length ? await shared.hydrate(all.map(e => e.key)).catch(() => ({})) : {};
  for (const c of items) {
    const entries = entriesFor(c.provider, c.model, env), verdict = verdicts[`${c.provider}:${c.model}`] || null;
    const base = { provider: c.provider, model: c.model, cost: c.cost, trains: c.trains, oneAccount: !!c.oneAccount, note: c.note, verdict };
    if (!entries.length) { rows.push({ ...base, account: null, connected: false }); continue; }
    for (const e of entries) {
      let probed = null;
      if (probe && !providersWithCost.has(c.provider)) probed = await probeEntry(e, env);
      const st = stateOf(e), sh = sharedState[e.key] || {}, lim = { ...limitsFor(c.provider, env, c.model), ...(st.learned?.limits || {}) };
      const cooling = Math.max(0, Math.max(st.cooldownUntil, sh.cooldownUntil || 0) - now), r = readiness(e, est, env, now);
      rows.push({
        ...base, account: e.account.n, key: e.key, connected: true, limits: lim, limitsFrom: st.learned ? 'reported by the provider' : 'our default',
        remaining: st.learned ? { tokensThisMinute: st.learned.remainingTokens, requestsToday: st.learned.remainingRequests } : null,
        usedToday: Math.max(st.calls, sh.calls || 0), tokensIn: st.tokensIn, tokensOut: st.tokensOut, listUsd: Math.round(st.listUsd * 10000) / 10000,
        coolingSeconds: Math.round(cooling / 1000), coolingReason: cooling ? (st.cooldownReason || sh.reason || '') : '',
        readyNow: cooling === 0 && (r.ok || !!r.skip === false && r.why === 'busy'), blockedBy: r.ok ? '' : (r.why || ''), probed,
      });
    }
  }
  return rows;
}

/** What the orchestrator would use for the next call, in order, and why the rest are left out. */
export function plan(env = process.env, { role = 'script' } = {}) {
  const verdicts = loadVerdicts(env.AI_VERDICTS_FILE || VERDICT_FILE);
  const chosen = autoRoute(role, env, { configured: (p) => isConfigured(p, env), verdicts });
  const left = CATALOG.filter(c => c.roles.includes(role) && !chosen.some(x => x.provider === c.provider && x.model === c.model)).map(c => {
    const v = verdicts[`${c.provider}:${c.model}`];
    const why = !isConfigured(c.provider, env) ? 'not connected (no key)' : /^(no|0|false)$/i.test(env.AI_ALLOW_TRAINING_TIER || '') && c.trains ? 'its free tier may train on the content (AI_ALLOW_TRAINING_TIER=no)' : !v ? 'no benchmark verdict yet' : `failed the benchmark gates: ${(v.failedGates || []).join(', ') || 'see config/provider-verdicts.json'}`;
    return { provider: c.provider, model: c.model, why };
  });
  return { policy: env.AI_POLICY || 'free-first', usable: chosen, left };
}

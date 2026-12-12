// What one piece of work (a script, a review, a render) really did: how many AI calls, which models, how long each stage took, what it would cost at list price.
// Every AI call reports itself through record(); a job wraps its work in withTelemetry() and gets a plain summary to save next to the result. Nothing here
// sends anything anywhere and nothing in it can stop a job: with no recorder active, record() and stage() do nothing.
import { AsyncLocalStorage } from 'node:async_hooks';

const store = new AsyncLocalStorage();
const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

/** Runs `fn` with a recorder; returns { result, stats }. A throw still carries the stats on the error (err.stats), so a failed job can be explained. */
export async function withTelemetry(fn, prices = {}) {
  const rec = { started: Date.now(), calls: [], stages: [], open: new Map() };
  try {
    const result = await store.run(rec, fn);
    return { result, stats: summarize(rec, prices) };
  } catch (e) {
    if (e && typeof e === 'object') try { e.stats = summarize(rec, prices); } catch { /* the original error matters more */ }
    throw e;
  }
}

/** One AI call: { role, provider, model, ms, inChars, outChars, ok, status? }. */
export function record(call) {
  const rec = store.getStore();
  if (rec && rec.calls.length < 2000) rec.calls.push(call);
}

const addStage = (rec, name, ms) => { const hit = rec.stages.find(s => s.name === name); if (hit) { hit.ms += ms; hit.runs++; } else rec.stages.push({ name, ms, runs: 1 }); };

/** Marks the start of the next stage of the work: the one before it ends here. mark(null) ends the current stage and starts none. */
export function mark(name) {
  const rec = store.getStore();
  if (!rec) return;
  const now = Date.now();
  if (rec.current) addStage(rec, rec.current.name, now - rec.current.t);
  rec.current = name ? { name, t: now } : null;
}

/** Times a named stage of the work (plan, write, check, review ...). Stages that run more than once add up. */
export async function stage(name, fn) {
  const rec = store.getStore();
  if (!rec) return fn();
  const t = Date.now();
  try { return await fn(); }
  finally { addStage(rec, name, Date.now() - t); }
}

/** @param prices a map like { 'groq:openai/gpt-oss-120b': [inUsdPerMillion, outUsdPerMillion] } (ai.mjs PRICES) */
export function summarize(rec, prices = {}) {
  if (rec.current) { addStage(rec, rec.current.name, Date.now() - rec.current.t); rec.current = null; }
  const calls = rec.calls, ok = calls.filter(c => c.ok), bad = calls.filter(c => !c.ok);
  const byModel = {};
  let listUsd = 0;
  for (const c of ok) {
    const k = `${c.provider}:${c.model}`, m = (byModel[k] ||= { calls: 0, seconds: 0, tokensIn: 0, tokensOut: 0 });
    const tin = Math.ceil((c.inChars || 0) / 4), tout = Math.ceil((c.outChars || 0) / 4);
    m.calls++; m.seconds += (c.ms || 0) / 1000; m.tokensIn += tin; m.tokensOut += tout;
    const p = prices[k]; if (p) listUsd += (tin * p[0] + tout * p[1]) / 1e6;
  }
  for (const m of Object.values(byModel)) m.seconds = round(m.seconds);
  const byRole = {};
  for (const c of ok) { const r = (byRole[c.role] ||= { calls: 0, seconds: 0 }); r.calls++; r.seconds += (c.ms || 0) / 1000; }
  for (const r of Object.values(byRole)) r.seconds = round(r.seconds);
  const failedBy = {};
  for (const c of bad) { const k = `${c.provider}:${c.model}${c.status ? ` (${c.status})` : ''}`; failedBy[k] = (failedBy[k] || 0) + 1; }
  return {
    seconds: round((Date.now() - rec.started) / 1000),
    calls: ok.length, failedCalls: bad.length, failedBy,
    aiSeconds: round(ok.reduce((n, c) => n + (c.ms || 0), 0) / 1000),
    byRole, byModel,
    stages: rec.stages.map(s => ({ name: s.name, seconds: round(s.ms / 1000), runs: s.runs })),
    listUsd: round(listUsd, 4),      // what the calls would cost at the providers' list prices; the free tiers cost nothing
  };
}

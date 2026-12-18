// The resource orchestrator: benchmark verdicts, policy order, learned limits, re-ranking, status and probes.
import test from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resetSharedQuota } from '../src/shared-quota.mjs';
import { routeFor, complete, resetAiState, probeEntry, entriesFor } from '../src/ai.mjs';
import { autoRoute } from '../src/catalog.mjs';
import { resourceStatus, plan } from '../src/resources.mjs';

const realFetch = globalThis.fetch;
const reply = (status, body, headers) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
const gemini = (text) => reply(200, { candidates: [{ content: { parts: [{ text }] } }] });
const chat = (text, headers) => reply(200, { choices: [{ message: { content: text } }] }, headers);
const baseEnv = { AI_RETRY_BASE_MS: '1', AI_SHARED_QUOTA: 'off' };
test.afterEach(() => { globalThis.fetch = realFetch; resetAiState(); resetSharedQuota(); });

const verdictFile = (v) => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'verdicts-')), 'v.json'); fs.writeFileSync(f, JSON.stringify(v)); return f; };
const good = (over = {}) => ({ passes: true, passWithinTries: 0.95, lessonUsd: 0.05, p50Seconds: 10, ...over });
const pick = (r) => r.map(x => `${x.provider}:${x.model}`);

test('auto uses only resources whose benchmark verdict passes: free before paid before our own GPU', () => {
  const AI_VERDICTS_FILE = verdictFile({
    'meta:muse-ember-1.0': good({ passWithinTries: 0.99 }),
    'cloudflare:@cf/openai/gpt-oss-120b': good({ passWithinTries: 0.92 }),
    'gemini:gemini-3.5-flash-lite': good({ passWithinTries: 0.97 }),
    'groq:openai/gpt-oss-120b': good({ passes: false, failedGates: ['callsPerScene'] }),
    'modal:llm': good({ passWithinTries: 1 }),
  });
  const configured = (p) => ['cloudflare', 'gemini', 'groq', 'meta', 'modal'].includes(p);
  assert.deepEqual(pick(autoRoute('script', { AI_VERDICTS_FILE }, { configured })),
    ['gemini:gemini-3.5-flash-lite', 'cloudflare:@cf/openai/gpt-oss-120b', 'meta:muse-ember-1.0', 'modal:llm'],
    'free first (best result first), then paid, then our own GPU; Groq failed its gates and Gemini 3.1 was never benchmarked');
  assert.deepEqual(pick(autoRoute('script', { AI_VERDICTS_FILE, AI_POLICY: 'quality-first' }, { configured })).slice(0, 2), ['modal:llm', 'meta:muse-ember-1.0'], 'quality-first: the best result first, whatever it costs');
});

test('auto can leave out tiers that train on content, and uses unverified resources only when allowed', () => {
  const AI_VERDICTS_FILE = verdictFile({ 'gemini:gemini-3.5-flash-lite': good(), 'cloudflare:@cf/openai/gpt-oss-120b': good() });
  const cfg = { configured: () => true };
  assert.ok(pick(autoRoute('script', { AI_VERDICTS_FILE }, cfg)).includes('gemini:gemini-3.5-flash-lite'));
  assert.deepEqual(pick(autoRoute('script', { AI_VERDICTS_FILE, AI_ALLOW_TRAINING_TIER: 'no' }, cfg)), ['cloudflare:@cf/openai/gpt-oss-120b']);
  assert.ok(!pick(autoRoute('script', { AI_VERDICTS_FILE }, cfg)).includes('meta:muse-ember-1.0'), 'never benchmarked: not used');
  assert.ok(pick(autoRoute('script', { AI_VERDICTS_FILE, AI_ALLOW_UNVERIFIED: '1' }, cfg)).includes('meta:muse-ember-1.0'));
});

test('AI_SCRIPT=auto builds its route from the verdicts, with every connected account', () => {
  const AI_VERDICTS_FILE = verdictFile({ 'gemini:gemini-3.5-flash-lite': good() });
  const route = routeFor('script', { GEMINI_API_KEY: 'g', GEMINI_API_KEY_2: 'g2', AI_SCRIPT: 'auto', AI_VERDICTS_FILE });
  assert.deepEqual(route.map(e => e.key), ['gemini:gemini-3.5-flash-lite', 'gemini#2:gemini-3.5-flash-lite']);
  assert.equal(route.auto, true);
});

test('an auto route puts what has room first: a resource that is cooling is not tried again before a ready one', async () => {
  const AI_VERDICTS_FILE = verdictFile({ 'cloudflare:@cf/openai/gpt-oss-120b': good(), 'gemini:gemini-3.5-flash-lite': good({ passWithinTries: 0.5 }) });
  const hosts = [];
  globalThis.fetch = async (u) => { const h = new URL(String(u)).host; hosts.push(h); return h === 'api.cloudflare.com' ? reply(429, {}) : gemini('from gemini'); };
  const env = { ...baseEnv, CF_ACCOUNT_ID: 'a', CF_API_TOKEN: 't', GEMINI_API_KEY: 'g', AI_SCRIPT: 'auto', AI_VERDICTS_FILE, AI_POLICY: 'quality-first' };
  assert.equal((await complete('script', 'one', { env })).provider, 'gemini');
  hosts.length = 0;
  assert.equal((await complete('script', 'two', { env })).provider, 'gemini');
  assert.deepEqual(hosts, ['generativelanguage.googleapis.com'], 'the second call goes straight to the resource that has room');
});

test('limits reported by the provider replace our defaults, so a plan upgrade is noticed on its own', async () => {
  const big = 'x'.repeat(40000);   // about 10,000 tokens: over the free plan\'s 8,000 a minute
  const env = { ...baseEnv, AI_SCRIPT: 'groq:openai/gpt-oss-120b', GROQ_API_KEY: 'gk' };
  globalThis.fetch = async () => chat('ok', { 'x-ratelimit-limit-tokens': '8000', 'x-ratelimit-limit-requests': '1000' });
  await complete('script', 'small', { env });
  await assert.rejects(complete('script', big, { env }), /a minute|All providers failed/, 'on the free plan the big prompt does not fit');
  resetAiState();
  globalThis.fetch = async () => chat('ok', { 'x-ratelimit-limit-tokens': '250000', 'x-ratelimit-limit-requests': '1000' });
  await complete('script', 'small', { env });
  assert.equal((await complete('script', big, { env })).text, 'ok', 'after the provider reports 250,000 tokens a minute, the big prompt is allowed');
});

test('the status report lists every connected account with its cooldown, and the plan says why a resource is left out', async () => {
  const AI_VERDICTS_FILE = verdictFile({ 'meta:muse-ember-1.0': good(), 'gemini:gemini-3.5-flash-lite': good({ passes: false, failedGates: ['passWithinTries'] }) });
  globalThis.fetch = async () => reply(429, {});
  const env = { ...baseEnv, META_API_KEY: 'm1', META_API_KEY_2: 'm2', GEMINI_API_KEY: 'g', AI_VERDICTS_FILE, AI_SCRIPT: 'meta:muse-ember-1.0' };
  await assert.rejects(complete('script', 'x', { env: { ...env, AI_MAX_WAIT_MS: '1' } }));
  const rows = await resourceStatus(env, { role: 'script' });
  const meta = rows.filter(r => r.provider === 'meta');
  assert.deepEqual(meta.map(r => [r.account, r.connected]), [[1, true], [2, true]]);
  assert.ok(meta.every(r => r.coolingSeconds > 0 && !r.readyNow), 'both accounts were rate limited, so both are cooling');
  assert.equal(rows.find(r => r.provider === 'groq').connected, false);
  const p = plan(env, { role: 'script' });
  assert.deepEqual(p.usable.map(u => u.provider), ['meta']);
  assert.match(p.left.find(l => l.provider === 'gemini').why, /failed the benchmark gates: passWithinTries/);
  assert.match(p.left.find(l => l.provider === 'groq').why, /not connected/);
});

test('a probe is one tiny call that reports ok, or the error', async () => {
  const env = { ...baseEnv, META_API_KEY: 'm1' };
  const [entry] = entriesFor('meta', 'muse-ember-1.0', env);
  globalThis.fetch = async () => chat('ok');
  assert.equal((await probeEntry(entry, env)).ok, true);
  globalThis.fetch = async () => reply(401, 'bad key');
  const bad = await probeEntry(entry, env);
  assert.equal(bad.ok, false);
  assert.equal(bad.status, 401);
});

test('NVIDIA trial resource: reachable by an explicit route for benchmarks, never chosen by auto', async () => {
  const AI_VERDICTS_FILE = verdictFile({ 'nvidia:moonshotai/kimi-k3.1-pro': good(), 'gemini:gemini-3.5-flash-lite': good() });
  const keys = { NVIDIA_API_KEY: 'nv', GEMINI_API_KEY: 'g' };
  assert.deepEqual(pick(autoRoute('script', { ...keys, AI_VERDICTS_FILE }, { configured: () => true })), ['gemini:gemini-3.5-flash-lite'], 'auto leaves the trial-only resource out even with a passing verdict');
  let seen;
  globalThis.fetch = async (u, init) => { seen = { url: String(u), body: JSON.parse(init.body), auth: init.headers.Authorization }; return chat('ok'); };
  const env = { ...baseEnv, ...keys, AI_SCRIPT: 'nvidia:moonshotai/kimi-k3.1-pro' };
  assert.equal((await complete('script', 'hi', { env })).provider, 'nvidia');
  assert.equal(seen.url, 'https://integrate.api.nvidia.com/v1/chat/completions');
  assert.equal(seen.auth, 'Bearer nv');
  assert.equal(seen.body.model, 'moonshotai/kimi-k3.1-pro');
  assert.equal(seen.body.stream, false, 'the catalog streams by default');
  assert.equal('response_format' in seen.body, false);
  assert.equal(seen.body.reasoning_effort, 'low');
});

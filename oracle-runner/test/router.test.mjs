import { test } from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { complete, limitsFor, noteFailure, noteSuccess, breakerOpen, breakerState, resetAiState } from '../src/ai.mjs';
import { resetSharedQuota } from '../src/shared-quota.mjs';

const realFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = realFetch; resetAiState(); resetSharedQuota(); });

const BASE = { AI_RETRY_BASE_MS: '1', AI_SHARED_QUOTA: 'off', AI_REGISTRY: 'off', AI_MAX_WAIT_MS: '2000', GROQ_API_KEY: 'g', CF_ACCOUNT_ID: 'acc', CF_API_TOKEN: 't' };
const limits = (o) => JSON.stringify({ groq: { rpm: 1e6, tpm: 1e9, rpd: 1e9, concurrency: 8, ...o }, cloudflare: { rpm: 1e6, concurrency: 8 } });
const okGroq = () => new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }], usage: {} }), { status: 200 });
const okCf = () => new Response(JSON.stringify({ result: { response: '{"ok":true}', usage: {} } }), { status: 200 });
const which = (u) => (String(u).includes('groq') ? 'groq' : 'cloudflare');

// ---------------------------------------------------------------- a day's tokens
test('Groq is planned at its real 200,000 tokens a day per model, kept a little under', () => {
  assert.equal(limitsFor('groq', {}).tpd, 190_000);
  assert.equal(limitsFor('groq', { AI_LIMITS: JSON.stringify({ groq: { tpd: 1000 } }) }).tpd, 1000);
  assert.equal(limitsFor('cloudflare', {}).tpd, undefined, 'a provider with no daily token cap has none');
});

test('once a model\'s day of tokens is used, calls go to the next model instead of waiting for tomorrow', async () => {
  const used = [];
  globalThis.fetch = async (u) => { used.push(which(u)); return which(u) === 'groq' ? okGroq() : okCf(); };
  const env = { ...BASE, AI_SCRIPT: 'groq:openai/gpt-oss-120b,cloudflare:@cf/openai/gpt-oss-120b', AI_LIMITS: limits({ tpd: 3000 }) };      // a call is estimated at about 1,800 tokens: one fits, two do not
  for (let i = 0; i < 4; i++) await complete('script', 'x', { json: true, env });
  assert.deepEqual(used, ['groq', 'cloudflare', 'cloudflare', 'cloudflare']);
});

// ---------------------------------------------------------------- the circuit breaker
test('three failures in a row open the breaker, a success closes it, and an old failure does not count against a model that has recovered', () => {
  const env = { AI_BREAKER_MS: '1000' };
  noteFailure('g:a', env, 1000); noteFailure('g:a', env, 1001);
  assert.equal(breakerOpen('g:a', 1002), false, 'two failures are not enough');
  noteFailure('g:a', env, 1003);
  assert.equal(breakerOpen('g:a', 1004), true);
  assert.equal(breakerOpen('g:a', 2004), false, 'it closes by itself after the wait, and the next call is the probe');
  noteFailure('g:a', env, 2005);
  assert.equal(breakerOpen('g:a', 2006), true, 'a failed probe opens it again at once');
  noteSuccess('g:a');
  assert.deepEqual(breakerState('g:a'), { streak: 0, until: 0 });
  noteFailure('g:a', env, 3000); noteFailure('g:a', env, 3001);
  assert.equal(breakerOpen('g:a', 3002), false, 'the count started again from zero');
  assert.equal(breakerOpen('g:other', 1), false);
});

test('a model that keeps failing is left alone: its next calls go straight to the next model, and it is tried again after the wait', async () => {
  const asked = [];
  let groqUp = false;
  globalThis.fetch = async (u) => {
    asked.push(which(u));
    if (which(u) === 'groq') return groqUp ? okGroq() : new Response('boom', { status: 500 });
    return okCf();
  };
  const env = { ...BASE, AI_SCRIPT: 'groq:openai/gpt-oss-120b,cloudflare:@cf/openai/gpt-oss-120b', AI_LIMITS: limits({}), AI_BREAKER_AFTER: '3', AI_BREAKER_MS: '150' };
  for (let i = 0; i < 3; i++) assert.equal((await complete('script', 'x', { json: true, env })).provider, 'cloudflare');
  const groqCallsSoFar = asked.filter(x => x === 'groq').length;
  assert.ok(groqCallsSoFar >= 3, 'it was tried until it failed three calls');
  asked.length = 0;
  await complete('script', 'x', { json: true, env });
  assert.deepEqual(asked, ['cloudflare'], 'the breaker is open: groq is not even asked');
  await new Promise(r => setTimeout(r, 200));
  groqUp = true; asked.length = 0;
  const r = await complete('script', 'x', { json: true, env });
  assert.equal(r.provider, 'groq', 'after the wait it is probed, and it has recovered');
  assert.equal(asked[0], 'groq');
  asked.length = 0;
  await complete('script', 'x', { json: true, env });
  assert.equal(asked[0], 'groq', 'the success closed the breaker for good');
});

test('a rate limit is not a failure: it never opens the breaker', async () => {
  let n = 0;
  globalThis.fetch = async (u) => { n++; return which(u) === 'groq' ? new Response(JSON.stringify({ error: { message: 'quota' } }), { status: 429, headers: { 'retry-after': '1' } }) : okCf(); };
  const env = { ...BASE, AI_SCRIPT: 'groq:openai/gpt-oss-120b,cloudflare:@cf/openai/gpt-oss-120b', AI_LIMITS: limits({}), AI_BREAKER_AFTER: '1' };
  for (let i = 0; i < 3; i++) await complete('script', 'x', { json: true, env });
  assert.equal(breakerOpen('groq:openai/gpt-oss-120b'), false);
  assert.equal(breakerState('groq:openai/gpt-oss-120b').streak, 0);
});

test('when every model is left alone the call fails with the usual "all providers failed" error, which the reviewer stages treat as used up', async () => {
  globalThis.fetch = async () => new Response('boom', { status: 500 });
  const env = { ...BASE, AI_SCRIPT: 'groq:openai/gpt-oss-120b', AI_LIMITS: limits({}), AI_BREAKER_AFTER: '1', AI_BREAKER_MS: '60000' };
  await assert.rejects(complete('script', 'x', { json: true, env }), /failed/i);
  await assert.rejects(complete('script', 'x', { json: true, env }), (e) => /All (usable )?providers failed|left alone/.test(e.message));
});

test('the expected size of the answer, not the most it may take, is what a day\'s tokens are counted at', async () => {
  const used = [];
  globalThis.fetch = async (u) => { used.push(which(u)); return which(u) === 'groq' ? okGroq() : okCf(); };
  const env = { ...BASE, AI_SCRIPT: 'groq:openai/gpt-oss-120b,cloudflare:@cf/openai/gpt-oss-120b', AI_LIMITS: limits({ tpd: 5000 }) };
  // maxOut 2200 counts about 2,200 + 1 tokens a call, so only two calls fit in 5,000; counted at the expected 500, ten would
  for (let i = 0; i < 4; i++) await complete('script', 'x', { json: true, env, maxOut: 2200 });
  assert.deepEqual(used, ['groq', 'groq', 'cloudflare', 'cloudflare']);
  resetAiState(); used.length = 0;
  for (let i = 0; i < 4; i++) await complete('script', 'x', { json: true, env, maxOut: 2200, estOut: 500 });
  assert.deepEqual(used, ['groq', 'groq', 'groq', 'groq']);
});

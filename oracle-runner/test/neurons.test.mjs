// Cloudflare Workers AI is paid in neurons, 10,000 free a day per account, shared by all of an account's models. The engine counts them and stops
// choosing an account before it runs dry, instead of finding out from a 429.
import test from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { complete, readiness, neuronsFor, neuronBudget, neuronsUsedOf, resetAiState, routeFor, usageOf, CF_FREE_NEURONS } from '../src/ai.mjs';
import { resetSharedQuota } from '../src/shared-quota.mjs';

const realFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = realFetch; resetAiState(); resetSharedQuota(); });

const ENV = { AI_RETRY_BASE_MS: '1', AI_SHARED_QUOTA: 'off', AI_REGISTRY: 'off', AI_LIMITS: JSON.stringify({ cloudflare: { rpm: 1000, concurrency: 50 } }), CF_ACCOUNT_ID: 'a'.repeat(32), CF_API_TOKEN: 't1', CF_ACCOUNT_ID_2: 'b'.repeat(32), CF_API_TOKEN_2: 't2', AI_JUDGE: 'cloudflare:@cf/openai/gpt-oss-120b,cloudflare:@cf/meta/llama-3.1-8b-instruct' };
const entries = () => routeFor('judge', ENV);

test('neurons are tokens times the model rate, and an unknown model is counted at the dearest rate', () => {
  assert.equal(neuronsFor('@cf/openai/gpt-oss-120b', 2000, 1000), 132);          // 2000 x 31.8 + 1000 x 68.2 per thousand
  assert.equal(neuronsFor('@cf/meta/llama-3.1-8b-instruct', 1000, 0), 26);
  assert.equal(neuronsFor('@cf/some/new-model', 0, 1000), 205, 'dearest output rate');
  assert.equal(neuronsFor('@cf/openai/gpt-oss-120b', -5, 0), 0);
});

test('the daily budget is 90% of the free 10,000, can be changed, and 0 switches it off', () => {
  assert.equal(CF_FREE_NEURONS, 10000);
  assert.equal(neuronBudget({}), 9000);
  assert.equal(neuronBudget({ AI_CF_NEURONS_PER_DAY: '4000' }), 4000);
  assert.equal(neuronBudget({ AI_CF_NEURONS_PER_DAY: '0' }), 0);
  assert.equal(neuronBudget({ AI_CF_NEURONS_PER_DAY: 'nonsense' }), 0);
});

test('readiness refuses an account whose neurons are spent, and a call bigger than the whole budget', () => {
  const gpt = entries().find(e => e.model.includes('gpt-oss') && e.account.n === 1), now = Date.now();
  assert.equal(readiness(gpt, 3000, ENV, now, 200).ok, true);
  const tooBig = readiness(gpt, 3000, { ...ENV, AI_CF_NEURONS_PER_DAY: '100' }, now, 200);
  assert.equal(tooBig.ok, false); assert.equal(tooBig.skip, true); assert.match(tooBig.why, /neurons/);
});

test('calls are spread over the accounts by neurons, the real usage replaces the estimate, and a full account is left alone', async () => {
  let seen = [];
  globalThis.fetch = async (u) => {
    seen.push(String(u).includes('/' + 'a'.repeat(32) + '/') ? 1 : 2);
    return new Response(JSON.stringify({ result: { choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 1000, completion_tokens: 500 } } }), { status: 200 });
  };
  const e1 = entries().find(e => e.account.n === 1), e2 = entries().find(e => e.account.n === 2);
  for (let i = 0; i < 6; i++) await complete('judge', 'x'.repeat(4000), { json: true, env: ENV, estOut: 400 });
  const real = neuronsFor('@cf/openai/gpt-oss-120b', 1000, 500);           // what the answers reported
  assert.equal(neuronsUsedOf(e1) + neuronsUsedOf(e2), 6 * real, 'the counted neurons are the reported ones, not the estimates');
  assert.ok(Math.abs(neuronsUsedOf(e1) - neuronsUsedOf(e2)) <= real, 'both accounts took about half');
  assert.ok(seen.includes(1) && seen.includes(2));
});

test('when an account has no neurons left the call goes to the other account, and when both are empty the role is exhausted', async () => {
  const hits = [];
  globalThis.fetch = async (u) => { hits.push(String(u).includes('/' + 'a'.repeat(32) + '/') ? 1 : 2); return new Response(JSON.stringify({ result: { choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 100, completion_tokens: 50 } } }), { status: 200 }); };
  const env = { ...ENV, AI_CF_NEURONS_PER_DAY: '60', AI_MAX_WAIT_MS: '50' };       // about 8 neurons a call: a handful of calls fill an account
  let n = 0, exhausted = null;
  for (; n < 40 && !exhausted; n++) { try { await complete('judge', 'x'.repeat(400), { json: true, env, estOut: 50 }); } catch (e) { exhausted = e; } }
  assert.ok(exhausted, 'there is a point where the budget is used up');
  assert.equal(exhausted.code, 'AI_EXHAUSTED');
  assert.match(exhausted.message, /neuron/);
  const e1 = entries().find(e => e.account.n === 1), e2 = entries().find(e => e.account.n === 2);
  assert.ok(neuronsUsedOf(e1) <= 60 && neuronsUsedOf(e2) <= 60, 'neither account went over its budget');
  assert.ok(hits.includes(1) && hits.includes(2), 'both accounts were used before the role gave up');
});

test('a daily-limit answer from Cloudflare marks the whole account full, for every model on it', async () => {
  globalThis.fetch = async () => new Response('{"errors":[{"message":"you have used up your daily free allocation of 10,000 neurons"}]}', { status: 429 });
  const env = { ...ENV, CF_ACCOUNT_ID_2: undefined, CF_API_TOKEN_2: undefined, AI_MAX_WAIT_MS: '10' };
  await assert.rejects(complete('judge', 'x', { json: true, env }), /./);
  const llama = routeFor('judge', env).find(e => e.model.includes('llama'));
  const r = readiness(llama, 100, env, Date.now(), 5);
  assert.equal(r.ok, false);
  assert.ok(neuronsUsedOf(llama) >= 9000, 'the account counts as spent');
});

test('other providers and a call without an estimate are not affected by the neuron budget', () => {
  const gem = routeFor('script', { GEMINI_API_KEY: 'k', AI_REGISTRY: 'off' })[0];
  assert.equal(readiness(gem, 1000, { AI_CF_NEURONS_PER_DAY: '1' }, Date.now(), 999999).ok, true);
  const cf = entries()[0];
  assert.equal(readiness(cf, 1000, { ...ENV, AI_CF_NEURONS_PER_DAY: '1' }, Date.now()).ok, true, 'readiness called the old way (no estimate) is unchanged');
});

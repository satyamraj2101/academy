import { test } from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { balanceAccounts, fastFailFor, limitsFor, complete, routeFor, resetAiState } from '../src/ai.mjs';
import { resetSharedQuota } from '../src/shared-quota.mjs';
import { reviewScenes } from '../src/stage/review.mjs';

const realFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = realFetch; resetAiState(); resetSharedQuota(); });

const LIMITS = JSON.stringify({ gemini: { rpm: 100000, tpm: 1e9, rpd: 1e9, concurrency: 8 }, groq: { rpm: 100000, tpm: 1e9, rpd: 1e9, concurrency: 8 } });
const BASE = { AI_RETRY_BASE_MS: '1', AI_SHARED_QUOTA: 'off', AI_REGISTRY: 'off', AI_LIMITS: LIMITS };

// ---------------------------------------------------------------- two accounts share the work
test('accounts of the same model are tried fewest-calls-today first; other entries keep their place', () => {
  const e = (mkey, n) => ({ mkey, key: `${mkey}#${n}`, n });
  const route = [e('g:a', 1), e('g:a', 2), e('x:b', 1), e('g:c', 1), e('g:c', 2), e('g:c', 3)];
  const calls = { 'g:a#1': 5, 'g:a#2': 2, 'x:b#1': 99, 'g:c#1': 4, 'g:c#2': 4, 'g:c#3': 0 };
  assert.deepEqual(balanceAccounts(route, (x) => calls[x.key]).map(x => x.key), ['g:a#2', 'g:a#1', 'x:b#1', 'g:c#3', 'g:c#1', 'g:c#2'], 'ties keep the configured order');
  assert.deepEqual(balanceAccounts([], () => 0), []);
  const one = [e('g:a', 1)];
  assert.deepEqual(balanceAccounts(one, () => 0), one);
});

test('with two Google keys the calls alternate between them instead of the first key taking everything', async () => {
  const used = [];
  globalThis.fetch = async (u, init) => { used.push(init.headers['x-goog-api-key']); return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }], usageMetadata: {} }), { status: 200 }); };
  const env = { ...BASE, GEMINI_API_KEY: 'k1', GEMINI_API_KEY_2: 'k2', AI_SCRIPT: 'gemini:gemini-3.1-flash-lite' };
  for (let i = 0; i < 6; i++) await complete('script', 'x', { json: true, env });
  assert.deepEqual(used, ['k1', 'k2', 'k1', 'k2', 'k1', 'k2']);
});

test('when the first key is limited the call still goes to the second', async () => {
  const used = [];
  globalThis.fetch = async (u, init) => {
    const k = init.headers['x-goog-api-key']; used.push(k);
    return k === 'k1' ? new Response(JSON.stringify({ error: { message: 'quota', status: 'RESOURCE_EXHAUSTED' } }), { status: 429 }) : new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }], usageMetadata: {} }), { status: 200 });
  };
  const env = { ...BASE, GEMINI_API_KEY: 'k1', GEMINI_API_KEY_2: 'k2', AI_SCRIPT: 'gemini:gemini-3.1-flash-lite' };
  assert.equal(JSON.parse((await complete('script', 'x', { json: true, env })).text).ok, true);
  assert.deepEqual(used, ['k1', 'k2']);
  await complete('script', 'x', { json: true, env });
  assert.deepEqual(used.slice(2), ['k2'], 'the limited key is left alone while it cools down');
});

// ---------------------------------------------------------------- the limits that were wrong
test('Groq is planned at its real 100 requests a day, not 900', () => {
  assert.equal(limitsFor('groq', {}).rpd, 95);
  assert.equal(limitsFor('groq', { AI_LIMITS: JSON.stringify({ groq: { rpd: 50 } }) }).rpd, 50, 'an explicit setting still wins');
});

test('the reviewer pool puts the slowest models last: 3.7 and 3.8 Flash answered a one-word prompt in about 150 s', () => {
  const env = { GEMINI_API_KEY: 'g', AI_REGISTRY: 'off' };
  const models = [...new Set(routeFor('judge', env).filter(x => x.provider === 'gemini').map(x => x.model))];
  assert.deepEqual(models, ['gemini-3.5-flash', 'gemini-3.6-flash', 'gemini-3-flash-preview', 'gemini-2.5-flash', 'gemini-3.7-flash', 'gemini-3.8-flash']);
});

// ---------------------------------------------------------------- a slow reviewer is given up on at once
test('a reviewer that is too slow is not retried: the next model gets the call', async () => {
  assert.equal(fastFailFor('judge', {}), 45000); assert.equal(fastFailFor('script', {}), 0, 'the cheap writer keeps the long wait'); assert.equal(fastFailFor('script_strong', {}), 75000, 'the stronger writer is cut at 75 s (scenes take 10 to 22 s; real runs showed 112 s calls)');
  assert.equal(fastFailFor('judge', { AI_TIMEOUT_JUDGE_MS: '30' }), 30);
  const asked = [];
  globalThis.fetch = async (u, init) => {
    asked.push(String(u).includes('generativelanguage') ? 'gemini' : 'groq');
    if (String(u).includes('generativelanguage')) return new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }))));
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }], usage: {} }), { status: 200 });
  };
  const env = { ...BASE, GEMINI_API_KEY: 'k1', GROQ_API_KEY: 'g', AI_JUDGE: 'gemini:gemini-3.5-flash,groq:openai/gpt-oss-120b', AI_TIMEOUT_JUDGE_MS: '40' };
  const t = Date.now(), keepAlive = setInterval(() => {}, 20);       // AbortSignal.timeout does not keep a bare test process alive; a real job always has other work
  const r = await complete('judge', 'x', { json: true, env }).finally(() => clearInterval(keepAlive));
  assert.equal(r.provider, 'groq');
  assert.deepEqual(asked, ['gemini', 'groq'], 'one try at the slow model, not four');
  assert.ok(Date.now() - t < 2000);
});

test('a role without a fast-fail limit still retries a slow call as before', async () => {
  let calls = 0;
  globalThis.fetch = async (u, init) => { calls++; if (calls < 3) throw Object.assign(new Error('socket hang up'), { name: 'FetchError' }); return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }], usageMetadata: {} }), { status: 200 }); };
  const r = await complete('script', 'x', { json: true, env: { ...BASE, GEMINI_API_KEY: 'k1', AI_SCRIPT: 'gemini:gemini-3.1-flash-lite' } });
  assert.equal(JSON.parse(r.text).ok, true); assert.equal(calls, 3);
});

// ---------------------------------------------------------------- scenes that did not change are not scored again
const scenesOf = (n) => Array.from({ length: n }, (_, i) => ({ narration: `Scene ${i + 1} says something specific about the topic. It ends with number ${i + 1}.` }));
const planOf = (n) => ({ objectives: ['Define a thing'], scenes: Array.from({ length: n }, (_, i) => ({ kind: i === n - 1 ? 'recap' : 'define', topic: `t${i}`, objectives: [1] })) });
const mockReviewer = (counter, n) => async () => {
  counter.n++;
  const rows = Array.from({ length: n }, (_, i) => ({ n: i + 1, scores: { accuracy: 5, clarity: 5, concreteness: 5, flow: 5, focus: 5 }, issues: [], fix: '' }));
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ scenes: rows }) } }], usage: {} }), { status: 200 });
};
const REV_ENV = { ...BASE, AI_JUDGE: 'groq:openai/gpt-oss-120b', GROQ_API_KEY: 'g' };

test('after a fix, only the groups of four scenes that changed (or whose preceding sentence changed) are scored again', async () => {
  const N = 10, counter = { n: 0 };
  globalThis.fetch = mockReviewer(counter, N);
  const cache = new Map();
  const args = (scenes) => ({ lessonTitle: 'L', source: { text: 'lesson text '.repeat(30) }, plan: planOf(N), scenes, kinds: planOf(N).scenes.map(s => s.kind), env: REV_ENV, cache });
  const first = scenesOf(N);
  const rows1 = await reviewScenes(args(first));
  assert.equal(rows1.length, N); assert.equal(counter.n, 3, 'scenes 1-4, 5-8, 9-10');
  counter.n = 0;
  await reviewScenes(args(first.map(s => ({ ...s }))));
  assert.equal(counter.n, 0, 'nothing changed: nothing is asked');
  assert.equal(cache.hits, 3);
  // scene 10 rewritten: only the last group is asked again
  counter.n = 0; const edited = first.map(s => ({ ...s })); edited[9] = { narration: 'A different last scene that teaches something new.' };
  const rows3 = await reviewScenes(args(edited));
  assert.equal(counter.n, 1); assert.equal(rows3.length, N);
  // scene 8 rewritten: its own group AND the next group (whose prompt quotes the sentence before it) are asked again, the first group is not
  counter.n = 0; const edited2 = first.map(s => ({ ...s })); edited2[7] = { narration: 'Another eighth scene with new content. It ends differently.' };
  await reviewScenes(args(edited2));
  assert.equal(counter.n, 2);
});

test('an incomplete answer is never remembered, and with no cache every call is made', async () => {
  const N = 4, counter = { n: 0 };
  globalThis.fetch = mockReviewer(counter, 2);                     // answers for two of the four scenes
  const cache = new Map();
  const a = { lessonTitle: 'L', source: { text: 'lesson text '.repeat(30) }, plan: planOf(N), scenes: scenesOf(N), kinds: planOf(N).scenes.map(s => s.kind), env: REV_ENV };
  await reviewScenes({ ...a, cache });
  assert.equal(cache.size, 0, 'a partial answer would hide the missing scenes next time');
  globalThis.fetch = mockReviewer(counter, N); counter.n = 0;
  await reviewScenes(a); await reviewScenes(a);
  assert.equal(counter.n, 2, 'no cache: asked every time');
});

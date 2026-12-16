import { test } from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { aggregatePanel, panelDisagrees, panelMembers, panelEnabled, reviewScenes, rubricFor, reviewPrompt, familyOf, DIMENSIONS } from '../src/stage/review.mjs';
import { resetAiState } from '../src/ai.mjs';
import { resetSharedQuota } from '../src/shared-quota.mjs';

const realFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = realFetch; resetAiState(); resetSharedQuota(); });

const row = (n, v, extra = {}) => { const scores = Object.fromEntries(DIMENSIONS.map(d => [d, typeof v === 'number' ? v : v[d]])); return { n, scores, min: Math.min(...Object.values(scores)), issues: [], fix: '', ...extra }; };

test('models are put in their families, so the writer\'s family can be kept out of the panel', () => {
  assert.equal(familyOf('cloudflare', '@cf/meta/llama-3.3-70b-instruct-fp8-fast'), 'llama');
  assert.equal(familyOf('mistral', 'mistral-small-latest'), 'mistral');
  assert.equal(familyOf('groq', 'openai/gpt-oss-120b'), 'openai-oss'); assert.equal(familyOf('cloudflare', '@cf/openai/gpt-oss-120b'), 'openai-oss');
  assert.equal(familyOf('gemini', 'gemini-3.5-flash'), 'google');
});

test('the rubric is turned round per judge so no judge always meets the same score line first', () => {
  assert.equal(rubricFor(0), rubricFor(5));
  const order = (r) => r.split('\n').filter(l => DIMENSIONS.some(d => l.startsWith(`- ${d}:`))).map(l => l.slice(2, l.indexOf(':')));
  assert.deepEqual(order(rubricFor(0)), DIMENSIONS);
  assert.deepEqual(order(rubricFor(2)), ['concreteness', 'flow', 'focus', 'accuracy', 'clarity']);
  assert.equal(rubricFor(2).length, rubricFor(0).length, 'nothing is lost');
  const args = { lessonTitle: 'L', source: { text: 't' }, plan: { objectives: ['x'] }, scenes: [{ narration: 'a b' }], kinds: ['define'], from: 0, to: 1 };
  assert.match(reviewPrompt({ ...args, rotate: 1 }), /"clarity":4,"concreteness":4,"flow":4,"focus":4,"accuracy":4/);
  assert.equal(reviewPrompt({ ...args }), reviewPrompt({ ...args, rotate: 0 }), 'the single reviewer\'s prompt did not change');
});

test('judges disagree when one calls a scene weak and another does not, or a dimension is two points apart', () => {
  const A = { rows: [row(1, 4), row(2, 4)] };
  assert.equal(panelDisagrees([A, { rows: [row(1, 4), row(2, 5)] }]), false, 'one point apart is agreement');
  assert.equal(panelDisagrees([A, { rows: [row(1, 4), row(2, 2)] }]), true, 'weak against fine');
  assert.equal(panelDisagrees([A, { rows: [row(1, { accuracy: 4, clarity: 4, concreteness: 4, flow: 4, focus: 2 }), row(2, 4)] }]), true, 'a dimension two apart (one 3 among 4s is not weak, but 4 against 2 is far)');
  assert.equal(panelDisagrees([A]), false);
});

test('the panel\'s row: the lower middle score, the problems of the judges who found it weak, the harshest judge\'s fix', () => {
  const a = { label: 'groq:gpt', rows: [row(1, 4), row(2, 2, { issues: ['repeats scene 1'], fix: 'Say it differently.' })] };
  const b = { label: 'gemini:g', rows: [row(1, 5), row(2, 4, { fix: 'ok' })] };
  const out = aggregatePanel([a, b], 0, 2);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0].scores, Object.fromEntries(DIMENSIONS.map(d => [d, 4])), 'two judges: the lower of the two');
  assert.equal(out[1].min, 2); assert.deepEqual(out[1].issues, ['repeats scene 1']); assert.equal(out[1].fix, 'Say it differently.');
  assert.equal(out[1].by, 'panel:groq:gpt+gemini:g'); assert.equal(out[1].panel.judges, 2); assert.equal(out[1].panel.disagreed, true); assert.equal(out[0].panel.disagreed, false);
  const c = { label: 'llama', rows: [row(2, 3), row(1, 4)] };
  assert.equal(aggregatePanel([a, b, c], 0, 2)[1].min, 3, 'three judges: the middle one (2, 3, 4) is 3');
  assert.deepEqual(aggregatePanel([a], 2, 4), [], 'scenes nobody scored are left out, never guessed');
});

const KEYS = { GROQ_API_KEY: 'g', GEMINI_API_KEY: 'k', CF_ACCOUNT_ID: 'acc', CF_API_TOKEN: 't', AI_REGISTRY: 'off', AI_SHARED_QUOTA: 'off', AI_RETRY_BASE_MS: '1', AI_MAX_WAIT_MS: '2000',
  AI_LIMITS: JSON.stringify({ gemini: { rpm: 1e6, tpm: 1e9, rpd: 1e9, concurrency: 8 }, groq: { rpm: 1e6, tpm: 1e9, rpd: 1e9, concurrency: 8 }, cloudflare: { rpm: 1e6, concurrency: 8 } }) };

test('panel members: one model of each family, in order; the writer\'s family is left out; a second model of a family is a spare', () => {
  assert.equal(panelEnabled({}), false); assert.equal(panelEnabled({ AI_REVIEW_PANEL: 'on' }), true);
  const m = panelMembers(KEYS, new Map());
  assert.deepEqual(m.map(x => x.label), ['groq:openai/gpt-oss-120b', 'gemini:gemini-3.5-flash', 'cloudflare:@cf/meta/llama-3.3-70b-instruct-fp8-fast', 'cloudflare:@cf/openai/gpt-oss-120b']);
  assert.equal(m[0].env.AI_JUDGE, 'groq:openai/gpt-oss-120b', 'each member is pinned to its own model');
  const g = panelMembers(KEYS, new Map([['gemini:gemini-3.1-flash-lite', 12]]));
  assert.deepEqual(g.map(x => x.family), ['openai-oss', 'llama', 'openai-oss'].slice(0, 2).concat(['openai-oss']), 'a Gemini-written script is not marked by Gemini');
  assert.ok(!g.some(x => x.family === 'google'));
  const few = panelMembers({ ...KEYS, GROQ_API_KEY: undefined, CF_ACCOUNT_ID: undefined, CF_API_TOKEN: undefined }, new Map([['gemini:gemini-3.1-flash-lite', 5]]));
  assert.deepEqual(few.map(x => x.family), ['google'], 'with fewer than two other families the writer\'s family stays rather than leaving nobody');
});

// providers answered from the URL they are asked at
const rowsFor = (n, score) => Array.from({ length: n }, (_, i) => ({ n: i + 1, scores: Object.fromEntries(DIMENSIONS.map(d => [d, score])), issues: score <= 3 ? ['weak'] : [], fix: score <= 3 ? 'Make it clearer.' : '' }));
function providers(plan) {                // plan: { groq: 4, gemini: 4, llama: 4 } scores each judge gives, or 'down' for an exhausted provider
  const calls = { groq: 0, gemini: 0, cloudflare: 0 };
  globalThis.fetch = async (u) => {
    const url = String(u), which = url.includes('groq') ? 'groq' : url.includes('generativelanguage') ? 'gemini' : 'cloudflare';
    calls[which]++;
    const v = which === 'cloudflare' ? plan.llama : plan[which];
    if (v === 'down') return new Response(JSON.stringify({ error: { message: 'daily limit' } }), { status: 429, headers: { 'retry-after': '86400' } });
    const body = JSON.stringify({ scenes: rowsFor(10, v) });
    if (which === 'groq') return new Response(JSON.stringify({ choices: [{ message: { content: body } }], usage: {} }), { status: 200 });
    if (which === 'gemini') return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: body }] } }], usageMetadata: {} }), { status: 200 });
    return new Response(JSON.stringify({ result: { response: body, usage: {} } }), { status: 200 });
  };
  return calls;
}
const N = 6;
const args = (env, members, cache = null) => ({ lessonTitle: 'L', source: { text: 'lesson text '.repeat(30) }, plan: { objectives: ['a'], scenes: Array.from({ length: N }, (_, i) => ({ kind: 'define', topic: `t${i}`, objectives: [1] })) }, scenes: Array.from({ length: N }, (_, i) => ({ narration: `Scene ${i + 1} text. More words here.` })), kinds: Array.from({ length: N }, () => 'define'), env, members, cache });

test('two judges that agree answer each group of scenes: two calls a group, the third is not asked', async () => {
  const calls = providers({ groq: 4, gemini: 4, llama: 2 });
  const members = panelMembers(KEYS, new Map());
  const rows = await reviewScenes(args(KEYS, members));
  assert.equal(rows.length, N);
  assert.deepEqual(calls, { groq: 2, gemini: 2, cloudflare: 0 }, '6 scenes = 2 groups of 4 and 2; the llama judge was not needed');
  assert.ok(rows.every(r => r.by === 'panel:groq:openai/gpt-oss-120b+gemini:gemini-3.5-flash' && r.panel.disagreed === false));
});

test('when the two disagree the third breaks the tie, and the middle score decides', async () => {
  const calls = providers({ groq: 2, gemini: 5, llama: 4 });
  const rows = await reviewScenes(args(KEYS, panelMembers(KEYS, new Map())));
  assert.equal(calls.cloudflare, 2, 'the tie-breaker was asked for both groups');
  assert.ok(rows.every(r => r.panel.judges === 3 && r.min === 4), 'scores 2, 5 and 4: the middle is 4, so the scene is not weak');
  assert.ok(rows.every(r => r.by.includes('llama')));
});

test('a member that is used up is replaced by the next one, and a panel with nobody left raises the capacity error so the next stage can take over', async () => {
  let calls = providers({ groq: 4, gemini: 'down', llama: 4 });
  const rows = await reviewScenes(args(KEYS, panelMembers(KEYS, new Map())));
  assert.equal(rows.length, N);
  assert.ok(rows.every(r => r.by === 'panel:groq:openai/gpt-oss-120b+cloudflare:@cf/meta/llama-3.3-70b-instruct-fp8-fast'), 'groq and llama answered; gemini was used up');
  resetAiState();
  calls = providers({ groq: 'down', gemini: 'down', llama: 'down' });
  await assert.rejects(reviewScenes(args({ ...KEYS, AI_MAX_WAIT_MS: '50' }, panelMembers(KEYS, new Map()))), (e) => e.code === 'AI_EXHAUSTED' || /used up|failed/i.test(e.message));
});

test('the cache remembers each judge\'s answer separately, so a repeated review costs nothing and judges are never mixed up', async () => {
  const calls = providers({ groq: 4, gemini: 4, llama: 4 });
  const cache = new Map(), members = panelMembers(KEYS, new Map());
  await reviewScenes(args(KEYS, members, cache));
  const first = { ...calls };
  await reviewScenes(args(KEYS, members, cache));
  assert.deepEqual(calls, first, 'the second review asked nobody');
  assert.ok(cache.size >= 4, 'two judges x two groups');
});

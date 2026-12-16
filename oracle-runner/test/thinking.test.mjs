import { test } from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { thinkingConfigFor, thinkingFor, complete, resetAiState, THINKING_LEVELS } from '../src/ai.mjs';
import { resetSharedQuota } from '../src/shared-quota.mjs';

const realFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = realFetch; resetAiState(); resetSharedQuota(); });

test('how much a model thinks: a level for Gemini 3, a budget for Gemini 2.5, nothing for models that cannot', () => {
  assert.deepEqual(THINKING_LEVELS, ['minimal', 'low', 'medium', 'high']);
  assert.deepEqual(thinkingConfigFor('gemini-3.5-flash', 'low'), { thinkingConfig: { thinkingLevel: 'low' } });
  assert.deepEqual(thinkingConfigFor('gemini-3.6-flash', 'minimal'), { thinkingConfig: { thinkingLevel: 'minimal' } });
  assert.deepEqual(thinkingConfigFor('gemini-2.5-flash', 'minimal'), { thinkingConfig: { thinkingBudget: 0 } });
  assert.deepEqual(thinkingConfigFor('gemini-2.5-flash', 'high'), { thinkingConfig: { thinkingBudget: -1 } });
  assert.deepEqual(thinkingConfigFor('gemma-4-26b-a4b-it', 'low'), {}, 'Gemma has no dial');
  assert.deepEqual(thinkingConfigFor('gemini-3.5-flash', undefined), {}, 'no setting: the model decides');
  assert.deepEqual(thinkingConfigFor('gemini-3.5-flash', 'fast please'), {}, 'an unknown level is ignored, never sent');
});

test('the level of a call: its own, else the environment for its role, else the role default', () => {
  assert.equal(thinkingFor('judge', { AI_THINKING_JUDGE: 'minimal' }), 'minimal');
  assert.equal(thinkingFor('judge', { AI_THINKING_JUDGE: 'minimal' }, 'high'), 'high', 'the call wins');
  assert.equal(thinkingFor('script', {}), undefined);
  assert.equal(thinkingFor('judge', { AI_THINKING_JUDGE: 'banana' }), thinkingFor('judge', {}), 'a bad value is ignored');
});

const ENV = { AI_RETRY_BASE_MS: '1', AI_SHARED_QUOTA: 'off', AI_REGISTRY: 'off', AI_JUDGE: 'gemini:gemini-3.5-flash', GEMINI_API_KEY: 'k', AI_LIMITS: JSON.stringify({ gemini: { rpm: 100000, tpm: 1e9, rpd: 1e9, concurrency: 8 } }) };
const okBody = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 5 } }), { status: 200 });

test('the level reaches Google in the request, and a call without one sends nothing extra', async () => {
  const sent = [];
  globalThis.fetch = async (u, init) => { sent.push(JSON.parse(init.body).generationConfig); return okBody(); };
  await complete('judge', 'x', { json: true, env: { ...ENV, AI_THINKING_JUDGE: 'low' } });
  await complete('judge', 'x', { json: true, env: ENV });
  await complete('judge', 'x', { json: true, env: ENV, thinking: 'minimal' });
  assert.deepEqual(sent[0], { response_mime_type: 'application/json', thinkingConfig: { thinkingLevel: 'low' } });
  assert.deepEqual(sent[1], { response_mime_type: 'application/json' });
  assert.deepEqual(sent[2], { response_mime_type: 'application/json', thinkingConfig: { thinkingLevel: 'minimal' } });
});

test('a model that refuses the setting is asked again without it, once, and remembered', async () => {
  const sent = [];
  globalThis.fetch = async (u, init) => {
    const gc = JSON.parse(init.body).generationConfig; sent.push(!!gc.thinkingConfig);
    return gc.thinkingConfig ? new Response(JSON.stringify({ error: { message: 'Thinking level is not supported for this model' } }), { status: 400 }) : okBody();
  };
  const env = { ...ENV, AI_JUDGE: 'gemini:gemini-3.7-flash' };
  const r = await complete('judge', 'x', { json: true, env, thinking: 'low' });
  assert.equal(JSON.parse(r.text).ok, true);
  assert.deepEqual(sent, [true, false], 'asked with it, then without');
  await complete('judge', 'x', { json: true, env, thinking: 'low' });
  assert.deepEqual(sent, [true, false, false], 'the second call does not ask for it again');
});

test('scene scoring thinks a little by default, the whole-lesson review keeps the model\'s own setting, and one variable puts the old behaviour back', () => {
  assert.equal(thinkingFor('judge_scenes', {}), 'low');
  assert.equal(thinkingFor('judge_scenes', { AI_THINKING_JUDGE_SCENES: 'default' }), undefined, '"default" switches the role default off');
  assert.equal(thinkingFor('judge_scenes', { AI_THINKING_JUDGE_SCENES: 'high' }), 'high');
  assert.equal(thinkingFor('judge', {}), undefined, 'the whole-lesson review is not given a level');
  assert.equal(thinkingFor('judge', {}, 'default'), undefined);
});

test('the reviewer asks for low thinking when it scores scenes and sends nothing when it reviews the lesson', async () => {
  const { reviewScenes, reviewLesson } = await import('../src/stage/review.mjs');
  const sent = [];
  const rows = (n) => Array.from({ length: n }, (_, i) => ({ n: i + 1, scores: { accuracy: 5, clarity: 5, concreteness: 5, flow: 5, focus: 5 }, issues: [], fix: '' }));
  globalThis.fetch = async (u, init) => {
    const body = JSON.parse(init.body); sent.push(body.generationConfig);
    const text = JSON.stringify(/"n":1/.test(body.contents[0].parts[0].text) && !/repeats/.test(body.contents[0].parts[0].text) ? rows(2) : { summary: 'ok', coverage: [], repeats: [], order: [] });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 5 } }), { status: 200 });
  };
  const plan = { objectives: ['a thing'], scenes: [{ kind: 'define', topic: 't', objectives: [1] }, { kind: 'recap', topic: 't', objectives: [1] }] };
  const scenes = [{ narration: 'One. Two three four.' }, { narration: 'Five. Six seven eight.' }];
  const args = { lessonTitle: 'L', source: { text: 'x'.repeat(400) }, plan, scenes, kinds: ['define', 'recap'], env: ENV };
  await reviewScenes(args);
  await reviewLesson(args);
  assert.deepEqual(sent[0].thinkingConfig, { thinkingLevel: 'low' }, 'scene scoring');
  assert.equal(sent[1].thinkingConfig, undefined, 'lesson review');
});

test('on Groq the thinking level sets the reasoning effort that fills the daily token budget; GROQ_REASONING still wins', async () => {
  const { reasoningEffortFor } = await import('../src/ai.mjs');
  assert.deepEqual(['minimal', 'low', 'medium', 'high', undefined].map(reasoningEffortFor), ['low', 'low', 'medium', 'high', 'medium']);
  const sent = [];
  globalThis.fetch = async (u, init) => { sent.push(JSON.parse(init.body).reasoning_effort); return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }], usage: {} }), { status: 200 }); };
  const env = { AI_RETRY_BASE_MS: '1', AI_SHARED_QUOTA: 'off', AI_REGISTRY: 'off', AI_JUDGE: 'groq:openai/gpt-oss-120b', GROQ_API_KEY: 'g', AI_LIMITS: JSON.stringify({ groq: { rpm: 1e6, tpm: 1e9, rpd: 1e9, tpd: 1e12, concurrency: 8 } }) };
  await complete('judge', 'x', { json: true, env });                                   // a plain call: the usual effort
  await complete('judge', 'x', { json: true, env, thinking: 'low' });                  // scene scoring
  await complete('judge', 'x', { json: true, env: { ...env, GROQ_REASONING: 'high' }, thinking: 'low' });
  assert.deepEqual(sent, ['medium', 'low', 'high']);
});

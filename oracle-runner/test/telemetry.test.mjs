import { test } from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { withTelemetry, record, stage, mark } from '../src/telemetry.mjs';

test('with no recorder active, recording and timing do nothing and never throw', async () => {
  record({ role: 'script', provider: 'gemini', model: 'm', ms: 5, inChars: 40, outChars: 40, ok: true });
  assert.equal(await stage('plan', async () => 7), 7);
});

test('a job gets the calls, models, stage times and list-price cost of what it did', async () => {
  const prices = { 'groq:openai/gpt-oss-120b': [0.15, 0.6] };
  const { result, stats } = await withTelemetry(async () => {
    await stage('plan', async () => { record({ role: 'script', provider: 'gemini', model: 'g1', ms: 2000, inChars: 4000, outChars: 2000, ok: true }); });
    await stage('write', async () => {
      record({ role: 'script', provider: 'gemini', model: 'g1', ms: 3000, inChars: 8000, outChars: 4000, ok: true });
      record({ role: 'script', provider: 'groq', model: 'openai/gpt-oss-120b', ms: 1000, inChars: 4000, outChars: 4000, ok: true });
      record({ role: 'judge', provider: 'cloudflare', model: 'c1', ms: 100, inChars: 100, outChars: 0, ok: false, status: 429 });
    });
    await stage('write', async () => {});
    return 'done';
  }, prices);
  assert.equal(result, 'done');
  assert.equal(stats.calls, 3); assert.equal(stats.failedCalls, 1);
  assert.deepEqual(stats.failedBy, { 'cloudflare:c1 (429)': 1 });
  assert.equal(stats.byRole.script.calls, 3); assert.equal(stats.byRole.judge, undefined, 'a failed call is not counted as work done');
  assert.equal(stats.byModel['gemini:g1'].calls, 2); assert.equal(stats.byModel['gemini:g1'].tokensIn, 3000);
  assert.equal(stats.aiSeconds, 6);
  assert.deepEqual(stats.stages.map(s => [s.name, s.runs]), [['plan', 1], ['write', 2]], 'a stage that runs twice adds up');
  assert.ok(stats.listUsd > 0 && stats.listUsd < 0.01, 'only models with a list price count; the free ones cost nothing');
});

test('a failing job still carries what it did, so a failure can be explained', async () => {
  await assert.rejects(withTelemetry(async () => { record({ role: 'script', provider: 'g', model: 'm', ms: 1, inChars: 4, outChars: 4, ok: true }); throw new Error('boom'); }),
    (e) => e.message === 'boom' && e.stats.calls === 1);
});

test('two jobs running at the same time keep their own counts', async () => {
  const run = (n) => withTelemetry(async () => { for (let i = 0; i < n; i++) { await new Promise(r => setTimeout(r, 1)); record({ role: 'x', provider: 'p', model: 'm', ms: 1, inChars: 4, outChars: 4, ok: true }); } });
  const [a, b] = await Promise.all([run(3), run(5)]);
  assert.equal(a.stats.calls, 3); assert.equal(b.stats.calls, 5);
});

test('mark() splits a job into stages, each ending where the next begins', async () => {
  const { stats } = await withTelemetry(async () => {
    mark('plan'); await new Promise(r => setTimeout(r, 20));
    mark('write'); await new Promise(r => setTimeout(r, 20));
    mark('plan'); await new Promise(r => setTimeout(r, 10));      // a stage that comes back adds up
    mark('review'); await new Promise(r => setTimeout(r, 5));
  });
  assert.deepEqual(stats.stages.map(s => s.name), ['plan', 'write', 'review']);
  assert.equal(stats.stages[0].runs, 2);
  mark('nobody is listening');                                       // outside a job: nothing happens
});

// The AI engine console on the worker: obeying the switches and caps set there, and reporting what the worker holds without ever sending a key.
import test from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { setRegistry, resetRegistry, isOff, capFor, refreshRegistry } from '../src/engine-registry.mjs';
import { complete, readiness, entriesFor, resetAiState, routeFor, usageOf, dayOf } from '../src/ai.mjs';
import { presence, buildSnapshot, runEngineCheck } from '../src/engine-report.mjs';

test.afterEach(() => { resetRegistry(); resetAiState(); });

const env = { GEMINI_API_KEY: 'g1-SECRET', GEMINI_API_KEY_2: 'g2-SECRET', GROQ_API_KEY: 'q1-SECRET', CF_ACCOUNT_ID: 'acc1', CF_API_TOKEN: 'tok1', AI_SHARED_QUOTA: 'off', AI_REGISTRY: 'off' };
const gem = (n) => entriesFor('gemini', 'gemini-3.1-flash-lite', env).find(e => e.account.n === n);

test('an account the console switched off is off, one it does not know is on, and a cap is read', () => {
  assert.equal(isOff(gem(1)), false);
  setRegistry([{ provider: 'gemini', slot: 2, enabled: false }, { provider: 'gemini', slot: 1, enabled: true, cap: 40 }]);
  assert.equal(isOff(gem(2)), true); assert.equal(isOff(gem(1)), false);
  assert.equal(capFor(gem(1)), 40); assert.equal(capFor(gem(2)), 0);
});

test('a daily cap from the console is a ceiling on that account, below the provider own limit', () => {
  const now = Date.now(), e = gem(1);
  usageOf(e).day = dayOf('gemini', now); usageOf(e).dayCount = 5;
  assert.equal(readiness(e, 1000, env, now).ok, true, 'the provider own limit (480 a day) is far away');
  setRegistry([{ provider: 'gemini', slot: 1, enabled: true, cap: 5 }]);
  const r = readiness(e, 1000, env, now);
  assert.equal(r.ok, false); assert.match(r.why, /daily request limit/);
  setRegistry([{ provider: 'gemini', slot: 1, enabled: true, cap: 6 }]);
  assert.equal(readiness(e, 1000, env, now).ok, true);
  assert.equal(readiness(gem(2), 1000, env, now).ok, true, 'another account is not held back by it');
});

test('when every account of a role is switched off the call says so instead of waiting forever', async () => {
  const route = routeFor('script', env);
  setRegistry(route.map(e => ({ provider: e.provider, slot: e.account.n, enabled: false })));
  await assert.rejects(complete('script', 'hello', { env }), /switched off in the engine console/);
});

test('with no Academy configured the registry is left alone, and a network failure keeps what is known', async () => {
  await refreshRegistry({}, async () => { throw new Error('should not be called'); });
  setRegistry([{ provider: 'groq', slot: 1, enabled: false }]);
  resetRegistry(); setRegistry([{ provider: 'groq', slot: 1, enabled: false }], 0);       // stale on purpose
  await refreshRegistry({ ACADEMY_ADMIN_BASE_URL: 'https://x/api/admin', ACADEMY_SERVICE_API_KEY: 'k' }, async () => { throw new Error('offline'); });
  assert.equal(isOff({ provider: 'groq', account: { n: 1 } }), true);
  resetRegistry();
  let asked;
  await refreshRegistry({ ACADEMY_ADMIN_BASE_URL: 'https://x/api/admin/', ACADEMY_SERVICE_API_KEY: 'k' }, async (url, o) => { asked ||= [url, o.headers.Authorization]; return { ok: true, json: async () => ({ accounts: [{ provider: 'gemini', slot: 2, enabled: false }] }) }; });
  assert.deepEqual(asked, ['https://x/api/admin/academy/ai-engine?registry=1', 'Bearer k']);
  assert.equal(isOff(gem(2)), true);
});

test('the report lists which key variables are present, by name, and never a value', async () => {
  const p = presence(env);
  assert.deepEqual(p.find(a => a.provider === 'gemini' && a.slot === 2), { provider: 'gemini', slot: 2, vars: ['GEMINI_API_KEY_2'], present: true, source: 'secret' });
  assert.equal(p.find(a => a.provider === 'cloudflare' && a.slot === 1).present, true);
  assert.equal(p.find(a => a.provider === 'meta' && a.slot === 1).present, false);          // slot 1 is always listed, so a missing provider shows as missing
  assert.equal(p.some(a => a.provider === 'gemini' && a.slot === 3), false);
  const snap = await buildSnapshot(env, { probe: async () => ({ ok: true, ms: 120 }), workerId: 'w1' });
  const text = JSON.stringify(snap);
  assert.doesNotMatch(text, /SECRET|tok1|acc1/);
});

test('one live request is made per account, and its answer is shared by that account\'s models', async () => {
  const probed = [];
  const snap = await buildSnapshot(env, { probe: async (e) => { probed.push(`${e.provider}#${e.account.n}`); return e.provider === 'gemini' && e.account.n === 2 ? { ok: false, ms: 80, error: 'API key not valid' } : { ok: true, ms: 100 }; }, workerId: 'w1' });
  assert.equal(new Set(probed).size, probed.length, 'no account is probed twice');
  assert.ok(probed.includes('gemini#1') && probed.includes('gemini#2') && probed.includes('groq#1') && probed.includes('cloudflare#1'));
  const bad = snap.entries.filter(e => e.provider === 'gemini' && e.slot === 2);
  assert.ok(bad.length >= 1 && bad.every(e => e.ok === false && /not valid/.test(e.error)));
  assert.ok(snap.entries.filter(e => e.provider === 'gemini' && e.slot === 1).every(e => e.ok === true));
  assert.ok(snap.routes.script.length >= 2 && snap.entries.every(e => e.roles.length));
  assert.equal(snap.workerId, 'w1');
});

test('an account switched off is not probed, and a rented GPU model never is', async () => {
  setRegistry([{ provider: 'gemini', slot: 2, enabled: false }]);
  const probed = [];
  await buildSnapshot({ ...env, MODAL_LLM_URL: 'https://x', MODAL_LLM_KEY: 'k', AI_SCRIPT: 'gemini:gemini-3.1-flash-lite,modal:llm' }, { probe: async (e) => { probed.push(`${e.provider}#${e.account.n}`); return { ok: true, ms: 1 }; } });
  assert.ok(!probed.includes('gemini#2')); assert.ok(!probed.some(x => x.startsWith('modal')));
});

test('the check job sends the snapshot and says how many accounts work', async () => {
  let sent;
  const r = await runEngineCheck({}, { setStep() {} }, {
    call: async (path, o) => { sent = [path, o.body.action]; return {}; },
    build: async () => ({ reportedAt: 'x', workerId: 'w', accounts: [{ present: true }, { present: false }], entries: [{ ok: true }, { ok: false }, { ok: null }], routes: {} }),
  });
  assert.deepEqual(sent, ['/academy/ai-engine', 'report']);
  assert.deepEqual(r, { checked: 3, working: 1, failing: 1, accountsPresent: 1 });
});

// ---------------------------------------------------------------- keys stored in the console
import { applyKeys, vaultNames } from '../src/engine-registry.mjs';

test('a stored key is put in the environment under the name the worker reads, and replaces a secret of that name while it is stored', () => {
  const e = { GEMINI_API_KEY: 'from-secret' };
  applyKeys([{ provider: 'gemini', slot: 1, values: { GEMINI_API_KEY: 'from-vault' } }, { provider: 'gemini', slot: 2, values: { GEMINI_API_KEY_2: 'second' } }], e);
  assert.equal(e.GEMINI_API_KEY, 'from-vault'); assert.equal(e.GEMINI_API_KEY_2, 'second');
  assert.deepEqual([...vaultNames()].sort(), ['GEMINI_API_KEY', 'GEMINI_API_KEY_2']);
  // slot 2 is removed from the vault, slot 1 too: the original secret comes back and the other name goes
  applyKeys([], e);
  assert.equal(e.GEMINI_API_KEY, 'from-secret'); assert.equal('GEMINI_API_KEY_2' in e, false);
  assert.equal(vaultNames().size, 0);
});

test('only well-formed names and text values are taken', () => {
  const e = {};
  applyKeys([{ values: { 'lower_case': 'x', 'PATH;rm': 'x', GROQ_API_KEY: 12, EMPTY_KEY_NAME: '', GEMINI_API_KEY_3: 'ok' } }, null, { values: null }], e);
  assert.deepEqual(Object.keys(e), ['GEMINI_API_KEY_3']);
});

test('the refresh fetches the switches and the keys together, can be forced, and a failure keeps what is in place', async () => {
  const e = { ACADEMY_ADMIN_BASE_URL: 'https://x/api/admin', ACADEMY_SERVICE_API_KEY: 'svc' };
  const asked = [];
  const fetcher = async (url) => {
    asked.push(url.replace('https://x/api/admin', ''));
    return { ok: true, json: async () => (url.includes('keys=1') ? { keys: [{ provider: 'gemini', slot: 2, values: { GEMINI_API_KEY_2: 'k2' } }] } : { accounts: [{ provider: 'gemini', slot: 2, enabled: false }] }) };
  };
  await refreshRegistry(e, fetcher);
  assert.deepEqual(asked, ['/academy/ai-engine?registry=1', '/academy/ai-engine?keys=1']);
  assert.equal(e.GEMINI_API_KEY_2, 'k2'); assert.equal(isOff({ provider: 'gemini', account: { n: 2 } }), true);
  await refreshRegistry(e, async () => { throw new Error('should be inside the five minutes'); });      // not asked again so soon
  await refreshRegistry(e, async () => { throw new Error('offline'); }, { force: true });                  // forced, but the network is down: what is in place stays
  assert.equal(e.GEMINI_API_KEY_2, 'k2');
  assert.equal(asked.length, 2);
});

test('the report says which accounts run on a key from the console and which on the worker\'s own secret, and never carries a value', () => {
  const e = { GEMINI_API_KEY: 'secret-one', AI_REGISTRY: 'off' };
  applyKeys([{ values: { GEMINI_API_KEY_2: 'vault-two' } }], e);
  const p = presence(e);
  assert.equal(p.find(a => a.provider === 'gemini' && a.slot === 2).source, 'vault');
  assert.equal(p.find(a => a.provider === 'gemini' && a.slot === 1).source, 'secret');
  assert.doesNotMatch(JSON.stringify(p), /secret-one|vault-two/);
});

// ---------------------------------------------------------------- jobs that run out of the free AI limit, and the crash with no model call
import { aiLabel, deferIfExhausted } from '../src/cloud/video-edit.mjs';
import { untilPacificMidnight, untilReset } from '../src/ai.mjs';

test('a script that needed no model call (every scene kept) is labelled, not a crash', () => {
  assert.equal(aiLabel({ provider: 'gemini', model: 'gemini-3.1-flash-lite' }), 'gemini:gemini-3.1-flash-lite');
  assert.match(aiLabel(null), /no model call/);
  assert.match(aiLabel(undefined), /no model call/);
  assert.match(aiLabel({}), /no model call/);
});

test('a job that ran out of the free AI limit goes back in the queue for later; any other failure still fails', async () => {
  const sent = [];
  const patch = async (id, body) => { sent.push([id, body]); };
  const retryAt = new Date(Date.now() + 6 * 3600_000).toISOString();
  const e = Object.assign(new Error('AI capacity is used up'), { code: 'AI_EXHAUSTED', retryAt });
  assert.equal(await deferIfExhausted('j1', e, patch), true);
  assert.equal(sent[0][0], 'j1'); assert.equal(sent[0][1].status, 'queued'); assert.equal(sent[0][1].runAfter, retryAt);
  assert.match(sent[0][1].progress.step, /Waiting for the free AI limit to start again/);
  assert.equal(await deferIfExhausted('j2', new Error('the model returned nonsense'), patch), false);
  assert.equal(await deferIfExhausted('j3', Object.assign(new Error('x'), { code: 'AI_EXHAUSTED' }), patch), false, 'no time to wait until: it fails');
  assert.equal(sent.length, 1);
  assert.equal(await deferIfExhausted('j4', e, async () => { throw new Error('the queue is unreachable'); }), false, 'if it cannot be put back it fails, as before');
});

test('Google\'s daily limit starts again at midnight Pacific time, others at midnight UTC', () => {
  const h = (ms) => Math.round(ms / 360_000) / 10;
  assert.equal(h(untilPacificMidnight(new Date('2026-12-06T14:10:00Z'))), 17.8);     // winter: 08:00 UTC
  assert.equal(h(untilPacificMidnight(new Date('2026-07-01T14:10:00Z'))), 16.8);     // summer: 07:00 UTC
  assert.equal(h(untilPacificMidnight(new Date('2026-12-06T07:59:00Z'))), 0);        // a minute before the reset
  assert.ok(untilReset('gemini') > 0 && untilReset('gemini') <= 86_401_000);
  assert.notEqual(Math.round(untilReset('gemini') / 60000), Math.round(untilReset('groq') / 60000));
});

test('when the only models left cannot take the prompt and the rest are limited, the call says the quota is used up (so a job can wait)', async () => {
  const env = { GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q', AI_SHARED_QUOTA: 'off', AI_REGISTRY: 'off', AI_SCRIPT: 'gemini:gemini-3.1-flash-lite,groq:openai/gpt-oss-120b', AI_MAX_WAIT_MS: '1000' };
  const now = Date.now(), g = entriesFor('gemini', 'gemini-3.1-flash-lite', env)[0];
  usageOf(g).day = dayOf('gemini', now); usageOf(g).dayCount = 480;          // Gemini has used its whole day
  const err = await complete('script', 'x'.repeat(60_000), { env }).catch(e => e);               // a prompt too big for Groq's per-minute limit
  assert.equal(err.code, 'AI_EXHAUSTED'); assert.ok(err.retryAt && Date.parse(err.retryAt) > now);
});

import { misspelled } from '../src/stage/spell.mjs';
test('the front of a hyphenated word is a prefix, not a word that was cut off, but a lone cut-off fragment is still caught', () => {
  assert.deepEqual(misspelled('Send the pre-approval and the non-binding quote to the co-signer.'), []);
  assert.deepEqual(misspelled('A self-service step, then a re-check.'), []);
  assert.deepEqual(misspelled('The pre- signature step'), ['pre']);                   // a dangling prefix with nothing after it
  assert.deepEqual(misspelled('Review the pre step'), ['pre']);                         // "pre" on its own is a cut-off word
  assert.ok(misspelled('Review the zzzqx-approval step').includes('zzzqx'));            // a real misspelling after a hyphen is still found
});

test('both Google Flash Lite models serve script, analyze and outline, so one project gives twice the requests; small jobs have their own lane', () => {
  const env = { GEMINI_API_KEY: 'g', GEMINI_API_KEY_2: 'g2', AI_REGISTRY: 'off' };
  for (const role of ['script', 'analyze', 'outline']) {
    const keys = routeFor(role, env).map(e => e.key);
    assert.deepEqual(keys.filter(k => /gemini/.test(k)).slice(0, 4), ['gemini:gemini-3.1-flash-lite', 'gemini#2:gemini-3.1-flash-lite', 'gemini:gemini-3.5-flash-lite', 'gemini#2:gemini-3.5-flash-lite'].filter(k => keys.includes(k)), role);
    assert.ok(keys.indexOf('gemini:gemini-3.5-flash-lite') > keys.indexOf('gemini:gemini-3.1-flash-lite'), `${role}: 3.1 first, 3.5 right after`);
  }
  const small = routeFor('small', env).map(e => e.key);
  assert.equal(small[0], 'gemini:gemini-3.5-flash-lite', 'small jobs use the second Flash Lite allowance and leave 3.1 for the scripts');
  assert.ok(small.some(k => /gemma-4-26b/.test(k)) && !/gemma/.test(small[0]), 'Gemma is only a last resort: measured slow and unreliable on the free API');
  assert.ok(routeFor('fast', env).some(e => /gemma-4-26b/.test(e.key)));
});

test('the reviewer pool: the Gemini Flash models that scored a real script, never the writers, never Gemma; our own Modal model is a separate last stage', () => {
  const env = { GEMINI_API_KEY: 'g', GEMINI_API_KEY_2: 'g2', MODAL_LLM_URL: 'https://x.modal.run', MODAL_LLM_KEY: 'k', AI_REGISTRY: 'off' };
  const judge = routeFor('judge', env).map(e => e.key).filter(k => /gemini/.test(k));
  const models = [...new Set(judge.map(k => k.split(':')[1]))];
  assert.deepEqual(models, ['gemini-3.5-flash', 'gemini-3.6-flash', 'gemini-3-flash-preview', 'gemini-2.5-flash', 'gemini-3.7-flash', 'gemini-3.8-flash'], 'fast and close to the independent baseline first, then the lenient but quick 2.5 Flash, and the two that needed about 150 s last');
  assert.ok(judge.includes('gemini#2:gemini-3.5-flash'), 'both Google projects add their own allowance');
  assert.ok(!judge.some(k => /flash-lite|gemma/.test(k)), 'the writers (Flash Lite) and the Gemma models that timed out are not reviewers');
  assert.deepEqual(routeFor('judge_paid', env).map(e => e.provider), ['modal']);
  assert.equal(routeFor('judge_paid', { AI_REGISTRY: 'off' }).length, 0, 'no Modal model connected: no paid stage');
  assert.ok(!routeFor('judge', env).some(e => e.provider === 'modal'), 'the paid model is never in the free chain');
  const strong = routeFor('script_strong', env).map(e => e.key);
  assert.ok(strong.indexOf('gemini:gemini-3.6-flash') >= 0, 'a scene that fails twice can be escalated to a bigger free Gemini model when Groq is out');
});

test('Google counts its day from midnight Pacific time, every other provider from midnight UTC', () => {
  assert.equal(dayOf('gemini', Date.parse('2026-12-07T07:30:00Z')), '2026-12-06');      // winter: Pacific is UTC-8, so 07:30 UTC is still yesterday there
  assert.equal(dayOf('gemini', Date.parse('2026-12-07T08:30:00Z')), '2026-12-07');
  assert.equal(dayOf('gemini#2', Date.parse('2026-07-01T06:30:00Z')), '2026-06-30');    // summer: UTC-7
  assert.equal(dayOf('gemini', Date.parse('2026-07-01T07:30:00Z')), '2026-07-01');
  assert.equal(dayOf('groq', Date.parse('2026-12-07T07:30:00Z')), '2026-12-07');
});

test('the engine starts the new Gemini day when Google does: full at 07:30 UTC, free again at 08:30 UTC', () => {
  resetAiState();
  const env = { GEMINI_API_KEY: 'g', AI_SHARED_QUOTA: 'off', AI_REGISTRY: 'off' };
  const g = entriesFor('gemini', 'gemini-3.1-flash-lite', env)[0];
  usageOf(g).day = '2026-12-06'; usageOf(g).dayCount = 480;
  assert.equal(readiness(g, 1000, env, Date.parse('2026-12-07T07:30:00Z')).ok, false, 'still the 6 December of Google: the day is used up');
  assert.equal(readiness(g, 1000, env, Date.parse('2026-12-07T08:30:00Z')).ok, true, 'the 7 December of Google has started');
});

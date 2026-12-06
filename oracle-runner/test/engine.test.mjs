// The AI engine console on the worker: obeying the switches and caps set there, and reporting what the worker holds without ever sending a key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setRegistry, resetRegistry, isOff, capFor, refreshRegistry } from '../src/engine-registry.mjs';
import { complete, readiness, entriesFor, resetAiState, routeFor, usageOf } from '../src/ai.mjs';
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
  usageOf(e).day = new Date(now).toISOString().slice(0, 10); usageOf(e).dayCount = 5;
  assert.equal(readiness(e, 1000, env, now).ok, true, 'the provider own limit (450 a day) is far away');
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

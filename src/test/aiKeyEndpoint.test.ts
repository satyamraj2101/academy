// @vitest-environment node
// The real endpoint code (ai-engine.ts) run against a small in-memory database: who may add a key, what is stored, what is ever sent back.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const ctx = vi.hoisted(() => ({ admin: { role: 'superadmin', email: 'boss@x.com', permissions: [] } as any, db: null as any, log: [] as any[], testResult: { ok: true, ms: 120, message: 'The provider accepted the key.' } as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({
  ...(await orig<any>()),
  verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }),
  hasPermission: () => true,
  logAdminAction: async (...a: any[]) => { ctx.log.push(a); },
}));
vi.mock('../../functions/api/admin/academy/_keyTest', () => ({ testKey: async () => ctx.testResult, testRequest: () => null }));

import { onRequestGet, onRequestPost } from '../../functions/api/admin/academy/ai-engine';
import { forgetVaultCache } from '../../functions/api/admin/academy/_keyVaultStore';

// A tiny stand-in for D1: only the statements about the vault and the account list.
function fakeDb() {
  const keys: any[] = [], accounts: any[] = [];
  const run = (sql: string, a: any[], mode: 'first' | 'all' | 'run') => {
    const q = sql.replace(/\s+/g, ' ').trim();
    const ret = (rows: any[]) => (mode === 'first' ? rows[0] ?? null : mode === 'all' ? { results: rows } : { meta: { changes: 1 } });
    if (/^SELECT id, ciphertext, iv FROM academy_ai_keys WHERE provider = \? AND slot = \?/.test(q)) return ret(keys.filter(k => k.provider === a[0] && k.slot === a[1]));
    if (/^SELECT provider, slot, ciphertext, iv FROM academy_ai_keys WHERE provider = \?/.test(q)) return ret(keys.filter(k => k.provider === a[0]));
    if (/^SELECT provider, slot, ciphertext, iv FROM academy_ai_keys/.test(q)) return ret(keys);
    if (/^SELECT provider, slot, last4/.test(q)) return ret(keys.map(k => ({ ...k, added_by: k.added_by, last_test_ok: k.last_test_ok })));
    if (/^INSERT INTO academy_ai_keys/.test(q)) { keys.push({ id: a[0], provider: a[1], slot: a[2], ciphertext: a[3], iv: a[4], last4: a[5], added_by: a[6], added_at: a[7], last_test_at: a[8], last_test_ok: a[9], last_test_ms: a[10], last_test_message: a[11], replaced_at: null }); return ret([]); }
    if (/^UPDATE academy_ai_keys SET ciphertext/.test(q)) { const k = keys.find(x => x.id === a[9])!; Object.assign(k, { ciphertext: a[0], iv: a[1], last4: a[2], replaced_by: a[3], replaced_at: a[4], last_test_at: a[5], last_test_ok: a[6], last_test_ms: a[7], last_test_message: a[8] }); return ret([]); }
    if (/^UPDATE academy_ai_keys SET last_test_at/.test(q)) { const k = keys.find(x => x.id === a[4])!; Object.assign(k, { last_test_at: a[0], last_test_ok: a[1], last_test_ms: a[2], last_test_message: a[3] }); return ret([]); }
    if (/^DELETE FROM academy_ai_keys WHERE id/.test(q)) { const i = keys.findIndex(x => x.id === a[0]); if (i >= 0) keys.splice(i, 1); return ret([]); }
    if (/^SELECT id, label FROM academy_ai_accounts WHERE provider = \? AND slot = \?/.test(q)) return ret(accounts.filter(x => x.provider === a[0] && x.slot === a[1]));
    if (/^INSERT INTO academy_ai_accounts/.test(q)) { accounts.push({ id: a[0], provider: a[1], slot: a[2], label: a[3] }); return ret([]); }
    if (/^UPDATE academy_ai_accounts SET label/.test(q)) { accounts.find(x => x.id === a[3])!.label = a[0]; return ret([]); }
    throw new Error(`the fake database does not know: ${q.slice(0, 90)}`);
  };
  const db = { prepare: (sql: string) => ({ bind: (...a: any[]) => ({ first: async () => run(sql, a, 'first'), all: async () => run(sql, a, 'all'), run: async () => run(sql, a, 'run') }) }) };
  return { db, keys, accounts };
}

const MASTER = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
const GEM = 'AIza' + 'Q'.repeat(30) + 'wXyZ', GEM2 = 'AIza' + 'R'.repeat(30) + 'abCd';
const post = async (body: any, env: any = { KEYVAULT_MASTER_KEY: MASTER }) => {
  const res = await onRequestPost({ request: new Request('https://x/api/admin/academy/ai-engine', { method: 'POST', body: JSON.stringify(body) }), env, waitUntil: () => {} } as any);
  return { status: res.status, text: await res.text() };
};
const save = (slot: number, key: string, extra: any = {}) => post({ action: 'save-key', provider: 'gemini', slot, values: { [slot === 1 ? 'GEMINI_API_KEY' : `GEMINI_API_KEY_${slot}`]: key }, ...extra });
const worker = async (as: any) => { ctx.admin = as; const res = await onRequestGet({ request: new Request('https://x/api/admin/academy/ai-engine?keys=1'), env: { KEYVAULT_MASTER_KEY: MASTER } } as any); return { status: res.status, text: await res.text(), cache: res.headers.get('Cache-Control') }; };

let fake: ReturnType<typeof fakeDb>;
beforeEach(() => { fake = fakeDb(); ctx.db = fake.db; ctx.log = []; ctx.admin = { role: 'superadmin', email: 'boss@x.com', permissions: [] }; ctx.testResult = { ok: true, ms: 120, message: 'The provider accepted the key.' }; forgetVaultCache(); });

describe('adding a key', () => {
  it('stores it encrypted, lists the account, and sends back only its last four characters', async () => {
    const r = await save(2, ` "${GEM}" `, { label: 'Aditya project' });
    expect(r.status).toBe(201);
    const body = JSON.parse(r.text);
    expect(body).toMatchObject({ ok: true, replaced: false, last4: 'wXyZ', test: { ok: true } });
    expect(r.text).not.toContain(GEM);
    expect(fake.keys).toHaveLength(1);
    expect(JSON.stringify(fake.keys)).not.toContain('QQQQ');                       // what is in the database is not the key
    expect(fake.keys[0]).toMatchObject({ provider: 'gemini', slot: 2, last4: 'wXyZ', added_by: 'boss@x.com', last_test_ok: 1 });
    expect(fake.accounts).toEqual([{ id: expect.any(String), provider: 'gemini', slot: 2, label: 'Aditya project' }]);
    expect(JSON.stringify(ctx.log)).not.toContain('QQQQ');                          // the audit log names the account and the last four, never the key
    expect(ctx.log.some(l => l[1] === 'boss@x.com' && /ai_key\.add/.test(l[2]))).toBe(true);
  });
  it('refuses anyone who is not a superadmin, and stores nothing', async () => {
    ctx.admin = { role: 'admin', email: 'helper@x.com', permissions: ['academy'] };
    const r = await save(2, GEM);
    expect(r.status).toBe(403); expect(r.text).toMatch(/Only a superadmin/);
    expect(fake.keys).toHaveLength(0);
    ctx.admin = { role: 'service', email: 'worker' };
    expect((await save(2, GEM)).status).toBe(403);
  });
  it('says the vault is not set up when the master key is missing or wrong', async () => {
    const r = await post({ action: 'save-key', provider: 'gemini', slot: 2, values: { GEMINI_API_KEY_2: GEM } }, {});
    expect(r.status).toBe(503); expect(r.text).toMatch(/not set up/);
    expect((await post({ action: 'save-key', provider: 'gemini', slot: 2, values: { GEMINI_API_KEY_2: GEM } }, { KEYVAULT_MASTER_KEY: 'short' })).status).toBe(503);
    expect(fake.keys).toHaveLength(0);
  });
  it('checks the shape before it asks the provider, and does not repeat the value in the error', async () => {
    const r = await save(2, 'AIza-short');
    expect(r.status).toBe(400); expect(r.text).toMatch(/too short/); expect(r.text).not.toContain('AIza-short');
    expect((await post({ action: 'save-key', provider: 'groq', slot: 2, values: { GROQ_API_KEY_2: 'gsk_' + 'a'.repeat(30) } })).text).toMatch(/forbid/);
    expect((await post({ action: 'save-key', provider: 'nope', slot: 1, values: {} })).status).toBe(400);
    expect(fake.keys).toHaveLength(0);
  });
  it('does not keep a key the provider refused', async () => {
    ctx.testResult = { ok: false, ms: 80, message: 'The provider refused the key (400): API key not valid.' };
    const r = await save(2, GEM);
    expect(r.status).toBe(422); expect(JSON.parse(r.text).error).toMatch(/refused the key/);
    expect(fake.keys).toHaveLength(0); expect(fake.accounts).toHaveLength(0);
  });
  it('keeps a key the provider could not check, and says it is not verified', async () => {
    ctx.testResult = { ok: null, ms: 0, message: 'The provider did not answer in 15 seconds. Try again in a minute.' };
    const r = await save(3, GEM);
    expect(r.status).toBe(201); expect(fake.keys[0].last_test_ok).toBeNull();
  });
  it('refuses the same key in two slots, because it would be counted as two accounts', async () => {
    await save(2, GEM);
    const r = await save(3, GEM);
    expect(r.status).toBe(409); expect(r.text).toMatch(/already stored for Google Gemini, slot 2/);
    expect(fake.keys).toHaveLength(1);
    expect((await save(3, GEM2)).status).toBe(201);
  });
  it('replaces the key of a slot, keeping one record', async () => {
    await save(2, GEM); const before = fake.keys[0].ciphertext;
    const r = await save(2, GEM2);
    expect(r.status).toBe(200); expect(JSON.parse(r.text)).toMatchObject({ replaced: true, last4: 'abCd' });
    expect(fake.keys).toHaveLength(1); expect(fake.keys[0].ciphertext).not.toBe(before); expect(fake.keys[0].replaced_at).toBeTruthy();
    expect(ctx.log.some(l => /ai_key\.replace/.test(l[2]))).toBe(true);
  });
});

describe('what a worker receives', () => {
  it('gets the keys opened, for the service key only, and never cached', async () => {
    await save(2, GEM);
    await post({ action: 'save-key', provider: 'cloudflare', slot: 1, values: { CF_ACCOUNT_ID: 'a'.repeat(32), CF_API_TOKEN: 'cf-token-value-1234567890' } });
    const w = await worker({ role: 'service', email: 'worker' });
    expect(w.status).toBe(200); expect(w.cache).toBe('no-store');
    const keys = JSON.parse(w.text).keys;
    expect(keys).toEqual(expect.arrayContaining([{ provider: 'gemini', slot: 2, values: { GEMINI_API_KEY_2: GEM } }, { provider: 'cloudflare', slot: 1, values: { CF_ACCOUNT_ID: 'a'.repeat(32), CF_API_TOKEN: 'cf-token-value-1234567890' } }]));
  });
  it('is refused to a person, even a superadmin, and to an ordinary admin', async () => {
    await save(2, GEM);
    for (const as of [{ role: 'superadmin', email: 'boss@x.com' }, { role: 'admin', email: 'a@x.com' }]) { const w = await worker(as); expect(w.status).toBe(403); expect(w.text).not.toContain('AIza'); }
  });
  it('gets nothing for a key that cannot be opened (the master key changed) instead of an error', async () => {
    await save(2, GEM);
    ctx.admin = { role: 'service', email: 'worker' };
    const res = await onRequestGet({ request: new Request('https://x/api/admin/academy/ai-engine?keys=1'), env: { KEYVAULT_MASTER_KEY: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))) } } as any);
    expect(JSON.parse(await res.text())).toEqual({ keys: [] });
  });
});

describe('testing and removing', () => {
  it('tests a stored key and records the result', async () => {
    await save(2, GEM);
    ctx.testResult = { ok: false, ms: 40, message: 'The provider refused the key (403).' };
    const r = await post({ action: 'test-key', provider: 'gemini', slot: 2 });
    expect(JSON.parse(r.text).test.ok).toBe(false);
    expect(fake.keys[0]).toMatchObject({ last_test_ok: 0, last_test_message: 'The provider refused the key (403).' });
    expect((await post({ action: 'test-key', provider: 'gemini', slot: 5 })).status).toBe(404);
  });
  it('removes a key, so a worker no longer receives it', async () => {
    await save(2, GEM);
    expect((await post({ action: 'delete-key', provider: 'gemini', slot: 2 })).status).toBe(200);
    expect(fake.keys).toHaveLength(0);
    expect(JSON.parse((await worker({ role: 'service', email: 'w' })).text).keys).toEqual([]);
    expect(ctx.log.some(l => /ai_key\.delete/.test(l[2]))).toBe(true);
    ctx.admin = { role: 'superadmin', email: 'boss@x.com' };                          // the worker's call above changed who is asking
    expect((await post({ action: 'delete-key', provider: 'gemini', slot: 2 })).status).toBe(404);
  });
});

// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { fieldsFor, normalizeValue, validateKeyValues, last4, masterKeyProblem, sealValues, openValues } from '../../functions/api/admin/academy/_keyVault';
import { testKey, testRequest } from '../../functions/api/admin/academy/_keyTest';

const master = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
const GEM = 'AIza' + 'x'.repeat(35);

describe('what a pasted key may look like', () => {
  it('names the variables a slot needs the way the worker reads them', () => {
    expect(fieldsFor('gemini', 1).map(f => f.env)).toEqual(['GEMINI_API_KEY']);
    expect(fieldsFor('gemini', 4).map(f => f.env)).toEqual(['GEMINI_API_KEY_4']);
    expect(fieldsFor('cloudflare', 2).map(f => f.env)).toEqual(['CF_ACCOUNT_ID_2', 'CF_API_TOKEN_2']);
    expect(fieldsFor('modal', 1).map(f => f.env)).toEqual(['MODAL_LLM_URL', 'MODAL_LLM_KEY']);
  });
  it('cleans what a person pastes: spaces, quotes, "Bearer", invisible characters', () => {
    expect(normalizeValue('  "abc123"\n')).toBe('abc123');
    expect(normalizeValue('Bearer abc')).toBe('abc');
    expect(normalizeValue('\uFEFFabc\u200B')).toBe('abc');
    expect(normalizeValue(null)).toBe('');
  });
  it('accepts a good key and returns it cleaned', () => {
    expect(validateKeyValues('gemini', 2, { GEMINI_API_KEY_2: `  "${GEM}" ` })).toEqual({ ok: true, values: { GEMINI_API_KEY_2: GEM } });
  });
  it('says what is wrong without repeating the value', () => {
    const bad = (p: any, s: number, v: any) => (validateKeyValues(p, s, v) as any).error as string;
    expect(bad('gemini', 1, {})).toMatch(/empty/);
    expect(bad('gemini', 1, { GEMINI_API_KEY: 'short' })).toMatch(/too short/);
    expect(bad('gemini', 1, { GEMINI_API_KEY: 'sk-' + 'y'.repeat(40) })).toMatch(/does not look right.*AIza/);
    expect(validateKeyValues('gemini', 1, { GEMINI_API_KEY: 'AQ.' + 'Ab8RN6LcrTzHQTyMS3_hkIRyUz-1ylDxzFhcT' })).toMatchObject({ ok: true });   // Google's newer key format
    expect(bad('gemini', 1, { GEMINI_API_KEY: 'AQ' + 'x'.repeat(40) })).toMatch(/does not look right/);
    expect(bad('gemini', 1, { GEMINI_API_KEY: `${GEM} extra` })).toMatch(/space or a line break/);
    expect(bad('gemini', 1, { GEMINI_API_KEY: 'AIza' + 'z'.repeat(700) })).toMatch(/too long/);
    expect(bad('gemini', 10, { GEMINI_API_KEY_10: GEM })).toMatch(/1 to 9/);
    expect(validateKeyValues('groq', 2, { GROQ_API_KEY_2: 'gsk_' + 'a'.repeat(30) })).toMatchObject({ ok: true });       // several Groq keys are allowed (confirmed with Groq)
    expect(bad('cloudflare', 1, { CF_ACCOUNT_ID: 'z'.repeat(32), CF_API_TOKEN: 't'.repeat(40) })).toMatch(/32 letters and digits/);
    expect(bad('modal', 1, { MODAL_LLM_URL: 'http://x.modal.run', MODAL_LLM_KEY: 'k'.repeat(12) })).toMatch(/https/);
    for (const v of [{ GEMINI_API_KEY: 'AIza' + 'q'.repeat(10) }, { GEMINI_API_KEY: `${GEM} x` }]) expect(bad('gemini', 1, v)).not.toContain('qqqq');
  });
  it('takes Gemini keys in both formats Google issues (the older AIza and the newer AQ.)', () => {
    const NEW = 'AQ.' + 'Ab8RN6' + 'w'.repeat(44);
    expect(validateKeyValues('gemini', 2, { GEMINI_API_KEY_2: NEW })).toEqual({ ok: true, values: { GEMINI_API_KEY_2: NEW } });
    expect(validateKeyValues('gemini', 1, { GEMINI_API_KEY: GEM }).ok).toBe(true);
    const err = (validateKeyValues('gemini', 1, { GEMINI_API_KEY: 'AQ' + 'w'.repeat(40) }) as any).error as string;
    expect(err).toMatch(/does not look right.*AIza.*AQ\./);
    expect(err).not.toContain('wwww');
  });
  it('shows only the last four characters of the main secret', () => {
    expect(last4('gemini', 1, { GEMINI_API_KEY: GEM })).toBe('xxxx');
    expect(last4('cloudflare', 1, { CF_ACCOUNT_ID: 'a'.repeat(32), CF_API_TOKEN: 'tokentokentokentokenWXYZ' })).toBe('WXYZ');
    expect(last4('gemini', 1, { GEMINI_API_KEY: 'short' })).toBe('');
  });
});

describe('the vault encryption', () => {
  it('seals and opens a set of values', async () => {
    const m = master(), v = { CF_ACCOUNT_ID: 'a'.repeat(32), CF_API_TOKEN: 'secret-token-value-123456' };
    const sealed = await sealValues(m, 'cloudflare', 1, v);
    expect(sealed.ciphertext).not.toContain('secret-token'); expect(atob(sealed.ciphertext)).not.toContain('secret-token');
    expect(await openValues(m, 'cloudflare', 1, sealed)).toEqual(v);
  });
  it('gives different ciphertext each time, because every record has its own random start', async () => {
    const m = master(), a = await sealValues(m, 'gemini', 1, { GEMINI_API_KEY: GEM }), b = await sealValues(m, 'gemini', 1, { GEMINI_API_KEY: GEM });
    expect(a.ciphertext).not.toBe(b.ciphertext); expect(a.iv).not.toBe(b.iv);
  });
  it('opens nothing with the wrong master key, with a record moved to another slot, or with damage', async () => {
    const m = master(), sealed = await sealValues(m, 'gemini', 1, { GEMINI_API_KEY: GEM });
    expect(await openValues(master(), 'gemini', 1, sealed)).toBeNull();
    expect(await openValues(m, 'gemini', 2, sealed)).toBeNull();
    expect(await openValues(m, 'groq', 1, sealed)).toBeNull();
    const bytes = atob(sealed.ciphertext); const hurt = btoa(String.fromCharCode(bytes.charCodeAt(0) ^ 1) + bytes.slice(1));
    expect(await openValues(m, 'gemini', 1, { ...sealed, ciphertext: hurt })).toBeNull();
    expect(await openValues(m, 'gemini', 1, { ciphertext: 'not base64 !!', iv: sealed.iv })).toBeNull();
  });
  it('checks the master key setting', () => {
    expect(masterKeyProblem(undefined)).toMatch(/not set up/);
    expect(masterKeyProblem('')).toMatch(/not set up/);
    expect(masterKeyProblem('###')).toMatch(/not valid base64|32 random bytes/);
    expect(masterKeyProblem(btoa('too short'))).toMatch(/32 random bytes/);
    expect(masterKeyProblem(master())).toBe('');
  });
});

describe('trying a key before it is kept', () => {
  const answer = (status: number, body: any = {}) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
  it('asks for the model list, with the key where the provider expects it', () => {
    expect(testRequest('gemini', { GEMINI_API_KEY_2: GEM })).toEqual({ url: expect.stringContaining('generativelanguage.googleapis.com'), headers: { 'x-goog-api-key': GEM } });
    expect(testRequest('groq', { GROQ_API_KEY: 'gsk_abc' })!.headers.Authorization).toBe('Bearer gsk_abc');
    expect(testRequest('cloudflare', { CF_ACCOUNT_ID: 'a'.repeat(32), CF_API_TOKEN: 'tok' })!.url).toContain(`/accounts/${'a'.repeat(32)}/ai/`);
    expect(testRequest('cloudflare', { CF_ACCOUNT_ID: '../../x', CF_API_TOKEN: 'tok' })).toBeNull();            // nothing from the account id can change the address
    expect(testRequest('modal', { MODAL_LLM_URL: 'https://x', MODAL_LLM_KEY: 'k' })).toBeNull();
  });
  it('says works, refused, or could not tell', async () => {
    expect(await testKey('gemini', { GEMINI_API_KEY: GEM }, answer(200))).toMatchObject({ ok: true });
    expect(await testKey('gemini', { GEMINI_API_KEY: GEM }, answer(429))).toMatchObject({ ok: true });
    expect(await testKey('gemini', { GEMINI_API_KEY: GEM }, answer(400, { error: { message: 'API key not valid. Please pass a valid API key.' } }))).toMatchObject({ ok: false, message: expect.stringMatching(/refused the key \(400\).*API key not valid/) });
    expect(await testKey('groq', { GROQ_API_KEY: 'gsk_x' }, answer(401, { error: { message: 'Invalid API Key' } }))).toMatchObject({ ok: false });
    expect(await testKey('meta', { META_API_KEY: 'm'.repeat(20) }, answer(404))).toMatchObject({ ok: null });
    expect(await testKey('gemini', { GEMINI_API_KEY: GEM }, answer(503))).toMatchObject({ ok: null, message: expect.stringMatching(/503/) });
    expect(await testKey('gemini', { GEMINI_API_KEY: GEM }, (async () => { throw new Error('down'); }) as any)).toMatchObject({ ok: null, message: expect.stringMatching(/could not be reached/) });
    expect(await testKey('modal', { MODAL_LLM_URL: 'https://x', MODAL_LLM_KEY: 'k' })).toMatchObject({ ok: null });
  });
  it('never shows a key the provider echoed back in its error', async () => {
    const r = await testKey('gemini', { GEMINI_API_KEY: GEM }, answer(400, { error: { message: `Bad key ${GEM} rejected` } }));
    expect(r.message).not.toContain(GEM); expect(r.message).toContain('***');
  });
});

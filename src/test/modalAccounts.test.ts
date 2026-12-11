import { describe, it, expect, vi } from 'vitest';
import { accountIdOf, modalAccounts, cleanAccount, withAccount, claimAccount, kickAll } from '../../functions/api/admin/academy/_videoEdit';

const env = {
  MODAL_JOBS_URL: 'https://satyamraj620--academy-video-web.modal.run/kick', MODAL_JOBS_TOKEN: 'a',
  MODAL_JOBS_URL_2: 'https://adiroy12266--academy-video-web.modal.run/kick', MODAL_JOBS_TOKEN_2: 'b',
};

describe('Modal accounts a job can be sent to', () => {
  it('reads the account name from the wake address', () => {
    expect(accountIdOf('https://satyamraj620--academy-video-web.us-east.modal.run/kick')).toBe('satyamraj620');
    expect(accountIdOf('not a url')).toBe('');
  });
  it('lists each configured account once, never a token', () => {
    const list = modalAccounts(env);
    expect(list.map(a => a.id)).toEqual(['satyamraj620', 'adiroy12266']);
    expect(JSON.stringify(list)).not.toMatch(/"a"|"b"|token/i);
    expect(modalAccounts({})).toEqual([]);
    expect(modalAccounts({ ...env, MODAL_JOBS_URL_3: env.MODAL_JOBS_URL, MODAL_JOBS_TOKEN_3: 'c' })).toHaveLength(2);
  });
  it('accepts nothing, "any" or a configured account; refuses anything else', () => {
    for (const v of [undefined, null, '', 'any', 'AUTO']) expect(cleanAccount(env, v)).toEqual({ account: '' });
    expect(cleanAccount(env, 'AdiRoy12266')).toEqual({ account: 'adiroy12266' });
    expect(cleanAccount(env, 'someone-else')).toHaveProperty('error');
    expect(cleanAccount(env, 5)).toHaveProperty('error');
    expect(cleanAccount({}, 'satyamraj620')).toHaveProperty('error');
    expect((cleanAccount(env, 'x'.repeat(500)) as any).error.length).toBeLessThan(200);
  });
  it('pins a payload only when an account is chosen', () => {
    expect(withAccount({ a: 1 }, '')).toEqual({ a: 1 });
    expect(withAccount({ a: 1 }, 'adiroy12266')).toEqual({ a: 1, account: 'adiroy12266' });
  });
  it('a worker names its account as a plain word or not at all', () => {
    expect(claimAccount('AdiRoy12266')).toBe('adiroy12266');
    for (const v of [undefined, 5, '', "x'; DROP", 'a b', 'x'.repeat(41)]) expect(claimAccount(v)).toBe('');
  });
  it('wakes only the chosen account, or all when none is chosen', () => {
    const f = vi.fn(() => Promise.resolve({})); vi.stubGlobal('fetch', f);
    const up = (p: Promise<unknown>) => void p;
    expect(kickAll(env, up, 'adiroy12266')).toBe(1);
    expect((f.mock.calls[0] as any[])[0]).toContain('adiroy12266');
    expect(kickAll(env, up)).toBe(2);
    expect(kickAll(env, up, 'nobody')).toBe(0);
    vi.unstubAllGlobals();
  });
});

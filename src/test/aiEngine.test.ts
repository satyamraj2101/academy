import { describe, it, expect } from 'vitest';
import {
  PROVIDER_INFO, accountCapacity, scriptCapacity, renderCapacity, planBatch, validateAccount, quotaKey, parseQuotaKey, setupSteps, cleanSnapshot, LESSON, RENDER, MODAL_GPU_LIMIT, GPUS_PER_VIDEO,
  lessonsLeft, daysToClear, type AccountRow,
} from '../../functions/api/admin/academy/_aiEngine';

const acct = (provider: any, slot = 1, over: Partial<AccountRow> = {}): AccountRow => ({ provider, slot, enabled: true, ...over });

describe('how much one account can do', () => {
  it('works out lessons a day from calls and tokens, whichever is smaller', () => {
    expect(accountCapacity(acct('gemini'))).toMatchObject({ lessonsPerDay: Math.floor(960 / LESSON.calls), limitedBy: 'requests a day' });
    expect(accountCapacity(acct('groq'))).toMatchObject({ lessonsPerDay: 2, limitedBy: 'tokens a day' });
    expect(accountCapacity(acct('cloudflare')).lessonsPerDay).toBe(0);                    // under one lesson a day: the neurons run out first
  });
  it('lets the team cap an account lower, but never higher than the provider allows', () => {
    expect(accountCapacity(acct('gemini', 1, { cap: 100 }))).toMatchObject({ lessonsPerDay: 4, limitedBy: 'your daily cap' });
    expect(accountCapacity(acct('gemini', 1, { cap: 5000 })).lessonsPerDay).toBe(38);
  });
  it('counts nothing for an account that is off, broken, or only for evaluation', () => {
    expect(accountCapacity(acct('gemini', 1, { enabled: false }))).toMatchObject({ lessonsPerDay: 0, limitedBy: 'switched off' });
    expect(accountCapacity(acct('gemini', 1, { healthy: false }))).toMatchObject({ lessonsPerDay: 0, limitedBy: 'not working' });
    expect(accountCapacity(acct('nvidia')).lessonsPerDay).toBe(0);
  });
  it('treats a paid account as limited by budget, not by a daily limit', () => {
    expect(accountCapacity(acct('meta')).lessonsPerDay).toBe(Infinity);
    expect(accountCapacity(acct('meta', 1, { cap: 250 })).lessonsPerDay).toBe(10);
  });
});

describe('what all the accounts can do together', () => {
  it('adds up the free ones and flags paid capacity apart', () => {
    const c = scriptCapacity([acct('gemini'), acct('gemini', 2), acct('groq'), acct('meta'), acct('modal')]);
    expect(c.freeLessonsPerDay).toBe(38 + 38 + 2);
    expect(c.paidAvailable).toBe(true);
    expect(c.perAccount.some(a => a.provider === 'modal')).toBe(false);                    // the rented GPU is never part of the plan
    expect(scriptCapacity([acct('gemini', 1, { enabled: false })]).freeLessonsPerDay).toBe(0);
  });
  it('works out the rendering side from the workspaces and the credit', () => {
    expect(renderCapacity(1, 10)).toEqual({ workspaces: 1, parallel: 1, perHour: 13.3, perDay: 319, byCredit: 10 });
    expect(renderCapacity(2, null)).toMatchObject({ parallel: 2, perHour: 26.7, byCredit: null });
    expect(renderCapacity(0, 5).perHour).toBe(0);
  });
  it('plans a batch of lessons: days of writing, hours of rendering, money', () => {
    expect(planBatch(16, 38, renderCapacity(1, null))).toEqual({ scriptDays: 1, requests: 400, resets: 0, renderHours: 1.2, renderUsd: 15.04 });
    expect(planBatch(16, 0, renderCapacity(0, null))).toEqual({ scriptDays: null, requests: 400, resets: null, renderHours: null, renderUsd: 15.04 });
    // a whole 78-lesson course on about 18 scripts a day: 1,950 requests over several daily limits
    expect(planBatch(78, 18, renderCapacity(1, null))).toMatchObject({ scriptDays: 5, requests: 1950, resets: 4 });
    expect(planBatch(100, 38, renderCapacity(1, null)).scriptDays).toBe(3);
  });
});

describe('connecting an account', () => {
  const ok = (r: any) => { expect(r.ok).toBe(true); return r.account; };
  it('accepts a clean entry and trims it', () => {
    expect(ok(validateAccount({ provider: 'gemini', slot: 2, label: '  Aditya   project ', cap: '300', notes: ' n ' }))).toEqual({ provider: 'gemini', slot: 2, label: 'Aditya project', enabled: true, cap: 300, notes: 'n' });
  });
  it('refuses what cannot work, with a reason a person can act on', () => {
    expect((validateAccount({ provider: 'nope', slot: 1, label: 'x' }) as any).error).toMatch(/Choose a provider/);
    expect((validateAccount({ provider: 'gemini', slot: 10, label: 'x' }) as any).error).toMatch(/1 to 9/);
    expect((validateAccount({ provider: 'gemini', slot: 1, label: ' ' }) as any).error).toMatch(/name/);
    expect((validateAccount({ provider: 'gemini', slot: 1, label: 'x', cap: -4 }) as any).error).toMatch(/daily cap/);
  });
  it('allows several Groq accounts, because Groq confirmed it in writing', () => {
    expect(validateAccount({ provider: 'groq', slot: 2, label: 'second' }).ok).toBe(true);
    expect(validateAccount({ provider: 'groq', slot: 1, label: 'second' }, [{ provider: 'groq', slot: 3 }]).ok).toBe(true);
    expect(validateAccount({ provider: 'groq', slot: 1, label: 'main' }, [{ provider: 'groq', slot: 1 }]).ok).toBe(true);
    expect((validateAccount({ provider: 'groq', slot: 10, label: 'x' }) as any).error).toMatch(/1 to 9/);
    expect(PROVIDER_INFO.groq.terms).toMatch(/confirmed this with Groq/); expect(PROVIDER_INFO.groq.terms).toMatch(/written reply/);
    expect(PROVIDER_INFO.groq.terms).not.toMatch(/refused|forbids/);
  });
  it('counts the capacity of several Groq accounts together, each with its own limits', () => {
    const one = scriptCapacity([acct('groq')]), three = scriptCapacity([acct('groq'), acct('groq', 2), acct('groq', 3)]);
    expect(three.freeLessonsPerDay).toBe(one.freeLessonsPerDay * 3);
    expect(accountCapacity(acct('groq', 2))).toMatchObject({ lessonsPerDay: 2, limitedBy: 'tokens a day' });
  });
  it('names the keys of a slot the way the worker reads them', () => {
    expect(PROVIDER_INFO.gemini.vars(1)).toEqual(['GEMINI_API_KEY']);
    expect(PROVIDER_INFO.gemini.vars(3)).toEqual(['GEMINI_API_KEY_3']);
    expect(PROVIDER_INFO.cloudflare.vars(2)).toEqual(['CF_ACCOUNT_ID_2', 'CF_API_TOKEN_2']);
    expect(PROVIDER_INFO.modal.vars(2)).toEqual(['MODAL_LLM_URL_2', 'MODAL_LLM_KEY_2']);
  });
  it('gives the steps with exact commands, and never asks for a key to be typed into the screen', () => {
    const g = setupSteps('gemini', 2);
    expect(g.some(s => s.command?.includes('--from-dotenv .env --force'))).toBe(true);
    expect(g.some(s => s.command?.includes('wrangler pages secret put GEMINI_API_KEY_2'))).toBe(true);
    expect(g.map(s => s.text).join(' ')).toMatch(/GEMINI_API_KEY_2/);
    const m = setupSteps('modal', 2);
    expect(m.map(s => s.command).join('\n')).toMatch(/MODAL_JOBS_URL_2[\s\S]*MODAL_JOBS_TOKEN_2/);
    expect(m[0].text).toMatch(/No-Fee Use Limitations/);
    expect(JSON.stringify([g, m])).not.toMatch(/sk_|AIza/);
  });
});

describe('quota keys and worker reports', () => {
  it('round-trips the key of an account', () => {
    expect(quotaKey('gemini', 1, 'gemini-3.1-flash-lite')).toBe('gemini:gemini-3.1-flash-lite');
    expect(quotaKey('gemini', 2, 'gemini-3.1-flash-lite')).toBe('gemini#2:gemini-3.1-flash-lite');
    expect(parseQuotaKey('gemini#2:gemini-3.1-flash-lite')).toEqual({ provider: 'gemini', slot: 2, model: 'gemini-3.1-flash-lite' });
    expect(parseQuotaKey('cloudflare:@cf/openai/gpt-oss-120b')).toEqual({ provider: 'cloudflare', slot: 1, model: '@cf/openai/gpt-oss-120b' });
    expect(parseQuotaKey('garbage')).toBeNull();
  });
  it('keeps a report within bounds and drops anything that is not shaped like one', () => {
    expect(cleanSnapshot(null)).toBeNull();
    const s = cleanSnapshot({ reportedAt: 'now', workerId: 'w'.repeat(500), accounts: [{ provider: 'gemini', slot: 99, vars: ['GEMINI_API_KEY'], present: true }, ...Array.from({ length: 200 }, () => ({}))],
      entries: [{ key: 'gemini:m', provider: 'gemini', slot: 1, model: 'm', roles: ['script'], ok: true, ms: '120', error: 'e'.repeat(900), limits: { rpm: 13, bogus: 'x' }, callsToday: 7 }], routes: { script: ['gemini:m'] } })!;
    expect(s.workerId.length).toBe(60); expect(s.accounts.length).toBe(80); expect(s.accounts[0].slot).toBe(9);
    expect(s.entries[0]).toMatchObject({ ok: true, ms: 120, callsToday: 7, limits: { rpm: 13, bogus: 0 } });
    expect(s.entries[0].error!.length).toBe(200);
  });
});

describe('the numbers behind the plan', () => {
  it('uses the measured cost of one render', () => { expect(RENDER).toMatchObject({ usd: 0.94, minutes: 4.5, parallelPerWorkspace: 1 }); });
  it('one video at a time per workspace follows from the GPU limit', () => { expect(MODAL_GPU_LIMIT).toBe(10); expect(GPUS_PER_VIDEO).toBe(10); expect(RENDER.parallelPerWorkspace).toBe(Math.floor(MODAL_GPU_LIMIT / GPUS_PER_VIDEO)); });
});

describe('the queue of lesson scripts', () => {
  it('counts the scripts an account can still write today', () => {
    expect(lessonsLeft(450, 241)).toBe(8);
    expect(lessonsLeft(450, 450)).toBe(0);
    expect(lessonsLeft(450, 900)).toBe(0);
    expect(lessonsLeft(0, 10)).toBe(0);
  });
  it('says how many days a queue takes to clear', () => {
    expect(daysToClear(0, 0, 0)).toBe(0);
    expect(daysToClear(8, 8, 18)).toBe(0);              // it fits in what is left of today
    expect(daysToClear(41, 8, 18)).toBe(2);             // 33 more after today, 18 a day
    expect(daysToClear(41, 0, 0)).toBeNull();           // nothing can write them
  });
});

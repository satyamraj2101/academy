import { describe, it, expect, vi } from 'vitest';

const state = vi.hoisted(() => ({ db: null as any, role: 'superadmin' }));
vi.mock('../../functions/api/admin/middleware', () => ({
  verifyAdminRequest: async () => ({ context: { admin: { email: 'a@b.c', role: state.role }, db: state.db } }),
  hasPermission: () => true, logAdminAction: async () => {}, corsOptionsResponse: () => new Response(),
  corsResponse: (b: unknown, status = 200) => new Response(JSON.stringify(b), { status }),
  errorResponse: (error: string, status: number) => new Response(JSON.stringify({ error }), { status }),
}));

import { budgetFrom, budgetState, estimateUsd, wouldExceed, overBudgetMessage, effectiveBudget, freeCreditUsd, DEFAULT_FREE_CREDIT_USD } from '../../functions/api/admin/academy/_aiBudget';
import { onRequestPost } from '../../functions/api/admin/academy/video-drafts';

describe('the monthly Modal budget', () => {
  it('is read from MODAL_BUDGET_USD; nothing, zero or text means no limit', () => {
    expect(budgetFrom({ MODAL_BUDGET_USD: '25' })).toEqual({ monthlyUsd: 25, warnPct: 80 });
    expect(budgetFrom({ MODAL_BUDGET_USD: '12.5', MODAL_BUDGET_WARN_PCT: '60' })).toEqual({ monthlyUsd: 12.5, warnPct: 60 });
    for (const v of [undefined, '', '0', '-5', 'lots']) expect(budgetFrom({ MODAL_BUDGET_USD: v }).monthlyUsd).toBeNull();
    expect(budgetFrom({ MODAL_BUDGET_USD: '10', MODAL_BUDGET_WARN_PCT: '500' }).warnPct).toBe(80);
    expect(budgetFrom({})).toEqual({ monthlyUsd: null, warnPct: 80 });
  });

  it('says where the month stands: fine, nearly used, or reached', () => {
    const b = budgetFrom({ MODAL_BUDGET_USD: '10' });
    expect(budgetState(2, b)).toEqual({ state: 'ok', pct: 20, leftUsd: 8 });
    expect(budgetState(8, b)).toMatchObject({ state: 'warn', pct: 80 });
    expect(budgetState(10, b)).toMatchObject({ state: 'over', pct: 100, leftUsd: 0 });
    expect(budgetState(14, b)).toMatchObject({ state: 'over', leftUsd: 0 });
    expect(budgetState(5, budgetFrom({}))).toEqual({ state: 'none', pct: null, leftUsd: null });
  });

  it('refuses the video that would cross the budget, not the one that just fits', () => {
    const b = budgetFrom({ MODAL_BUDGET_USD: '1.25' });          // two videos at $0.62 are $1.24
    expect(estimateUsd(2)).toBe(1.24);
    expect(wouldExceed(0, 2, b)).toBe(false);
    expect(wouldExceed(1, 1, b)).toBe(false);
    expect(wouldExceed(2, 1, b)).toBe(true);
    expect(wouldExceed(0, 3, b)).toBe(true);
    expect(wouldExceed(100, 100, budgetFrom({}))).toBe(false);
    expect(overBudgetMessage(2, b)).toMatch(/\$1.25 would be exceeded \(about \$1.24 spent on 2 videos/);
  });
});

// a database that answers by what is asked: the month's videos, the draft, nothing else busy
const db = (videosThisMonth: number, extra: { jobBusy?: boolean; monthScripts?: (string | null)[] } = {}) => ({
  prepare: (sql: string) => ({
    bind: (..._a: unknown[]) => ({
      first: async () => {
        if (/COUNT\(\*\) AS n FROM academy_video_drafts/.test(sql)) return { n: videosThisMonth };
        if (/FROM academy_video_drafts WHERE id = \?/.test(sql)) return { id: 'd1', course_id: 'c1', lesson_id: 'l1', status: 'review', script: '{"scenes":[]}', review: '{}' };
        if (/FROM academy_ai_jobs/.test(sql)) return extra.jobBusy ? { id: 'j' } : null;
        return null;
      },
      all: async () => (/SELECT script FROM academy_video_drafts WHERE status IN/.test(sql) ? { results: (extra.monthScripts || Array(videosThisMonth).fill(null)).map(script => ({ script })) } : { results: [] }), run: async () => ({}),
    }),
  }),
  batch: async () => [],
});
const approve = async (env: Record<string, unknown>, body: object = {}) => {
  const r = await onRequestPost({ request: new Request('http://x/video-drafts', { method: 'POST', body: JSON.stringify({ action: 'approve', draftIds: ['d1'], ...body }) }), env, waitUntil: () => {} } as any);
  return { status: r.status, body: await r.json() as any };
};

describe('approving a script against the budget', () => {
  it('is refused with the reason once the month\'s videos have used the budget', async () => {
    state.db = db(2); state.role = 'superadmin';
    const r = await approve({ MODAL_ALLOW_PAID: '1', MODAL_BUDGET_USD: '1.25' });
    expect(r.status).toBe(409);
    expect(r.body.approved).toBe(0);
    expect(r.body.error).toMatch(/monthly Modal budget of \$1.25 would be exceeded/);
    expect(r.body.refused[0].draftId).toBe('d1');
  });

  it('counts a longer video this month at its length (F4)', async () => {
    state.db = db(1); state.role = 'superadmin';
    expect((await approve({ MODAL_ALLOW_PAID: '1', MODAL_BUDGET_USD: '1.25' })).status).toBe(202);      // one normal video, $0.62, leaves room
    const nine = JSON.stringify({ scenes: [{ narration: Array.from({ length: 1150 }, () => 'w').join(' ') }] });   // about 7.4 minutes
    state.db = db(1, { monthScripts: [nine] });
    expect((await approve({ MODAL_ALLOW_PAID: '1', MODAL_BUDGET_USD: '1.25' })).status).toBe(409);
  });

  it('goes through while there is room, and when no budget is set', async () => {
    state.db = db(1);
    const room = await approve({ MODAL_ALLOW_PAID: '1', MODAL_BUDGET_USD: '1.25' });
    expect(room.body.error ?? '').not.toMatch(/budget/);
    state.db = db(500);
    const none = await approve({});
    expect(none.body.error ?? '').not.toMatch(/budget/);
  });

  it('can be overridden by a superadmin who says so, never by anyone else', async () => {
    state.db = db(2); state.role = 'superadmin';
    expect((await approve({ MODAL_ALLOW_PAID: '1', MODAL_BUDGET_USD: '1.25' }, { overBudgetOk: true, reason: 'Approved for the launch batch' })).body.error ?? '').not.toMatch(/budget/);
    state.role = 'editor';
    const r = await approve({ MODAL_ALLOW_PAID: '1', MODAL_BUDGET_USD: '1.25' }, { overBudgetOk: true, reason: 'Approved for the launch batch' });
    expect(r.status).toBe(409); expect(r.body.error).toMatch(/budget/);
  });
});

describe('true zero spend (C1, C2, C6)', () => {
  it('while paid use is off the limit is the free credit, whatever MODAL_BUDGET_USD says; a smaller budget still wins; 0 is not "no limit"', () => {
    expect(effectiveBudget({}, false)).toMatchObject({ monthlyUsd: DEFAULT_FREE_CREDIT_USD, freeOnly: true });
    expect(effectiveBudget({ MODAL_BUDGET_USD: '0' }, false).monthlyUsd).toBe(DEFAULT_FREE_CREDIT_USD);      // a budget of 0 is read as none, never as unlimited spending
    expect(effectiveBudget({ MODAL_BUDGET_USD: '40' }, false).monthlyUsd).toBe(40);
    expect(effectiveBudget({ MODAL_BUDGET_USD: '900' }, false).monthlyUsd).toBe(DEFAULT_FREE_CREDIT_USD);
    expect(effectiveBudget({ MODAL_FREE_CREDIT_USD: '30' }, false).monthlyUsd).toBe(30); expect(freeCreditUsd({ MODAL_FREE_CREDIT_USD: 'x' })).toBe(DEFAULT_FREE_CREDIT_USD);
  });
  it('a person switching paid use on goes back to the old rule: only the budget, if one is set', () => {
    expect(effectiveBudget({}, true)).toMatchObject({ monthlyUsd: null, freeOnly: false });
    expect(effectiveBudget({ MODAL_BUDGET_USD: '25' }, true)).toMatchObject({ monthlyUsd: 25, freeOnly: false });
  });
  it('approving is refused once the free credit is used, with a message that says spending is zero', async () => {
    state.db = db(3); state.role = 'admin';
    const r = await approve({ MODAL_FREE_CREDIT_USD: '1.25' });
    expect(r.status).toBe(409); expect(r.body.error).toMatch(/Spending is set to zero/); expect(r.body.error).toMatch(/free Modal credit/);
  });
  it('and goes through while credit is left', async () => {
    state.db = db(1); state.role = 'admin';
    expect((await approve({ MODAL_FREE_CREDIT_USD: '1.25' })).body.error ?? '').not.toMatch(/zero/);
  });
});

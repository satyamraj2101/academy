import { describe, it, expect, vi } from 'vitest';

const state = vi.hoisted(() => ({ db: null as any, role: 'superadmin' }));
vi.mock('../../functions/api/admin/middleware', () => ({
  verifyAdminRequest: async () => ({ context: { admin: { email: 'a@b.c', role: state.role }, db: state.db } }),
  hasPermission: () => true, logAdminAction: async () => {}, corsOptionsResponse: () => new Response(),
  corsResponse: (b: unknown, status = 200) => new Response(JSON.stringify(b), { status }),
  errorResponse: (error: string, status: number) => new Response(JSON.stringify({ error }), { status }),
}));

import { reviewPending, REVIEW_JOB } from '../../functions/api/admin/academy/_videoWorkflow';
import { claimTypes } from '../../functions/api/admin/academy/_videoEdit';
import { onRequestPost, onRequestPatch } from '../../functions/api/admin/academy/video-drafts';

describe('a script waiting for its review', () => {
  it('is only pending when the writer said so, and the review is a job a worker may claim', () => {
    expect(reviewPending({ pending: true })).toBe(true);
    for (const v of [null, undefined, {}, { pending: false }, { pending: 'yes' }]) expect(reviewPending(v as any)).toBe(false);
    expect(REVIEW_JOB).toBe('lesson_script_review');
    expect(claimTypes(['lesson_script_review', 'nonsense'])).toEqual(['lesson_script_review']);
  });
});

const approveDb = (review: object) => ({
  prepare: (sql: string) => ({
    bind: (..._a: unknown[]) => ({
      first: async () => {
        if (/FROM academy_video_drafts WHERE id = \?/.test(sql)) return { id: 'd1', course_id: 'c1', lesson_id: 'l1', status: 'review', script: '{"scenes":[]}', review: JSON.stringify(review) };
        return null;
      },
      all: async () => ({ results: [] }), run: async () => ({}),
    }),
  }),
  batch: async () => [],
});
const approve = async (body: object = {}) => {
  const r = await onRequestPost({ request: new Request('http://x/video-drafts', { method: 'POST', body: JSON.stringify({ action: 'approve', draftIds: ['d1'], ...body }) }), env: {}, waitUntil: () => {} } as any);
  return { status: r.status, body: await r.json() as any };
};

describe('approving it', () => {
  it('is refused while the review is pending, and says when it can be done', async () => {
    state.db = approveDb({ pending: true, retryAt: '2026-12-16T08:00:00.000Z' }); state.role = 'superadmin';
    const r = await approve();
    expect(r.status).toBe(409); expect(r.body.approved).toBe(0);
    expect(r.body.error).toMatch(/waiting for its review \(the free reviewers start again about 2026-12-16 08:00 UTC\)/);
    expect(r.body.error).toMatch(/can be approved after that/);
  });

  it('is refused the same way when no time is known', async () => {
    state.db = approveDb({ pending: true });
    expect((await approve()).body.error).toMatch(/waiting for its review\. It is reviewed by itself/);
  });

  it('goes through once the review is done (pending is false or gone)', async () => {
    for (const review of [{ pending: false }, {}]) { state.db = approveDb(review); expect((await approve()).body.error ?? '').not.toMatch(/waiting for its review/); }
  });

  it('can be forced by a superadmin who says so, never by anyone else', async () => {
    state.db = approveDb({ pending: true }); state.role = 'superadmin';
    expect((await approve({ acceptUnreviewed: true, reason: 'The free reviewers are used up and a person read it' })).body.error ?? '').not.toMatch(/waiting for its review/);
    state.role = 'editor';
    const r = await approve({ acceptUnreviewed: true, reason: 'The free reviewers are used up and a person read it' });
    expect(r.status).toBe(409); expect(r.body.error).toMatch(/waiting for its review/);
  });
});

// the runner saves the draft: a pending one gets its review queued, once
const patchDb = (inserts: any[], existing: boolean) => ({
  prepare: (sql: string) => ({
    bind: (...a: unknown[]) => ({
      first: async () => {
        if (/SELECT id, course_id, lesson_id, status, based_on FROM academy_video_drafts/.test(sql)) return { id: 'd1', course_id: 'c1', lesson_id: 'l1', status: 'writing', based_on: null };
        if (/FROM academy_ai_jobs/.test(sql)) return existing ? { id: 'j-old' } : null;
        return null;
      },
      all: async () => ({ results: [] }),
      run: async () => { if (/INSERT INTO academy_ai_jobs/.test(sql)) inserts.push(a); return {}; },
    }),
  }),
  batch: async () => [],
});
const patch = async (body: object) => {
  const kicked: unknown[] = [];
  const r = await onRequestPatch({ request: new Request('http://x/video-drafts', { method: 'PATCH', body: JSON.stringify({ id: 'd1', ...body }) }), env: {}, waitUntil: (p: unknown) => kicked.push(p) } as any);
  return { status: r.status, body: await r.json() as any };
};

describe('saving a script whose review is still to do', () => {
  it('queues a review job for the draft, to start when the free reviewers start again', async () => {
    const inserts: any[] = []; state.db = patchDb(inserts, false); state.role = 'service';
    const r = await patch({ status: 'review', review: { pending: true, retryAt: '2026-12-16T08:00:00.000Z' } });
    expect(r.status).toBe(200);
    expect(inserts).toHaveLength(1);
    const [, type, payload, , , runAfter] = inserts[0];
    expect(type).toBe('lesson_script_review');
    expect(JSON.parse(payload)).toEqual({ courseId: 'c1', lessonId: 'l1', draftId: 'd1' });
    expect(runAfter).toBe('2026-12-16T08:00:00.000Z');
  });

  it('tries again in about ten minutes when no time is given', async () => {
    const inserts: any[] = []; state.db = patchDb(inserts, false);
    const before = Date.now();
    await patch({ status: 'review', review: { pending: true } });
    const at = Date.parse(inserts[0][5]);
    expect(at - before).toBeGreaterThan(9 * 60_000); expect(at - before).toBeLessThan(11 * 60_000);
  });

  it('queues nothing twice, and nothing for a script that was reviewed', async () => {
    const inserts: any[] = []; state.db = patchDb(inserts, true);
    await patch({ status: 'review', review: { pending: true } });
    expect(inserts).toHaveLength(0);
    state.db = patchDb(inserts, false);
    await patch({ status: 'review', review: { pending: false, skipped: null } });
    await patch({ status: 'review', review: { summary: {} } });
    expect(inserts).toHaveLength(0);
  });
});

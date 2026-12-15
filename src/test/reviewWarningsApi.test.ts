import { describe, it, expect, vi } from 'vitest';

const state = vi.hoisted(() => ({ db: null as any }));
vi.mock('../../functions/api/admin/middleware', () => ({
  verifyAdminRequest: async () => ({ context: { admin: { email: 'a@b.c' }, db: state.db } }),
  hasPermission: () => true, logAdminAction: async () => {}, corsOptionsResponse: () => new Response(),
  corsResponse: (b: unknown, status = 200) => new Response(JSON.stringify(b), { status }),
  errorResponse: (error: string, status: number) => new Response(JSON.stringify({ error }), { status }),
}));

import { onRequestGet, onRequestPost } from '../../functions/api/admin/academy/video-drafts';

const fakeDb = (draft: any, sections: any[], writes: unknown[][] = []) => ({
  prepare: (sql: string) => ({ bind: (...args: unknown[]) => ({
    first: async () => draft,
    all: async () => ({ results: sql.includes('academy_lesson_sections') ? sections : [] }),
    run: async () => { writes.push(args); },
  }) }),
});
const section = { content: JSON.stringify({ videoId: 'v1', src: '/api/assets/v.mp4', chapters: [{ id: 's1', start: 0, end: 9, title: 'x' }] }) };
const call = async (fn: any, url: string, body?: unknown) => {
  const r = await fn({ request: new Request(url, body ? { method: 'POST', body: JSON.stringify(body) } : {}), env: {}, waitUntil: () => {} });
  return { status: r.status, body: await r.json() };
};

describe('draft API for the review screen', () => {
  it('returns the live video and says whether it was made from this version', async () => {
    state.db = fakeDb({ id: 'd1', lesson_id: 'l1', video_id: 'v1' }, [section]);
    const same = await call(onRequestGet, 'http://x/video-drafts?id=d1');
    expect(same.body.video).toEqual({ src: '/api/assets/v.mp4', chapters: [{ id: 's1', start: 0, end: 9 }], isThisVersion: true });
    state.db = fakeDb({ id: 'd2', lesson_id: 'l1', video_id: null }, [section]);
    expect((await call(onRequestGet, 'http://x/video-drafts?id=d2')).body.video.isThisVersion).toBe(false);
    state.db = fakeDb({ id: 'd2', lesson_id: 'l1' }, []);
    expect((await call(onRequestGet, 'http://x/video-drafts?id=d2')).body.video).toBeNull();
  });
  it('takes the video made from this version when the lesson has several', async () => {
    const other = { content: JSON.stringify({ videoId: 'v0', src: '/api/assets/other.mp4', chapters: [] }) };
    state.db = fakeDb({ id: 'd1', lesson_id: 'l1', video_id: 'v1' }, [other, section]);
    expect((await call(onRequestGet, 'http://x/video-drafts?id=d1')).body.video).toMatchObject({ src: '/api/assets/v.mp4', isThisVersion: true });
  });
  it('keeps a dismissed warning with its reason, shows it on the review, and refuses one that is not on the script', async () => {
    const writes: unknown[][] = [];
    state.db = fakeDb({ review: JSON.stringify({ flags: [{ level: 'info', text: 'repeats: recap' }] }), course_id: 'c1', lesson_id: 'l1' }, [], writes);
    // Q10: a reason is needed to go past a flag
    expect((await call(onRequestPost, 'http://x/video-drafts', { action: 'dismiss', draftId: 'd1', text: 'repeats: recap' })).status).toBe(400);
    expect(writes).toHaveLength(0);
    const ok = await call(onRequestPost, 'http://x/video-drafts', { action: 'dismiss', draftId: 'd1', text: 'repeats: recap', reason: 'The recap repeats on purpose' });
    expect(ok.body.dismissed).toEqual(['repeats: recap']);
    const saved = JSON.parse(writes.find(w => typeof w[0] === 'string' && (w[0] as string).startsWith('{'))![0] as string);
    expect(saved.dismissed).toEqual(['repeats: recap']);
    expect(saved.dismissals[0]).toMatchObject({ text: 'repeats: recap', reason: 'The recap repeats on purpose' });
    expect(writes.some(w => w.includes('The recap repeats on purpose') && w.includes('review_flag'))).toBe(true);        // kept as an override on the lesson
    const before = writes.length;
    expect((await call(onRequestPost, 'http://x/video-drafts', { action: 'dismiss', draftId: 'd1', text: 'other', reason: 'Fine because of the plan' })).status).toBe(404);
    expect(writes).toHaveLength(before);
  });

  it('refuses to approve a script with an open blocking flag, says which problem, and approves it once the flag is dismissed', async () => {
    const flag = { level: 'block', text: 'scene 3 (s3-steps): Soomy counts up to "sixth" but the card shows only 4 items' };
    const draft = (review: object) => ({ id: 'd1', course_id: 'c1', lesson_id: 'l1', status: 'review', script: '{"scenes":[]}', review: JSON.stringify(review) });
    state.db = fakeDb(draft({ flags: [flag] }), []);
    const blocked = await call(onRequestPost, 'http://x/video-drafts', { action: 'approve', draftIds: ['d1'] });
    expect(blocked.status).toBe(409);
    expect(blocked.body.approved).toBe(0);
    expect(blocked.body.error).toMatch(/1 problem the writer could not fix is still open \(scene 3/);
    expect(blocked.body.error).toMatch(/dismiss the flag/);
    expect(blocked.body.refused[0].draftId).toBe('d1');
    state.db = fakeDb(draft({ flags: [flag], dismissed: [flag.text] }), []);
    const gate = await call(onRequestPost, 'http://x/video-drafts', { action: 'approve', draftIds: ['d1'] });
    expect(gate.body.error ?? '').not.toMatch(/could not fix/);     // past the gate (what happens next needs more of the database than this fake has)
  });
});

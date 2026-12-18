// @vitest-environment node
// Q10 on a real database: going past a gate needs a reason, the reason is kept, and it shows on the lesson's timeline.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshDb } from './helpers/sqliteDb';
import { cleanReason, MIN_REASON } from '../../functions/api/admin/academy/_overrides';

const ctx = vi.hoisted(() => ({ admin: null as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { onRequestPost as drafts } from '../../functions/api/admin/academy/video-drafts';
import { onRequestPost as checklist } from '../../functions/api/admin/academy/course-checklist';
import { onRequestGet as timeline } from '../../functions/api/admin/academy/lesson-timeline';

let h: ReturnType<typeof freshDb>;
const call = async (fn: any, body: unknown, qs = '') => { const r = await fn({ request: new Request(`https://x.test/api${qs}`, { method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body) }), env: {}, waitUntil: () => {} }); return { status: r.status, body: await r.json() as any }; };
beforeEach(() => {
  h = freshDb(); ctx.db = h.db; ctx.admin = { role: 'admin', email: 'aditya@x.com', permissions: ['academy'] };
  h.sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, category, created_at, updated_at) VALUES ('C1', 'Course', 'd', 'Beginner', '1w', 'CLM', 'n', 'n');
    INSERT INTO academy_modules (id, course_id, title, sort_order) VALUES ('M1', 'C1', 'Risk', 1);
    INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order) VALUES ('L1', 'M1', 'Indemnity', 'blocks', 1);`);
  h.sqlite.prepare("INSERT INTO academy_video_drafts (id, course_id, lesson_id, version, status, script, review, created_at, updated_at) VALUES ('d1', 'C1', 'L1', 1, 'review', '{}', ?, 'n', 'n')").run(JSON.stringify({ flags: [{ level: 'block', text: 'Scene 3 states a law as fact' }] }));
});

describe('reasons (Q10)', () => {
  it('a reason must be a few words', () => { expect(cleanReason('ok')).toBe(''); expect(cleanReason('  Fine, it is on purpose  ')).toBe('Fine, it is on purpose'); expect(cleanReason(5)).toBe(''); expect(MIN_REASON).toBe(5); });

  it('dismissing a blocking flag needs a reason; the reason is kept and shown on the lesson', async () => {
    expect((await call(drafts, { action: 'dismiss', draftId: 'd1', text: 'Scene 3 states a law as fact' })).status).toBe(400);
    expect((await call(drafts, { action: 'dismiss', draftId: 'd1', text: 'Scene 3 states a law as fact', reason: 'no' })).status).toBe(400);
    expect((await call(drafts, { action: 'dismiss', draftId: 'd1', text: 'Scene 3 states a law as fact', reason: 'A lawyer checked this wording' })).status).toBe(200);
    const rv = JSON.parse((h.sqlite.prepare("SELECT review FROM academy_video_drafts WHERE id = 'd1'").get() as any).review);
    expect(rv.dismissals[0]).toMatchObject({ reason: 'A lawyer checked this wording', by: 'aditya@x.com' });
    const ev = (await call(timeline, undefined, '?courseId=C1&lessonId=L1')).body.events;
    expect(ev.find((e: any) => e.kind === 'override')).toMatchObject({ who: 'aditya@x.com', what: 'A review flag was dismissed', why: expect.stringContaining('A lawyer checked this wording') });
  });

  it('taking the flag back needs no reason', async () => {
    await call(drafts, { action: 'dismiss', draftId: 'd1', text: 'Scene 3 states a law as fact', reason: 'A lawyer checked this wording' });
    expect((await call(drafts, { action: 'dismiss', draftId: 'd1', text: 'Scene 3 states a law as fact', dismissed: false })).status).toBe(200);
  });

  it('publishing with checklist items open needs a reason, which is kept with the course; nothing open needs none', async () => {
    expect((await call(checklist, { courseId: 'C1', unmet: ['Every lesson has a video'] })).status).toBe(400);
    expect((await call(checklist, { courseId: 'C1', unmet: ['Every lesson has a video'], reason: 'Videos come next week' })).status).toBe(200);
    expect(h.sqlite.prepare("SELECT gate, reason, detail FROM academy_overrides WHERE course_id = 'C1'").all()).toEqual([{ gate: 'publish_checklist', reason: 'Videos come next week', detail: 'Every lesson has a video' }]);
    expect((await call(checklist, { courseId: 'C1', unmet: [] })).status).toBe(200);
  });
});

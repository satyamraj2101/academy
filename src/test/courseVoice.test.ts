// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshDb } from './helpers/sqliteDb';
import { applyPronunciations, cleanPronunciations, forRunner, getCourseVoice, lockIfFirst } from '../../functions/api/admin/academy/_videoVoice';

const ctx = vi.hoisted(() => ({ admin: null as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { onRequestGet, onRequestPost } from '../../functions/api/admin/academy/video-voice';

describe('pronunciation list (X1)', () => {
  it('swaps whole words in the same case, longest first, and leaves the rest alone', () => {
    const list = [{ written: 'Icertis', say: 'eye sir tis' }, { written: 'SAP Ariba', say: 'sap a ree ba' }, { written: 'SAP', say: 'S A P' }];
    expect(applyPronunciations('Icertis and SAP Ariba, then SAP.', list)).toBe('eye sir tis and sap a ree ba, then S A P.');
    expect(applyPronunciations('Icertiss and icertis and sapling', list)).toBe('Icertiss and icertis and sapling');
    expect(applyPronunciations('C++ (v2.0) stays', [{ written: 'v2.0', say: 'version two' }])).toBe('C++ (version two) stays');
    expect(applyPronunciations('nothing', [])).toBe('nothing');
  });
  it('checks the list: both columns, letters, no repeats, no markup, empty rows dropped', () => {
    expect(cleanPronunciations([{ written: ' Icertis ', say: 'eye  sir tis' }, { written: '', say: '' }])).toEqual({ ok: true, list: [{ written: 'Icertis', say: 'eye sir tis' }] });
    expect(cleanPronunciations([{ written: 'Icertis', say: '' }]).ok).toBe(false);
    expect(cleanPronunciations([{ written: 'A', say: 'ay' }, { written: 'A', say: 'ah' }]).ok).toBe(false);
    expect(cleanPronunciations([{ written: 'CLM', say: '<break/>' }]).ok).toBe(false);
    expect(cleanPronunciations([{ written: '!!', say: 'bang' }]).ok).toBe(false);
    expect(cleanPronunciations('x').ok).toBe(false);
    expect(cleanPronunciations(Array.from({ length: 151 }, (_, i) => ({ written: `w${i}`, say: 'x' }))).ok).toBe(false);
  });
});

let h: ReturnType<typeof freshDb>;
const get = async (qs = '?courseId=C1') => { const r = await onRequestGet({ request: new Request(`https://x.test/api${qs}`), env: {}, params: {}, waitUntil: () => {} } as any); return { status: r.status, body: await r.json() as any }; };
const post = async (body: any) => { const r = await onRequestPost({ request: new Request('https://x.test/api', { method: 'POST', body: JSON.stringify({ courseId: 'C1', ...body }) }), env: {}, params: {}, waitUntil: () => {} } as any); return { status: r.status, body: await r.json() as any }; };

describe('course voice endpoint (X1, X2)', () => {
  beforeEach(() => {
    h = freshDb(); ctx.db = h.db; ctx.admin = { role: 'admin', email: 'aditya@x.com', permissions: ['academy'] };
    h.sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, category, created_at, updated_at) VALUES ('C1', 'Course', 'd', 'Beginner', '1w', 'CLM', 'n', 'n')`);
  });
  it('gives the defaults for a new course and saves a pronunciation list', async () => {
    const a = await get();
    expect(a.body).toMatchObject({ voice: 'soomy', style: 'classroom', locked: false, pronunciations: [] });
    const s = await post({ pronunciations: [{ written: 'Icertis', say: 'eye sir tis' }] });
    expect(s.status).toBe(200);
    expect((await get()).body.pronunciations).toEqual([{ written: 'Icertis', say: 'eye sir tis' }]);
    expect((await post({ pronunciations: [{ written: 'Icertis' }] })).status).toBe(400);
    expect((await post({ voice: 'robot' })).status).toBe(400);
    expect((await post({ courseId: 'nope' })).status).toBe(404);
  });
  it('locks the voice and style at the first approved script; the list still changes; only a superadmin unlocks, with a reason', async () => {
    expect(await lockIfFirst(h.db, 'C1', 'd1', 'aditya@x.com')).toBe(true);
    expect(await lockIfFirst(h.db, 'C1', 'd2', 'aditya@x.com')).toBe(false);
    const v = await getCourseVoice(h.db, 'C1');
    expect(v).toMatchObject({ voice: 'soomy', style: 'classroom', lockedDraft: 'd1' });
    expect((await get()).body.locked).toBe(true);
    expect((await post({ voice: 'soomy' })).status).toBe(200);              // the same voice is fine
    expect((await post({ pronunciations: [{ written: 'CLM', say: 'C L M' }] })).status).toBe(200);
    expect(forRunner(await getCourseVoice(h.db, 'C1'))).toEqual({ voice: 'soomy', style: 'classroom', pronunciations: [{ written: 'CLM', say: 'C L M' }] });
    expect((await post({ unlock: true, reason: 'New narrator for the whole course' })).status).toBe(403);
    ctx.admin = { ...ctx.admin, role: 'superadmin' };
    expect((await post({ unlock: true })).status).toBe(400);
    const u = await post({ unlock: true, reason: 'New narrator for the whole course' });
    expect(u.body.locked).toBe(false);
  });
});

describe('before migration 0060 is applied', () => {
  it('uses the defaults and lets approving go on', async () => {
    const h2 = freshDb(); h2.sqlite.exec('DROP TABLE academy_course_voice');
    expect(forRunner(await getCourseVoice(h2.db, 'C1'))).toEqual({ voice: 'soomy', style: 'classroom', pronunciations: [] });
    expect(await lockIfFirst(h2.db, 'C1', 'd1', 'a@x.com')).toBe(false);
  });
});

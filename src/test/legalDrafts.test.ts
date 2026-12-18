// @vitest-environment node
// Q6 on a real database: a script that states law as advice is flagged for a person when it is saved, cannot be approved until the person answers the flag with a reason,
// and the same pass stops a lesson with an invented statute from being published.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshDb } from './helpers/sqliteDb';
import { checkPackage, blocking } from '../../functions/api/admin/academy/_publishCheck';

const ctx = vi.hoisted(() => ({ admin: null as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { onRequestPost, onRequestPatch } from '../../functions/api/admin/academy/video-drafts';

const PERSON = { role: 'admin', email: 'aditya@x.com', permissions: ['academy'] }, RUNNER = { role: 'service', email: 'runner', permissions: [] };
let h: ReturnType<typeof freshDb>;
const call = async (fn: any, who: any, body: unknown) => { ctx.admin = who; ctx.db = h.db; const r = await fn({ request: new Request('https://x.test/api', { method: fn === onRequestPatch ? 'PATCH' : 'POST', body: JSON.stringify(body) }), env: {}, waitUntil: () => {} }); return { status: r.status, body: await r.json() as any }; };
const review = () => JSON.parse((h.sqlite.prepare("SELECT review FROM academy_video_drafts WHERE id = 'd1'").get() as any).review);
const script = (lines: string[]) => ({ title: 'Indemnity', scenes: lines.map((spoken, i) => ({ id: `s${i}`, spoken })) });

beforeEach(() => {
  h = freshDb();
  h.sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, category, created_at, updated_at) VALUES ('C1', 'Course', 'd', 'Beginner', '1w', 'CLM', 'n', 'n');
    INSERT INTO academy_modules (id, course_id, title, sort_order) VALUES ('M1', 'C1', 'Risk', 1);
    INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order) VALUES ('L1', 'M1', 'Indemnity', 'blocks', 1);
    INSERT INTO academy_lesson_sections (id, lesson_id, section_type, sort_order, content, is_mandatory, created_at) VALUES ('s1', 'L1', 'markdown', 1, 'An indemnity clause makes one party pay for the loss of the other. The Sale of Goods Act 1979 is a well-known example.', 1, 'n');
    INSERT INTO academy_video_drafts (id, course_id, lesson_id, version, status, created_at, updated_at) VALUES ('d1', 'C1', 'L1', 1, 'writing', 'n', 'n');`);
});

describe('scripts', () => {
  it('flags law stated as advice and an invented case when the worker saves the script, and leaves a grounded citation alone', async () => {
    const r = await call(onRequestPatch, RUNNER, { id: 'd1', status: 'review', script: script(['The law requires you to cap every indemnity.', 'This was decided in Smith v. Jones.', 'The Sale of Goods Act 1979 is a known example.']), review: { flags: [] } });
    expect(r.status).toBe(200);
    const rv = review();
    expect(rv.flags.map((f: any) => f.kind)).toEqual(['legal-advice', 'legal-citation']);          // the Act is in the lesson text: allowed
    expect(rv.flags[0]).toMatchObject({ level: 'block' }); expect(rv.flags[0].text).toMatch(/^Scene 1: states law as advice/);
    expect(rv.legal).toMatchObject({ flags: 2, blocking: 2 });
  });

  it('cannot be approved until the person answers each flag with a reason (N1, Q10)', async () => {
    await call(onRequestPatch, RUNNER, { id: 'd1', status: 'review', script: script(['The law requires you to cap every indemnity.']), review: { flags: [] } });
    const blocked = await call(onRequestPost, PERSON, { action: 'approve', draftId: 'd1' });
    expect(blocked.body.refused[0].why).toMatch(/still open/);
    const text = review().flags[0].text;
    expect((await call(onRequestPost, PERSON, { action: 'dismiss', draftId: 'd1', text })).status).toBe(400);
    expect((await call(onRequestPost, PERSON, { action: 'dismiss', draftId: 'd1', text, reason: 'A lawyer approved this wording for our own policy' })).status).toBe(200);
    const ok = await call(onRequestPost, PERSON, { action: 'approve', draftId: 'd1' });
    expect(ok.body.refused ?? []).toEqual([]);
  });

  it('saving the review again (the reviewer finishing later) keeps the legal flags', async () => {
    await call(onRequestPatch, RUNNER, { id: 'd1', status: 'review', script: script(['You are legally required to renew on time.']), review: { flags: [] } });
    await call(onRequestPatch, RUNNER, { id: 'd1', review: { overall: 4.5, flags: [] } });
    expect(review().flags.map((f: any) => f.kind)).toEqual(['legal-advice']);
    expect(review().overall).toBe(4.5);
  });

  it('an edit by a person is checked again', async () => {
    await call(onRequestPatch, RUNNER, { id: 'd1', status: 'review', script: script(['A clause usually says who pays.']), review: { flags: [] }, parts: [{ id: 's0', narration: 'A clause usually says who pays.' }], plan: { scenes: [{}] } });
    expect(review().flags).toEqual([]);
  });
});

describe('lesson text at Publish (N8)', () => {
  const pkg = (text: string) => ({ manifest: { schema: 2, courseId: 'C1' }, course: { id: 'C1', title: 'Course', description: 'A course about contract lifecycle management in practice.', level: 'Beginner', category: 'CLM', price_usd: 1, has_certification: 1 },
    modules: [{ id: 'M1', title: 'Risk' }], lessons: [{ id: 'L1', module_id: 'M1', title: 'Indemnity' }], blocks: [{ id: 'b1', lesson_id: 'L1', section_type: 'markdown', content: text }], quizzes: [], media: [], assets: [] }) as any;
  const filler = ' An indemnity clause makes one party pay for the loss of the other, and teams use it to share risk.'.repeat(5);
  it('blocks a lesson that states law as advice or names a statute it never explains, and only warns about the country', () => {
    expect(blocking(checkPackage(pkg(`The law requires you to cap every indemnity.${filler}`))).map(f => f.id)).toContain('legal-text');
    expect(blocking(checkPackage(pkg(`See the Companies Act 2013 for the rule.${filler}`))).map(f => f.id)).toContain('legal-text');
    const country = checkPackage(pkg(`Under US law the signature is valid.${filler}`));
    expect(blocking(country).map(f => f.id)).not.toContain('legal-text'); expect(country.find(f => f.id === 'legal-country')!.level).toBe('warn');
    expect(checkPackage(pkg(`A clause usually says who pays when something goes wrong.${filler}`)).some(f => f.id.startsWith('legal'))).toBe(false);
  });
});

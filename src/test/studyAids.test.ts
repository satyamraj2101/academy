// @vitest-environment node
// AI study aids on a real database: nothing reaches a student until an author approves it, edits send it back to review, a hint never gives the answer,
// and the school only receives approved ones. No model is called anywhere here.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshDb } from './helpers/sqliteDb';

const ctx = vi.hoisted(() => ({ admin: null as any, db: null as any, user: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
vi.mock('../../functions/api/academy/auth/middleware', async (orig) => ({ ...(await orig<any>()), verifyAcademyUser: async () => ({ context: { user: ctx.user, db: ctx.db } }) }));
import { onRequestGet as adminGet, onRequestPatch as adminPatch, onRequestPost as adminPost } from '../../functions/api/admin/academy/study-aids';
import { onRequestGet as studentGet, onRequestPost as studentPost } from '../../functions/api/academy/study-aids';
import { cleanBody, hintLeaks, studentView, explanationsFor, approvedExplanations } from '../../functions/api/academy/_studyAids';
import { buildPackage } from '../../functions/api/admin/academy/_publishPackage';
import { validateStudyAids, claimTypes, STUDY_AIDS_JOB } from '../../functions/api/admin/academy/_videoEdit';

let h: ReturnType<typeof freshDb>;
const req = (method: string, body?: unknown, qs = '') => ({ request: new Request(`https://x.test/api${qs}`, { method, body: body === undefined ? undefined : JSON.stringify(body) }), env: {}, waitUntil: () => {} }) as any;
const call = async (fn: any, method: string, body?: unknown, qs = '') => { const r = await fn(req(method, body, qs)); return { status: r.status, body: await r.json() as any }; };
const save = (items: unknown[]) => { ctx.admin = { role: 'service', email: 'runner', permissions: ['academy'] }; return call(adminPost, 'POST', { action: 'save', items }); };
const asAuthor = () => { ctx.admin = { role: 'admin', email: 'author@x.com', permissions: ['academy'] }; };
const base = { courseId: 'C1', lessonId: 'L1', sourceExcerpt: 'Section "Cap": a cap limits liability.', sourceHash: 'abc' };
const recap = { ...base, kind: 'recap', refId: '', body: { points: ['One', 'Two', 'Three'] } };
const hint = { ...base, kind: 'hint', refId: 'scene2', answerText: 'A cap on liability', body: { steps: ['Think about who carries the risk.', 'Look at what limits the amount.'] } };
const why = { ...base, kind: 'explanation', refId: 'Q1', answerText: 'Yes', body: { text: 'A cap limits how much one side can owe, so the answer is yes.', section: 'Cap' } };
const recall = (n: string) => ({ ...base, kind: 'recall', refId: n, answerText: 'B', body: { question: `Question ${n}?`, options: ['A', 'B'], answer: 1, why: 'Because B.' } });
const student = async () => (await call(studentGet, 'GET', undefined, '?lessonId=L1')).body;

beforeEach(() => {
  h = freshDb(); ctx.db = h.db; ctx.user = { id: 'U1' }; asAuthor();
  h.sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, category, created_at, updated_at) VALUES ('C1', 'Course', 'd', 'Beginner', '1w', 'CLM', 'n', 'n');
    INSERT INTO academy_users (id, email, password_hash, full_name, created_at, updated_at) VALUES ('U1', 'u@x.com', 'x', 'U', 'n', 'n');
    INSERT INTO academy_modules (id, course_id, title, sort_order, is_published) VALUES ('M1', 'C1', 'Risk', 1, 1);
    INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_published) VALUES ('L1', 'M1', 'Caps', 'blocks', 1, 1), ('L2', 'M1', 'Indemnity', 'blocks', 2, 1);`);
});

describe('rules for what is stored', () => {
  it('a hint that says or quotes the answer is refused', () => {
    expect(hintLeaks('The answer is a cap.', 'a cap on liability')).toBe(true);
    expect(hintLeaks('It is option B.', 'x')).toBe(true);
    expect(hintLeaks('Remember a cap on liability is the idea.', 'A cap on liability')).toBe(true);
    expect(hintLeaks('Think about who carries the risk.', 'A cap on liability')).toBe(false);
    expect(cleanBody('hint', { steps: ['Think about it.', 'It is a cap on liability.'] }, { answerText: 'a cap on liability' }).ok).toBe(false);
    expect(cleanBody('hint', { steps: ['Think about it.'] }).ok).toBe(false);
  });
  it('a recap has three points and a recall question one right option', () => {
    expect(cleanBody('recap', { points: ['a', 'b'] }).ok).toBe(false);
    expect(cleanBody('recall', { question: 'q', options: ['a', 'b'], answer: 2 }).ok).toBe(false);
    expect(cleanBody('recall', { question: 'q', options: ['a', 'a'], answer: 0 }).ok).toBe(false);
    expect(cleanBody('recall', { question: 'q', options: ['a', 'b'], answer: 1, why: 'x' }).ok).toBe(true);
  });
  it('the view for students drops anything that is not approved, even if a query passes it in', () => {
    const rows = [{ id: '1', lesson_id: 'L1', kind: 'recap', ref_id: '', body: JSON.stringify({ points: ['a', 'b', 'c'] }), status: 'draft' }, { id: '2', lesson_id: 'L1', kind: 'explanation', ref_id: 'Q1', body: JSON.stringify({ text: 'long enough text here' }), status: 'rejected' }];
    expect(studentView(rows).recap).toBeNull();
    expect(explanationsFor(rows)).toEqual({});
  });
  it('the job takes a course, and a lesson only if it is a plain id; workers may claim it', () => {
    expect(validateStudyAids({ courseId: 'C1' })).toEqual({ ok: true, payload: { courseId: 'C1' } });
    expect(validateStudyAids({ courseId: 'C1', lessonId: 'L1; DROP' }).ok).toBe(false);
    expect(validateStudyAids({}).ok).toBe(false);
    expect(claimTypes([STUDY_AIDS_JOB, 'nonsense'])).toEqual([STUDY_AIDS_JOB]);
  });
});

describe('approval gating on the real endpoints', () => {
  it('drafts are invisible to students; approving shows them; rejecting or editing takes them back', async () => {
    const r = await save([recap, hint, recall('1'), recall('2'), why]);
    expect(r.body).toMatchObject({ saved: 5, skipped: 0 });
    expect(await student()).toMatchObject({ recap: null, recall: [], hints: {}, lastTime: null });

    asAuthor();
    const list = (await call(adminGet, 'GET', undefined, '?courseId=C1')).body;
    expect(list.counts).toEqual({ draft: 5, approved: 0, rejected: 0 });
    expect(list.items[0].source_excerpt).toContain('Section');
    const ids = Object.fromEntries(list.items.map((i: any) => [`${i.kind}${i.ref_id}`, i.id]));

    expect((await call(adminPatch, 'PATCH', { id: ids.recap, status: 'approved' })).status).toBe(200);
    expect((await call(adminPatch, 'PATCH', { id: ids.hintscene2, status: 'approved' })).status).toBe(200);
    const s = await student();
    expect(s.recap).toEqual(['One', 'Two', 'Three']);
    expect(Object.keys(s.hints)).toEqual(['scene2']);
    expect(s.hints.scene2.steps).toHaveLength(2);
    expect(JSON.stringify(s)).not.toContain('A cap on liability');   // the answer text is never sent
    expect(s.recall).toEqual([]);                                     // not approved yet

    // editing an approved item sends it back to review
    expect((await call(adminPatch, 'PATCH', { id: ids.recap, body: { points: ['One!', 'Two', 'Three'] } })).body.status).toBe('draft');
    expect((await student()).recap).toBeNull();
    // rejecting removes it
    await call(adminPatch, 'PATCH', { id: ids.hintscene2, status: 'rejected' });
    expect((await student()).hints).toEqual({});
  });

  it('a hint that gives the answer cannot be approved, and an edited hint is checked again', async () => {
    await save([hint]);
    asAuthor();
    const id = (await call(adminGet, 'GET', undefined, '?courseId=C1')).body.items[0].id;
    const bad = await call(adminPatch, 'PATCH', { id, body: { steps: ['Start here.', 'The answer is a cap on liability.'] } });
    expect(bad.status).toBe(422);
    h.sqlite.prepare("UPDATE academy_study_aids SET body = ? WHERE id = ?").run(JSON.stringify({ steps: ['Start here.', 'It is a cap on liability.'] }), id);   // a leaking draft already in the table
    expect((await call(adminPatch, 'PATCH', { id, status: 'approved' })).status).toBe(422);
    expect((await call(adminPost, 'POST', { action: 'approve_all', courseId: 'C1' })).body).toMatchObject({ changed: 0, skipped: 1 });
    expect((await student()).hints).toEqual({});
  });

  it('a model draft that leaks the answer is not even stored', async () => {
    const r = await save([{ ...hint, body: { steps: ['Think.', 'The answer is a cap on liability.'] } }]);
    expect(r.body).toMatchObject({ saved: 0, skipped: 1 });
  });

  it('writing again replaces a draft or a rejected item but never an approved one', async () => {
    await save([recap]);
    asAuthor();
    const id = (await call(adminGet, 'GET', undefined, '?courseId=C1')).body.items[0].id;
    await call(adminPatch, 'PATCH', { id, status: 'approved' });
    const again = await save([{ ...recap, body: { points: ['New 1', 'New 2', 'New 3'] } }]);
    expect(again.body).toMatchObject({ saved: 0, skipped: 1 });
    expect((await student()).recap).toEqual(['One', 'Two', 'Three']);
    asAuthor(); await call(adminPatch, 'PATCH', { id, status: 'rejected' });
    expect((await save([{ ...recap, body: { points: ['New 1', 'New 2', 'New 3'] } }])).body.saved).toBe(1);
    expect((await student()).recap).toBeNull();                       // the new one is a draft again
  });

  it('only the AI job (a service key) may save drafts, and bulk approve covers drafts only', async () => {
    asAuthor();
    expect((await call(adminPost, 'POST', { action: 'save', items: [recap] })).status).toBe(403);
    await save([recap, recall('1')]);
    asAuthor();
    expect((await call(adminPost, 'POST', { action: 'approve_all', courseId: 'C1', lessonId: 'L1' })).body).toMatchObject({ changed: 2 });
    expect((await student()).recall).toHaveLength(1);
  });

  it('quiz explanations come only from approved rows', async () => {
    await save([why]);
    expect(await approvedExplanations(h.db, ['Q1'])).toEqual({});
    asAuthor();
    const id = (await call(adminGet, 'GET', undefined, '?courseId=C1')).body.items[0].id;
    await call(adminPatch, 'PATCH', { id, status: 'approved' });
    expect(await approvedExplanations(h.db, ['Q1', 'Q2'])).toMatchObject({ Q1: { text: expect.stringContaining('cap'), section: 'Cap' } });
  });

  it('a student sees "Last time" from the lesson finished most recently, only if its recap is approved', async () => {
    await save([recap]);
    h.sqlite.exec("INSERT INTO academy_lesson_progress (id, user_id, lesson_id, completed, completed_at) VALUES ('p1', 'U1', 'L1', 1, '2026-12-01')");
    const L2 = async () => (await call(studentGet, 'GET', undefined, '?lessonId=L2')).body;
    expect((await L2()).lastTime).toBeNull();
    asAuthor();
    const id = (await call(adminGet, 'GET', undefined, '?courseId=C1')).body.items[0].id;
    await call(adminPatch, 'PATCH', { id, status: 'approved' });
    expect((await L2()).lastTime).toMatchObject({ title: 'Caps', points: ['One', 'Two', 'Three'] });
  });

  it('what a student does with an aid is stored privately, and only for approved aids', async () => {
    await save([recall('1')]);
    asAuthor();
    const id = (await call(adminGet, 'GET', undefined, '?courseId=C1')).body.items[0].id;
    const ev = { lessonId: 'L1', aidId: id, event: 'recall_answer', detail: { choice: 1, correct: true } };
    expect((await call(studentPost, 'POST', ev)).status).toBe(404);   // still a draft
    await call(adminPatch, 'PATCH', { id, status: 'approved' });
    expect((await call(studentPost, 'POST', ev)).body.success).toBe(true);
    expect(h.sqlite.prepare("SELECT user_id, event, detail FROM academy_study_aid_events").all()).toEqual([{ user_id: 'U1', event: 'recall_answer', detail: '{"choice":1,"correct":true}' }]);
  });
});

describe('the course package', () => {
  it('carries approved aids only, so the school never gets a draft', async () => {
    await save([recap, recall('1')]);
    asAuthor();
    const items = (await call(adminGet, 'GET', undefined, '?courseId=C1')).body.items;
    await call(adminPatch, 'PATCH', { id: items.find((i: any) => i.kind === 'recap').id, status: 'approved' });
    const pkg = await buildPackage(h.db, 'C1', { version: 1, by: 'a' });
    expect(pkg!.studyAids!.map(a => a.kind)).toEqual(['recap']);
    expect(pkg!.studyAids![0]).not.toHaveProperty('answer_text');
    expect(pkg!.studyAids![0]).not.toHaveProperty('status');
  });
});

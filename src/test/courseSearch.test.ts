// @vitest-environment node
// Search and "Ask the course" on a real database: only live courses and lessons the student could open are ever listed or read;
// retrieval ranks the right section; the daily cap and the answer cache hold; a video script is used but never returned.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SignJWT } from 'jose';
import { freshDb } from './helpers/sqliteDb';

const model = vi.hoisted(() => ({ calls: 0, reply: 'Send it sixty days before the contract ends. Keep a copy of the notice.', fail: null as null | 'limit' | 'none' }));
vi.mock('../../functions/api/academy/ai/_tutorModels', async (orig) => {
  const real = await orig<any>();
  return { ...real, streamTutor: async function* () {
    model.calls++;
    if (model.fail) throw new real.TutorUnavailable(model.fail);
    yield { text: model.reply, model: 'test-model' };
  } };
});
import { onRequestGet as searchGet } from '../../functions/api/academy/search';
import { onRequestPost as askPost, resultsOf } from '../../functions/api/academy/ai/ask-course';
import { searchScope, openLessons, twoLines, modelSaidNotCovered, cacheKey, NOT_COVERED, type LessonRow } from '../../functions/api/academy/_courseSearch';

const SECRET = 'a-long-test-secret-for-the-academy-login';
const token = (sub: string) => new SignJWT({ email: `${sub}@x.com`, role: 'student' }).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).setExpirationTime('2h').sign(new TextEncoder().encode(SECRET));
const kv = () => { const m = new Map<string, string>(); return { m, get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => { m.set(k, v); } } as any; };
let h: ReturnType<typeof freshDb>; let KV: ReturnType<typeof kv>;
const env = (o: Record<string, unknown> = {}) => ({ DB: h.db, ACADEMY_JWT_SECRET: SECRET, ENQUIRY_KV: KV, ...o });
const post = async (who: string | null, body: unknown, over: Record<string, unknown> = {}) => {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }; if (who) headers.Authorization = `Bearer ${await token(who)}`;
  const r = await askPost({ request: new Request('https://x.test/api/academy/ai/ask-course', { method: 'POST', headers, body: JSON.stringify(body) }), env: env(over), params: {}, waitUntil: () => {} } as any);
  return { status: r.status, text: await r.text() };
};
const parse = (r: { text: string }) => JSON.parse(r.text);
const getIndex = async (who: string | null) => {
  const headers: Record<string, string> = {}; if (who) headers.Authorization = `Bearer ${await token(who)}`;
  const r = await searchGet({ request: new Request('https://x.test/api/academy/search', { headers }), env: env(), params: {}, waitUntil: () => {} } as any);
  return { status: r.status, body: await r.json() as any };
};
const SCRIPT = JSON.stringify({ scenes: [{ title: 'Scene one', narration: 'Remember the pelican handshake rule: always countersign the schedule before the pelican leaves the building.' }] });

beforeEach(() => {
  KV = kv(); model.calls = 0; model.fail = null; model.reply = 'Send it sixty days before the contract ends. Keep a copy of the notice.';
  h = freshDb();
  const now = new Date().toISOString();
  h.sqlite.exec(`
    INSERT INTO academy_courses (id, title, description, level, duration, category, price_usd, price_inr, status, created_at, updated_at) VALUES
      ('C1', 'Contract Basics', 'd', 'Beginner', '4w', 'CLM', 30, 2500, 'published', 'n', 'n'), ('C2', 'Hidden draft', 'd', 'Beginner', '4w', 'CLM', 30, 2500, 'draft', 'n', 'n');
    INSERT INTO academy_modules (id, course_id, title, sort_order, is_published) VALUES ('M1', 'C1', 'Notices', 1, 1), ('M2', 'C2', 'Draft module', 1, 1);
    INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_published, is_preview, drip_days) VALUES
      ('L1', 'M1', 'Renewal notices', 'blocks', 1, 1, 1, 0), ('L2', 'M1', 'Indemnity limits', 'blocks', 2, 1, 0, 0), ('L3', 'M1', 'Arbitration clauses', 'blocks', 3, 1, 0, 0),
      ('L4', 'M1', 'Unpublished lesson', 'blocks', 4, 0, 0, 0), ('LD', 'M2', 'Draft course preview', 'blocks', 1, 1, 1, 0);
    INSERT INTO academy_users (id, email, password_hash, full_name, created_at, updated_at) VALUES ('U1', 'u1@x.com', 'x', 'One', 'n', 'n'), ('U2', 'u2@x.com', 'x', 'Two', 'n', 'n'), ('U3', 'u3@x.com', 'x', 'Three', 'n', 'n');
    INSERT INTO academy_enrollments (id, user_id, course_id, enrolled_at, status) VALUES ('E1', 'U1', 'C1', '2024-01-01T00:00:00.000Z', 'active'), ('E3', 'U3', 'C1', '${now}', 'active');
    INSERT INTO academy_lesson_progress (id, user_id, lesson_id, completed, completed_at) VALUES ('P1', 'U1', 'L1', 1, 'n'), ('P3', 'U3', 'L1', 1, 'n');`);
  const sec = h.sqlite.prepare('INSERT INTO academy_lesson_sections (id, lesson_id, section_type, sort_order, content, is_mandatory, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)');
  sec.run('s1', 'L1', 'markdown', 1, '# Renewal notice period\nA renewal notice must be sent sixty days before the contract ends, in writing, to the named contact.', 'n');
  sec.run('s2', 'L2', 'markdown', 1, '# Indemnity cap\nAn indemnity cap limits what one side can claim from the other if something goes wrong.', 'n');
  sec.run('s3', 'L3', 'markdown', 1, '# Arbitration seat\nThe arbitration clause names the seat and the rules; the seat decides which court may help.', 'n');
  h.sqlite.prepare(`INSERT INTO academy_video_drafts (id, course_id, lesson_id, version, status, script, created_at, updated_at) VALUES ('D1', 'C1', 'L2', 1, 'published', ?, 'n', 'n')`).run(SCRIPT);
});

describe('what a student may find', () => {
  it('lists only live courses, and only the lessons the student can open', async () => {
    const ids = async (u: string | null) => (await searchScope(h.db, u, null)).lessons.map(l => l.lessonId);
    expect(await ids(null)).toEqual(['L1']);              // a visitor: the free preview only, none of the draft course
    expect(await ids('U2')).toEqual(['L1']);              // signed in, not enrolled: same
    expect(await ids('U1')).toEqual(['L1', 'L2']);        // finished L1, so L2 is open; L3 is still closed; L4 is unpublished
    const s = await searchScope(h.db, 'U1', null);
    expect(s.courses.map(c => c.id)).toEqual(['C1']);
    expect(s.courses[0].enrolled).toBe(true);
    expect(JSON.stringify(s)).not.toMatch(/Hidden draft|Draft course preview|Arbitration|Unpublished/);
  });

  it('keeps a lesson behind its drip delay or fixed unlock date closed', async () => {
    h.sqlite.exec(`UPDATE academy_lessons SET drip_days = 5 WHERE id = 'L2'`);
    expect((await searchScope(h.db, 'U3', null)).lessons.map(l => l.lessonId)).toEqual(['L1']);     // enrolled today: five days to wait
    expect((await searchScope(h.db, 'U1', null)).lessons.map(l => l.lessonId)).toEqual(['L1', 'L2']); // enrolled in 2024: open
    h.sqlite.exec(`UPDATE academy_lessons SET drip_days = 0, unlock_date = '2999-01-01T00:00:00.000Z' WHERE id = 'L2'`);
    expect((await searchScope(h.db, 'U1', null)).lessons.map(l => l.lessonId)).toEqual(['L1']);
  });

  it('applies the same rule to a plain list of rows (order, completion, preview)', () => {
    const row = (id: string, o: Partial<LessonRow> = {}): LessonRow => ({ lessonId: id, title: id, isPreview: false, completed: false, moduleTitle: 'm', courseId: 'C', courseTitle: 'c', lessonDrip: 0, moduleDrip: 0, lessonUnlock: null, moduleUnlock: null, ...o });
    const enrolled = new Map([['C', '2024-01-01T00:00:00.000Z']]);
    expect(openLessons([row('a'), row('b'), row('c')], enrolled).map(l => l.lessonId)).toEqual(['a']);
    expect(openLessons([row('a', { completed: true }), row('b'), row('c')], enrolled).map(l => l.lessonId)).toEqual(['a', 'b']);
    expect(openLessons([row('a'), row('b', { isPreview: true })], new Map()).map(l => l.lessonId)).toEqual(['b']);
  });

  it('serves the index to a visitor and to a student, and never a locked lesson', async () => {
    const v = await getIndex(null); expect(v.status).toBe(200); expect(v.body.signedIn).toBe(false); expect(v.body.lessons.map((l: any) => l.id)).toEqual(['L1']);
    const s = await getIndex('U1'); expect(s.body.signedIn).toBe(true); expect(s.body.lessons.map((l: any) => l.id)).toEqual(['L1', 'L2']);
    expect(JSON.stringify(s.body)).not.toContain('pelican');
  });
});

describe('Ask the course', () => {
  it('needs a sign-in', async () => { expect((await post(null, { question: 'renewal notice' })).status).toBe(401); });

  it('ranks the right section first and gives a two-line answer', async () => {
    const r = parse(await post('U1', { question: 'How long before the end must I send a renewal notice?' }));
    expect(r.covered).toBe(true);
    expect(r.results[0]).toMatchObject({ lessonId: 'L1', heading: 'Renewal notice period', kind: 'text' });
    expect(r.answer).toBe('Send it sixty days before the contract ends. Keep a copy of the notice.');
    expect(model.calls).toBe(1);
  });

  it('answers an identical question from the cache without a model call or a use of the cap', async () => {
    const q = { question: 'How long before the end must I send a renewal notice?' };
    await post('U1', q);
    const again = parse(await post('U3', { question: 'how long before the end must i send a renewal notice' }));   // same words, another student with the same lessons open
    expect(model.calls).toBe(1); expect(again.cached).toBe(true); expect(again.answer).toContain('sixty days');
    const used = [...KV.m.keys()].filter((k: string) => k.startsWith('askcourse:cap:'));
    expect(used).toHaveLength(1);                           // only the first student's real call was counted
  });

  it('does not share a cached answer with a student who can read different lessons', async () => {
    const a = await cacheKey('all', 'what is an indemnity cap', ['L2:0:An indemnity cap limits what one side can claim.']);
    const b = await cacheKey('all', 'what is an indemnity cap', []);
    expect(a).not.toBe(b);
  });

  it('says plainly when the course does not cover it, with no model call', async () => {
    const r = parse(await post('U1', { question: 'How do I bake sourdough bread at home?' }));
    expect(r).toMatchObject({ covered: false, answer: null, results: [], note: NOT_COVERED }); expect(model.calls).toBe(0);
  });

  it('never reads or reveals a lesson the student cannot open yet', async () => {
    const r = parse(await post('U1', { question: 'What does the arbitration clause name, the seat and the rules?' }));
    expect(r.covered).toBe(false); expect(r.results).toEqual([]); expect(model.calls).toBe(0);
    expect(JSON.stringify(r)).not.toMatch(/Arbitration|seat decides/);
    const visitorLike = parse(await post('U2', { question: 'What is an indemnity cap?' }));    // not enrolled: L2 is closed to them
    expect(visitorLike.covered).toBe(false);
  });

  it('uses a video script to find the lesson but never returns a word of it', async () => {
    model.reply = 'Always countersign the schedule before the pelican leaves the building.';
    const r = await post('U1', { question: 'countersign the schedule before the pelican leaves' });
    const body = parse(r);
    expect(body.results[0]).toMatchObject({ lessonId: 'L2', kind: 'script', snippet: null, heading: '' });
    expect(r.text).not.toMatch(/pelican|countersign|Scene one/i);                 // neither the narration nor the scene names
    expect(body.answer).toBeNull();                                               // a recital of the script is withheld
    expect(body.note).toMatch(/matching lessons/);
  });

  it('stops writing answers at the daily cap but still lists the lessons, and says so', async () => {
    const first = parse(await post('U1', { question: 'How long before the end must I send a renewal notice?' }, { ASK_COURSE_DAILY_CAP: '1' }));
    expect(first.answer).toBeTruthy();
    const second = parse(await post('U1', { question: 'What does an indemnity cap limit one side to claim?' }, { ASK_COURSE_DAILY_CAP: '1' }));
    expect(second.answer).toBeNull(); expect(second.results[0].lessonId).toBe('L2'); expect(second.note).toMatch(/used today's 1 written answers/); expect(model.calls).toBe(1);
  });

  it('keeps the model out when no cap store is bound (the cap could not be enforced)', async () => {
    const r = parse(await post('U1', { question: 'How long before the end must I send a renewal notice?' }, { ENQUIRY_KV: undefined }));
    expect(model.calls).toBe(0); expect(r.answer).toBeNull(); expect(r.results[0].lessonId).toBe('L1');
  });

  it('degrades to the list of lessons when the free AI service is busy, and does not count it', async () => {
    model.fail = 'limit';
    const r = parse(await post('U1', { question: 'How long before the end must I send a renewal notice?' }));
    expect(r.answer).toBeNull(); expect(r.results[0].lessonId).toBe('L1'); expect(r.note).toMatch(/at its limit/);
    expect([...KV.m.keys()].some((k: string) => k.startsWith('askcourse:cap:'))).toBe(false);
  });

  it('limits the search to one course when asked, and refuses a course that is not live', async () => {
    const scoped = parse(await post('U1', { question: 'renewal notice sixty days', courseId: 'C1' })); expect(scoped.results[0].courseId).toBe('C1');
    expect((await post('U1', { question: 'renewal notice', courseId: 'C2' })).status).toBe(404);
  });

  it('stays out of a graded quiz attempt that is open', async () => {
    h.sqlite.exec(`INSERT INTO academy_quizzes (id, course_id, title) VALUES ('Q1', 'C1', 'Final'); INSERT INTO academy_quiz_sessions (id, user_id, quiz_id, started_at, expires_at, status) VALUES ('S1', 'U1', 'Q1', '${new Date().toISOString()}', '${new Date(Date.now() + 3_600_000).toISOString()}', 'in_progress')`);
    const r = parse(await post('U1', { question: 'How long before the end must I send a renewal notice?' }));
    expect(r.declined).toBe(true); expect(r.results).toEqual([]); expect(model.calls).toBe(0);
  });

  it('tells a student with nothing open that there is nothing to search yet', async () => {
    h.sqlite.exec(`UPDATE academy_lessons SET is_preview = 0`);
    const r = parse(await post('U2', { question: 'renewal notice' }));
    expect(r.covered).toBe(false); expect(r.note).toMatch(/no lessons open/);
  });
});

describe('answer text and results', () => {
  it('cuts a reply to two plain sentences', () => {
    expect(twoLines('**Send** it [early](http://x). Then check it. And a third sentence.')).toBe('Send it early. Then check it.');
    expect(twoLines('```js\ncode\n```')).toBe('');
    expect(twoLines('word '.repeat(200)).length).toBeLessThanOrEqual(361);
  });
  it('recognises the model saying the material does not cover it', () => {
    expect(modelSaidNotCovered('Not covered in this course.')).toBe(true);
    expect(modelSaidNotCovered('Renewal notices go out sixty days early; the lesson covers it in detail.')).toBe(false);
  });
  it('one result per section, scripts reduced to the lesson', () => {
    const p = (id: string, kind: 'text' | 'script', sectionIndex: number, heading: string) => ({ passage: { id, lessonId: 'L', lessonTitle: 'T', sectionIndex, heading, kind, text: 'some words here and there ' + id }, score: 3 });
    const out = resultsOf([p('a', 'text', 0, 'H'), p('b', 'text', 0, 'H'), p('c', 'script', -1, 'Scene'), p('d', 'script', -2, 'Scene 2')], [{ lessonId: 'L', title: 'T', moduleTitle: 'm', courseId: 'C', courseTitle: 'Course', isPreview: false }]);
    expect(out.map(o => o.kind)).toEqual(['text', 'script']); expect(out[1]).toMatchObject({ heading: '', snippet: null });
  });
});

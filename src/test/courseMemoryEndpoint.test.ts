// @vitest-environment node
// Course memory on a real SQLite database: a rejection with reasons is kept and reaches the next write; rules are added, edited and retired by a person only.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const ctx = vi.hoisted(() => ({ db: null as any, admin: { role: 'admin', email: 'aditya@x.com', permissions: ['academy'] } as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { onRequestPost as drafts } from '../../functions/api/admin/academy/video-drafts';
import { onRequestGet as getMemory, onRequestPost as postMemory } from '../../functions/api/admin/academy/course-memory';
import { onRequestGet as getRecord } from '../../functions/api/admin/academy/lesson-record';
import { onRequestGet as getTimeline } from '../../functions/api/admin/academy/lesson-timeline';
import { emptyDoc, newLesson, newModule } from '../../functions/api/admin/academy/_discovery';

function d1(sqlite: DatabaseSync) {
  const stmt = (sql: string, args: any[] = []) => ({ bind: (...a: any[]) => stmt(sql, a), first: async () => (sqlite.prepare(sql).get(...args) as any) ?? null, all: async () => ({ results: sqlite.prepare(sql).all(...args) as any[] }), run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }) });
  return { prepare: (sql: string) => stmt(sql), batch: async (l: any[]) => Promise.all(l.map(s => s.run())) };
}
const sql = (f: string) => readFileSync(`migrations/${f}`, 'utf8');
const post = async (fn: any, body: unknown, headers: Record<string, string> = {}) => { const r = await fn({ request: new Request('https://x.test/api', { method: 'POST', headers, body: JSON.stringify(body) }), env: {}, waitUntil: () => {} }); return { status: r.status, body: await r.json() as any }; };
const get = async (fn: any, qs: string) => { const r = await fn({ request: new Request(`https://x.test/api?${qs}`), env: {} }); return { status: r.status, body: await r.json() as any }; };

let sqlite: DatabaseSync;
beforeEach(() => {
  sqlite = new DatabaseSync(':memory:'); ctx.db = d1(sqlite); ctx.admin = { role: 'admin', email: 'aditya@x.com', permissions: ['academy'] };
  for (const f of ['0030_ai_jobs.sql', '0034_lesson_reviews_versions.sql', '0037_video_workflow.sql', '0038_course_discovery.sql', '0044_plan_changes.sql', '0045_course_memory.sql']) { try { sqlite.exec(sql(f)); } catch (e: any) { if (!/duplicate column|already exists/i.test(e.message)) throw e; } }
  sqlite.exec(`CREATE TABLE academy_lessons (id TEXT, module_id TEXT, title TEXT);
    INSERT INTO academy_lessons VALUES ('L1', 'M1', 'Indemnity'), ('L2', 'M1', 'Liability'), ('L3', 'M1', 'Caps');`);
  const d = emptyDoc();
  d.modules = [{ ...newModule('Risk'), id: 'm1', moduleId: 'M1', lessons: ['L1', 'L2', 'L3'].map((id, i) => ({ ...newLesson(`Lesson ${i}`), id: `les${i}`, lessonId: id })) }];
  sqlite.prepare("INSERT INTO academy_discovery (id, title, status, doc, version, course_id, created_at, updated_at) VALUES ('D1', 'C', 'converted', ?, 1, 'C1', 'now', 'now')").run(JSON.stringify(d));
});
const draft = (id: string, lesson: string, status = 'review') => sqlite.prepare("INSERT INTO academy_video_drafts (id, course_id, lesson_id, version, status, created_at, updated_at) VALUES (?, 'C1', ?, 1, ?, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')").run(id, lesson, status);

describe('rejecting with reasons (M2)', () => {
  it('keeps the reasons and the note, and the next write for that lesson is told about them (N6)', async () => {
    draft('d1', 'L1');
    expect((await post(drafts, { action: 'reject', draftId: 'd1', tags: ['wrong_facts', 'bogus'], note: 'Scene 2 invents a number' })).status).toBe(200);
    const rec = (await get(getRecord, 'courseId=C1&lessonId=L1')).body;
    expect(rec.memory.text).toContain('rejected: Wrong or invented facts; "Scene 2 invents a number"');
    expect(rec.memory.place).toContain('Module: Risk');
    // another lesson is not told about it
    expect((await get(getRecord, 'courseId=C1&lessonId=L2')).body.memory.text).not.toContain('Wrong or invented');
  });
  it('a script rejected before reasons existed still counts, with its note', async () => {
    sqlite.prepare("INSERT INTO academy_video_drafts (id, course_id, lesson_id, version, status, note, created_at, updated_at) VALUES ('old', 'C1', 'L1', 1, 'rejected', 'Too salesy', 'x', '2026-11-01')").run();
    expect((await get(getRecord, 'courseId=C1&lessonId=L1')).body.memory.text).toContain('"Too salesy"');
  });
});

describe('course rules (M3, M5)', () => {
  it('suggests a rule after the same reason on two lessons; a person adds it; it reaches every lesson; retiring it removes it', async () => {
    draft('d1', 'L1'); draft('d2', 'L2');
    await post(drafts, { action: 'reject', draftId: 'd1', tags: ['legal_advice'] });
    await post(drafts, { action: 'reject', draftId: 'd2', tags: ['legal_advice'] });
    const m = (await get(getMemory, 'courseId=C1')).body;
    expect(m.rules).toEqual([]);                                         // the AI suggests, it never adds
    expect(m.suggestions).toHaveLength(1);
    expect(m.learned[0]).toMatchObject({ tag: 'legal_advice', times: 2 });
    const added = await post(postMemory, { action: 'add', courseId: 'C1', text: m.suggestions[0].text, tag: 'legal_advice', fromSuggestion: true });
    expect(added.status).toBe(201);
    expect((await get(getMemory, 'courseId=C1')).body.suggestions).toEqual([]);   // covered now
    expect((await get(getRecord, 'courseId=C1&lessonId=L3')).body.memory.text).toContain('COURSE RULES');
    await post(postMemory, { action: 'edit', id: added.body.id, text: 'Never present law as advice or certain fact.' });
    expect((await get(getRecord, 'courseId=C1&lessonId=L3')).body.memory.text).toContain('Never present law as advice or certain fact.');
    await post(postMemory, { action: 'retire', id: added.body.id });
    expect((await get(getRecord, 'courseId=C1&lessonId=L3')).body.memory.text).not.toContain('COURSE RULES');
    await post(postMemory, { action: 'restore', id: added.body.id });
    expect((await get(getMemory, 'courseId=C1')).body.rules[0].status).toBe('active');
  });
  it('only a person sets rules, and a rule must be a sentence', async () => {
    expect((await post(postMemory, { action: 'add', courseId: 'C1', text: 'No' })).status).toBe(400);
    expect((await post(postMemory, { action: 'add', courseId: 'C1', text: 'Always give an everyday example.' }, { 'X-Acting-As': 'a@x.com' })).status).toBe(403);
    ctx.admin = { role: 'service', email: 'svc', permissions: ['academy'] };
    expect((await post(postMemory, { action: 'add', courseId: 'C1', text: 'Always give an everyday example.' })).status).toBe(403);
  });
});

describe('what learners said (M7)', () => {
  it('wrong and unclear reports are part of the course memory, with the waiting ones counted', async () => {
    sqlite.prepare("INSERT INTO academy_content_feedback (id, course_id, lesson_id, category, message, user_id, status, created_at) VALUES ('f1', 'C1', 'L1', 'wrong', 'The cap is not always 100%', 'u1', 'new', '2026-12-13T09:00:00Z'), ('f2', 'C1', 'L1', 'unclear', 'Scene 3 is hard to follow', 'u2', 'done', '2026-12-12T09:00:00Z'), ('f3', 'C1', 'L1', 'love', 'Great video', 'u3', 'new', '2026-12-12T10:00:00Z')").run();
    const m = (await get(getMemory, 'courseId=C1')).body;
    expect(m.fromLearners.open).toBe(1);
    expect(m.fromLearners.items.map((x: any) => x.category)).toEqual(['wrong', 'unclear']);              // praise is not a problem report
    expect(m.fromLearners.items[0]).toMatchObject({ lesson: 'Indemnity', status: 'new' });
  });
});

describe('lesson timeline (M1)', () => {
  it('lists scripts, rejections with their reasons, text saves, reviews, learner feedback and plan changes, newest first', async () => {
    sqlite.prepare("INSERT INTO academy_video_drafts (id, course_id, lesson_id, version, status, created_by, created_at, updated_at) VALUES ('d9', 'C1', 'L1', 1, 'review', 'ai', '2026-12-01T10:00:00Z', 'x')").run();
    await post(drafts, { action: 'reject', draftId: 'd9', tags: ['repeats'], note: 'Scene 5 repeats scene 4' });
    sqlite.prepare("UPDATE academy_rejections SET rejected_at = '2026-12-12T12:00:00Z'").run();
    sqlite.prepare("INSERT INTO academy_lesson_reviews VALUES ('L1', 'satyam@x.com', '2026-12-12T09:00:00Z', 'Read it, fine')").run();
    sqlite.prepare("INSERT INTO academy_content_feedback (id, course_id, lesson_id, category, message, user_id, status, created_at) VALUES ('f1', 'C1', 'L1', 'wrong', 'The cap is not always 100%', 'u1', 'new', '2026-12-13T09:00:00Z')").run();
    sqlite.prepare("INSERT INTO academy_plan_log (id, discovery_id, at, actor, kind, summary, detail) VALUES ('g1', 'D1', '2026-12-11T09:00:00Z', 'aditya@x.com', 'approved', 'Approved', ?)").run(JSON.stringify([{ kind: 'changed', label: 'Lesson "Indemnity": summary', before: 'Old', after: 'New' }]));
    const ev = (await get(getTimeline, 'courseId=C1&lessonId=L1')).body.events as any[];
    expect(ev.map(e => e.kind)).toEqual(['feedback', 'rejection', 'review', 'plan', 'script']);     // newest first
    expect(ev.find(e => e.kind === 'rejection')).toMatchObject({ what: 'Script rejected', why: 'Repeats itself; Scene 5 repeats scene 4' });
    expect(ev[0]).toMatchObject({ what: 'Said it is wrong (waiting)' });
  });
});

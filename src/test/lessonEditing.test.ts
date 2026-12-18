// @vitest-environment node
// R9 and R6 for lessons: who else has a lesson open, and a save over someone else's newer save is stopped unless the editor chose to replace it.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshDb } from './helpers/sqliteDb';

const ctx = vi.hoisted(() => ({ admin: null as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { onRequestPost as presencePost, onRequestDelete as presenceDelete } from '../../functions/api/admin/academy/lesson-presence';
import { onRequestPut as sectionsPut } from '../../functions/api/admin/academy/lessons/[id]/sections';

const SATYAM = { role: 'superadmin', email: 'satyam@x.com', permissions: ['academy'] };
const ADITYA = { role: 'admin', email: 'aditya@x.com', permissions: ['academy'] };
let h: ReturnType<typeof freshDb>;

beforeEach(() => {
  h = freshDb();
  h.sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, category, created_at, updated_at) VALUES ('C1', 'Course', 'd', 'Beginner', '1w', 'CLM', 'n', 'n');
    INSERT INTO academy_modules (id, course_id, title, sort_order) VALUES ('M1', 'C1', 'Risk', 1);
    INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order) VALUES ('L1', 'M1', 'Indemnity', 'blocks', 1);
    INSERT INTO admin_users (id, email, name, role, permissions) VALUES ('u1', 'aditya@x.com', 'Aditya', 'admin', '[]');`);
  ctx.db = h.db;
});

const ping = async (who: any) => { ctx.admin = who; const r = await presencePost({ request: new Request('https://x.test/api', { method: 'POST', body: JSON.stringify({ lessonId: 'L1' }) }), env: {}, params: {}, waitUntil: () => {} } as any); return await r.json() as any; };
const leave = async (who: any) => { ctx.admin = who; await presenceDelete({ request: new Request('https://x.test/api?lessonId=L1', { method: 'DELETE' }), env: {}, params: {}, waitUntil: () => {} } as any); };
const save = async (who: any, body: any) => { ctx.admin = who; const r = await sectionsPut({ request: new Request('https://x.test/api', { method: 'PUT', body: JSON.stringify(body) }), env: {}, params: { id: 'L1' }, waitUntil: () => {} } as any); return { status: r.status, body: await r.json() as any }; };
const text = (t: string) => [{ section_type: 'markdown', content: t, is_mandatory: true }];

describe('lesson presence (R9)', () => {
  it('shows who else has the lesson open, by name, and forgets them when they leave or go quiet', async () => {
    expect((await ping(ADITYA)).others).toEqual([]);
    const s = await ping(SATYAM);
    expect(s.others).toEqual([expect.objectContaining({ email: 'aditya@x.com', name: 'Aditya' })]);
    expect((await ping(ADITYA)).others.map((o: any) => o.name)).toEqual(['satyam']);
    await leave(ADITYA);
    expect((await ping(SATYAM)).others).toEqual([]);
    h.sqlite.prepare("UPDATE academy_edit_presence SET seen_at = '2020-01-01T00:00:00.000Z' WHERE admin_email = 'satyam@x.com'").run();
    expect((await ping(ADITYA)).others).toEqual([]);
  });
});

describe('a save over a newer save (R6)', () => {
  it('is stopped with who saved, and goes through when the editor chooses to replace it', async () => {
    expect((await save(ADITYA, { sections: text('first') })).status).toBe(200);
    const base = (h.sqlite.prepare("SELECT MAX(created_at) AS at FROM academy_lesson_sections WHERE lesson_id = 'L1'").get() as any).at;
    await new Promise(r => setTimeout(r, 5));
    expect((await save(SATYAM, { sections: text('satyam'), baseAt: base })).status).toBe(200);
    const stale = await save(ADITYA, { sections: text('aditya'), baseAt: base });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ conflict: true, savedBy: 'satyam@x.com' });
    expect((h.sqlite.prepare("SELECT content FROM academy_lesson_sections WHERE lesson_id = 'L1'").get() as any).content).toBe('satyam');
    expect((await save(ADITYA, { sections: text('aditya'), baseAt: base, force: true })).status).toBe(200);
    const versions = h.sqlite.prepare("SELECT sections_json FROM academy_lesson_versions WHERE lesson_id = 'L1'").all() as any[];
    expect(versions.some(v => v.sections_json.includes('satyam'))).toBe(true);
  });
  it('an old client that sends no base time saves as before', async () => {
    await save(ADITYA, { sections: text('first') });
    expect((await save(SATYAM, { sections: text('second') })).status).toBe(200);
  });
});

describe('lesson save errors', () => {
  it('refuses a block too long for one row, in plain words, and keeps the lesson as it was', async () => {
    await save(ADITYA, { sections: text('keep me') });
    const r = await save(ADITYA, { sections: text('x'.repeat(900_001)) });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/too long to save/);
    expect((h.sqlite.prepare("SELECT content FROM academy_lesson_sections WHERE lesson_id = 'L1'").get() as any).content).toBe('keep me');
  });
  it('says what the database said when a save fails, not only that it failed', async () => {
    h.sqlite.exec('DROP TABLE academy_lesson_versions');
    await save(ADITYA, { sections: text('first') }).catch(() => null);
    const r = await save(ADITYA, { sections: text('second') });
    expect(r.status).toBe(500);
    expect(r.body.error).toMatch(/^Failed to save lesson content: .+/);
  });
});

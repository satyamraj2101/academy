// @vitest-environment node
// The real lesson-board endpoint on a real SQLite database: one row per planned lesson, text start, and the open out-of-date marks.
import { describe, it, expect, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const ctx = vi.hoisted(() => ({ db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: { role: 'admin', email: 'a@x.com', permissions: ['academy'] }, db: ctx.db } }), hasPermission: () => true }));
vi.mock('../../functions/api/admin/academy/_planDb', () => ({
  collectPlanFacts: async () => ({ course: { id: 'C1', title: '', description: '', level: '', duration: '' }, modules: [{ id: 'M1', title: 'Risk', description: '', sort: 1, quizzes: 0, lessons: [{ id: 'L1', title: 'Indemnity', sort: 1, textChars: 800, review: 'reviewed', hasVideo: false, draft: 'review', assignments: 0 }] }] }),
}));
import { onRequestGet } from '../../functions/api/admin/academy/lesson-board';
import { emptyDoc, newLesson, newModule } from '../../functions/api/admin/academy/_discovery';

function d1(sqlite: DatabaseSync) {
  const stmt = (sql: string, args: any[] = []) => ({ bind: (...a: any[]) => stmt(sql, a), first: async () => (sqlite.prepare(sql).get(...args) as any) ?? null, all: async () => ({ results: sqlite.prepare(sql).all(...args) as any[] }), run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }) });
  return { prepare: (sql: string) => stmt(sql) };
}

describe('GET /lesson-board', () => {
  it('returns the board with text start and out-of-date marks, and refuses a bad id', async () => {
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(readFileSync('migrations/0038_course_discovery.sql', 'utf8') + readFileSync('migrations/0044_plan_changes.sql', 'utf8') + readFileSync('migrations/0037_video_workflow.sql', 'utf8'));
    sqlite.exec(`CREATE TABLE academy_modules (id TEXT, course_id TEXT); CREATE TABLE academy_lessons (id TEXT, module_id TEXT, title TEXT);
      CREATE TABLE academy_lesson_sections (id TEXT, lesson_id TEXT, section_type TEXT, sort_order INT, content TEXT);
      INSERT INTO academy_modules VALUES ('M1', 'C1'); INSERT INTO academy_lessons VALUES ('L1', 'M1', 'Indemnity');
      INSERT INTO academy_lesson_sections VALUES ('s1', 'L1', 'markdown', 1, 'Indemnity   means\n paying for loss.');
      INSERT INTO academy_video_drafts (id, course_id, lesson_id, version, status, created_at, updated_at) VALUES ('dr1', 'C1', 'L1', 1, 'approved', 'now', 'now');
      INSERT INTO academy_stale VALUES ('x1', 'C1', 'L1', 'script', 'ch', 'The course builder: title changed', 'now', NULL, NULL);
      INSERT INTO academy_stale VALUES ('x2', 'C1', 'L1', 'text', 'ch', 'old', 'now', 'later', 'a@x.com');`);
    const doc = emptyDoc(); doc.modules = [{ ...newModule('Risk'), id: 'm1', moduleId: 'M1', lessons: [{ ...newLesson('Indemnity'), id: 'a', lessonId: 'L1' }, { ...newLesson('Caps'), id: 'b' }] }];
    sqlite.prepare("INSERT INTO academy_discovery (id, title, status, doc, version, course_id, created_at) VALUES ('D1', 'C', 'converted', ?, 3, 'C1', 'now')").run(JSON.stringify(doc));
    ctx.db = d1(sqlite);

    const res = await onRequestGet({ request: new Request('https://x.test/api?discoveryId=D1'), env: {} } as any);
    const j = await res.json() as any;
    expect(res.status).toBe(200);
    expect(j.board.rows.map((r: any) => r.title)).toEqual(['Indemnity', 'Caps']);
    expect(j.board.rows[0]).toMatchObject({ video: { state: 'review' }, outOfDate: { script: true, text: false }, text: { snippet: 'Indemnity means paying for loss.' } });
    expect(j.board.rows[0].video.scriptId).toBe('dr1');
    expect(j.board.rows[1].lessonId).toBeNull();
    expect(j.board.counts).toMatchObject({ lessons: 2, outOfDate: 1, notCreated: 1 });
    expect((await onRequestGet({ request: new Request('https://x.test/api?discoveryId=bad id'), env: {} } as any)).status).toBe(400);
  });
});

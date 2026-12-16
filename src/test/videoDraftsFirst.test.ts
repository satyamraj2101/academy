// @vitest-environment node
// video-drafts on a real SQLite database: a script can start from the plan record, and the text is drafted from the approved script without overwriting a person's text.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const ctx = vi.hoisted(() => ({ db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: { role: 'admin', email: 'a@x.com', permissions: ['academy'] }, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { onRequestPost } from '../../functions/api/admin/academy/video-drafts';
import { emptyDoc, newLesson, newModule } from '../../functions/api/admin/academy/_discovery';

function d1(sqlite: DatabaseSync) {
  const stmt = (sql: string, args: any[] = []) => ({ bind: (...a: any[]) => stmt(sql, a), first: async () => (sqlite.prepare(sql).get(...args) as any) ?? null, all: async () => ({ results: sqlite.prepare(sql).all(...args) as any[] }), run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }) });
  return { prepare: (sql: string) => stmt(sql), batch: async (list: any[]) => Promise.all(list.map(s => s.run())) };
}
const post = async (body: unknown) => { const r = await onRequestPost({ request: new Request('https://x.test/api', { method: 'POST', body: JSON.stringify(body) }), env: {}, waitUntil: () => {} } as any); return { status: r.status, body: await r.json() as any }; };
const sql = (f: string) => readFileSync(`migrations/${f}`, 'utf8');

let sqlite: DatabaseSync;
function seed(record: object) {
  const d = emptyDoc();
  d.modules = [{ ...newModule('Risk'), id: 'm1', moduleId: 'M1', lessons: [{ ...newLesson('Indemnity'), id: 'a', lessonId: 'L1', ...record }] }];
  sqlite.prepare("INSERT INTO academy_discovery (id, title, status, doc, version, course_id, created_at, updated_at) VALUES ('D1', 'C', 'converted', ?, 1, 'C1', 'now', 'now')").run(JSON.stringify(d));
}
beforeEach(() => {
  sqlite = new DatabaseSync(':memory:'); ctx.db = d1(sqlite);
  for (const f of ['0030_ai_jobs.sql', '0034_lesson_reviews_versions.sql', '0037_video_workflow.sql', '0038_course_discovery.sql', '0044_plan_changes.sql', '0042_job_run_after.sql', '0055_approved_lesson_versions.sql']) { try { sqlite.exec(sql(f)); } catch (e: any) { if (!/duplicate column|already exists/i.test(e.message)) throw e; } }
  sqlite.exec(`CREATE TABLE academy_modules (id TEXT, course_id TEXT, sort_order INT DEFAULT 1); CREATE TABLE academy_lessons (id TEXT, module_id TEXT, title TEXT, sort_order INT DEFAULT 1);
    CREATE TABLE IF NOT EXISTS academy_lesson_sections (id TEXT, lesson_id TEXT, section_type TEXT, sort_order INT, content TEXT, is_mandatory INT, created_at TEXT);
    INSERT INTO academy_modules (id, course_id) VALUES ('M1', 'C1'); INSERT INTO academy_lessons (id, module_id, title) VALUES ('L1', 'M1', 'Indemnity');
    INSERT INTO academy_course_briefs (id, course_id, lesson_id, qkey, question, answer, skipped, required, source, created_at) VALUES ('b1', 'C1', '', 'audience', 'Who?', 'In-house counsel', 0, 1, 'standard', 'now');`);
});
const full = { summary: 'Who pays when something goes wrong in a deal.', objectives: ['Explain indemnity'], keyPoints: ['It shifts loss', 'It is often capped'] };

describe('writing a script before any lesson text exists (ST-G)', () => {
  it('starts from a complete plan record', async () => {
    seed(full);
    const r = await post({ action: 'write', courseId: 'C1', lessonId: 'L1' });
    expect(r.status).toBe(202);
    expect((sqlite.prepare('SELECT status FROM academy_video_drafts').get() as any).status).toBe('writing');
  });
  it('refuses an incomplete record and says what is missing', async () => {
    seed({ summary: '', objectives: [], keyPoints: ['one'] });
    const r = await post({ action: 'write', courseId: 'C1', lessonId: 'L1' });
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/summary/); expect(r.body.error).toMatch(/goal/); expect(r.body.error).toMatch(/key points/);
  });
  it('write-all skips such a lesson with the reason, and queues a ready one', async () => {
    seed({ summary: '', objectives: [], keyPoints: [] });
    expect((await post({ action: 'write-all', courseId: 'C1' })).body).toMatchObject({ queued: 0, skipped: [{ lessonId: 'L1' }] });
    sqlite.exec('DELETE FROM academy_discovery'); seed(full);
    expect((await post({ action: 'write-all', courseId: 'C1' })).body.queued).toBe(1);
  });
});

describe('text from the approved script (ST-I)', () => {
  const script = JSON.stringify({ scenes: [{ id: 'a', spoken: 'An indemnity clause makes one party pay for the loss of the other.', slide: { layout: 'bullets', title: 'What it is' } }] });
  const draft = (status: string) => sqlite.prepare("INSERT INTO academy_video_drafts (id, course_id, lesson_id, version, status, script, created_at, updated_at) VALUES ('d1', 'C1', 'L1', 1, ?, ?, 'now', 'now')").run(status, script);

  it('writes the text, keeps the video block, and leaves the lesson needing review', async () => {
    seed(full); draft('approved');
    sqlite.prepare("INSERT INTO academy_lesson_sections VALUES ('v', 'L1', 'interactive_video', 1, '{}', 0, 'now')").run();
    const r = await post({ action: 'text-from-script', draftId: 'd1' });
    expect(r.status).toBe(200); expect(r.body.needsReview).toBe(true);
    const rows = sqlite.prepare('SELECT section_type, content FROM academy_lesson_sections ORDER BY sort_order').all() as any[];
    expect(rows.map(x => x.section_type)).toEqual(['markdown', 'interactive_video']);
    expect(rows[0].content).toContain('## What it is');
  });
  it('refuses a script nobody approved', async () => { seed(full); draft('review'); expect((await post({ action: 'text-from-script', draftId: 'd1' })).status).toBe(409); });
  it("never overwrites a person's text unless asked, and then keeps it in the history (N5)", async () => {
    seed(full); draft('published');
    const mine = 'My own lesson text. '.repeat(10);
    sqlite.prepare("INSERT INTO academy_lesson_sections VALUES ('t', 'L1', 'markdown', 1, ?, 1, 'now')").run(mine);
    const refused = await post({ action: 'text-from-script', draftId: 'd1' });
    expect(refused.status).toBe(409); expect(refused.body.needsReplace).toBe(true);
    expect((sqlite.prepare("SELECT content FROM academy_lesson_sections WHERE section_type = 'markdown'").get() as any).content).toBe(mine);
    const done = await post({ action: 'text-from-script', draftId: 'd1', replace: true });
    expect(done.body.versionKept).toBe(true);
    expect((sqlite.prepare('SELECT COUNT(*) AS n FROM academy_lesson_versions').get() as any).n).toBe(1);
  });
});

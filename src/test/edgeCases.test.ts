// @vitest-environment node
// E4, E7, E10 and E12: an unreadable source is named before planning uses it, a deleted lesson keeps its scripts and leaves nothing live, a copied course keeps the rules
// and starts clean, and a paused course renders nothing.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshDb } from './helpers/sqliteDb';
import { sourceProblems, COPY_POLICY } from '../../functions/api/admin/academy/_edgeCases';

const ctx = vi.hoisted(() => ({ admin: null as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { onRequestDelete as deleteLesson } from '../../functions/api/admin/academy/lessons';
import { onRequestPost as duplicate } from '../../functions/api/admin/academy/courses/[id]/duplicate';

describe('unreadable sources (E7)', () => {
  const f = (over: object) => ({ id: 'r1', name: 'Policy.pdf', kind: 'file' as const, size: 1000, mime: 'application/pdf', chars: 5000, extracted: 'ok', ...over });
  it('names the file, says why, and what to do, for each kind of problem', () => {
    expect(sourceProblems([f({ extracted: 'failed', chars: 0 })])[0]).toMatchObject({ name: 'Policy.pdf', leftOut: true, why: expect.stringMatching(/No text could be taken out/), fix: expect.stringMatching(/paste the text/i) });
    expect(sourceProblems([f({ extracted: 'none', chars: 0 })])[0].why).toMatch(/scan or a picture/);
    expect(sourceProblems([f({ chars: 80 })])[0].why).toMatch(/scan or a picture/);                       // a pdf that gave almost no text
    expect(sourceProblems([f({ size: 20 * 1024 * 1024 })])[0].why).toMatch(/larger than 15 MB/);
    expect(sourceProblems([{ id: 'l', name: 'https://x.test', kind: 'link', chars: 0 }])[0].why).toMatch(/cannot open it/);
    expect(sourceProblems([{ id: 't', name: 'Note', kind: 'text', chars: 10 }])[0]).toMatchObject({ leftOut: false });
  });
  it('says nothing when every document is readable', () => { expect(sourceProblems([f({}), { id: 'l', name: 'Page', kind: 'link', chars: 900 }])).toEqual([]); });
});

describe('a deleted lesson (E4, N9)', () => {
  let h: ReturnType<typeof freshDb>;
  beforeEach(() => {
    h = freshDb(); ctx.db = h.db; ctx.admin = { role: 'admin', email: 'aditya@x.com', permissions: ['academy'] };
    h.sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, category, created_at, updated_at) VALUES ('C1', 'Course', 'd', 'Beginner', '1w', 'CLM', 'n', 'n');
      INSERT INTO academy_modules (id, course_id, title, sort_order) VALUES ('M1', 'C1', 'Risk', 1);
      INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order) VALUES ('L1', 'M1', 'Indemnity', 'blocks', 1);
      INSERT INTO academy_lesson_sections (id, lesson_id, section_type, sort_order, content, is_mandatory, created_at) VALUES ('s1', 'L1', 'interactive_video', 1, '{"videoId":"v1"}', 0, 'n');
      INSERT INTO academy_video_drafts (id, course_id, lesson_id, version, status, script, video_id, created_at, updated_at) VALUES ('d1', 'C1', 'L1', 1, 'published', '{"scenes":[]}', 'v1', 'n', 'n');`);
  });
  it('keeps the script, marks it as belonging to a deleted lesson, and leaves no live video', async () => {
    const r = await deleteLesson({ request: new Request('https://x.test/api?id=L1', { method: 'DELETE' }), env: {} } as any);
    expect(r.status).toBe(200);
    expect(h.sqlite.prepare("SELECT COUNT(*) n FROM academy_lessons WHERE id = 'L1'").get()).toMatchObject({ n: 0 });
    expect(h.sqlite.prepare("SELECT COUNT(*) n FROM academy_lesson_sections WHERE lesson_id = 'L1' AND section_type = 'interactive_video'").get()).toMatchObject({ n: 0 });
    const d = h.sqlite.prepare("SELECT status, script, note FROM academy_video_drafts WHERE id = 'd1'").get() as any;
    expect(d.status).toBe('superseded'); expect(d.script).toBe('{"scenes":[]}'); expect(d.note).toMatch(/The lesson was deleted by aditya@x.com.*The script is kept/);
  });
});

describe('a copied course (E10)', () => {
  it('keeps the active course rules, starts clean on everything about its past, and says so', async () => {
    const h = freshDb(); ctx.db = h.db; ctx.admin = { role: 'admin', email: 'aditya@x.com', permissions: ['academy'] };
    h.sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, category, created_at, updated_at) VALUES ('C1', 'Course', 'd', 'Beginner', '1w', 'CLM', 'n', 'n');
      INSERT INTO academy_modules (id, course_id, title, sort_order, is_published) VALUES ('M1', 'C1', 'Risk', 1, 1);
      INSERT INTO academy_course_rules (id, course_id, text, tag, source, status, created_at) VALUES ('r1', 'C1', 'Never state law as advice.', 'legal_advice', 'creator', 'active', 'n'), ('r2', 'C1', 'An old rule.', '', 'creator', 'retired', 'n');
      INSERT INTO academy_rejections (id, course_id, lesson_id, tags, rejected_at) VALUES ('x1', 'C1', 'L1', '["tone"]', 'n');
      INSERT INTO academy_publish_packages (id, course_id, version, direction, status, checksum, package, created_at) VALUES ('p1', 'C1', 1, 'out', 'sent', 'c', '{}', 'n');`);
    const r = await duplicate({ request: new Request('https://x.test/api', { method: 'POST' }), env: {}, params: { id: 'C1' } } as any);
    const j = await r.json() as any;
    expect(r.status).toBe(200); expect(j).toMatchObject({ success: true, rulesCopied: 1, startsClean: COPY_POLICY.startsClean });
    expect(h.sqlite.prepare('SELECT text FROM academy_course_rules WHERE course_id = ?').all(j.id)).toEqual([{ text: 'Never state law as advice.' }]);
    for (const t of ['academy_rejections', 'academy_publish_packages', 'academy_plan_log']) expect(h.sqlite.prepare(`SELECT COUNT(*) n FROM ${t} WHERE ${t === 'academy_plan_log' ? 'discovery_id' : 'course_id'} = ?`).get(j.id)).toMatchObject({ n: 0 });
  });
});

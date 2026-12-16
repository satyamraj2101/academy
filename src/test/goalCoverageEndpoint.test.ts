// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshDb } from './helpers/sqliteDb';
import { emptyDoc, newModule, newLesson } from '../../functions/api/admin/academy/_discovery';

const ctx = vi.hoisted(() => ({ admin: null as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { onRequestGet, onRequestPost } from '../../functions/api/admin/academy/goal-coverage';

let h: ReturnType<typeof freshDb>;
beforeEach(() => {
  h = freshDb(); ctx.db = h.db; ctx.admin = { role: 'admin', email: 'aditya@x.com', permissions: ['academy'] };
  h.sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, category, has_certification, created_at, updated_at) VALUES ('C1', 'Risk', 'd', 'Beginner', '1w', 'CLM', 1, 'n', 'n'), ('P1', 'Contract basics', 'd', 'Beginner', '1w', 'CLM', 0, 'n', 'n');
    INSERT INTO academy_modules (id, course_id, title, sort_order) VALUES ('M1', 'C1', 'Risk', 1), ('M2', 'C1', 'Other', 2);
    INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order) VALUES ('L1', 'M1', 'Indemnity', 'blocks', 1), ('L2', 'M2', 'Caps', 'blocks', 1);
    INSERT INTO academy_quizzes (id, course_id, module_id, title) VALUES ('Q1', 'C1', 'M1', 'Risk quiz');
    INSERT INTO academy_quizzes (id, course_id, module_id, title, is_certification_exam) VALUES ('F1', 'C1', NULL, 'Final', 1);
    INSERT INTO academy_quiz_questions (id, quiz_id, question_text, options, correct_answer, sort_order) VALUES ('a', 'Q1', 'Who pays?', '["x","y"]', 'x', 1), ('f', 'F1', 'Caps?', '["x","y"]', 'x', 1);
    INSERT INTO academy_course_prerequisites (id, course_id, prerequisite_course_id, enforcement) VALUES ('pr', 'C1', 'P1', 'hard');`);
  const doc = emptyDoc();
  doc.modules = [{ ...newModule('Risk'), moduleId: 'M1', lessons: [{ ...newLesson('Indemnity'), lessonId: 'L1', objectives: ['Explain who pays', 'Spot an uncapped indemnity'] }] }, { ...newModule('Other'), moduleId: 'M2', lessons: [{ ...newLesson('Caps'), lessonId: 'L2', objectives: ['Read a liability cap', 'Name what a cap leaves out'] }] }];
  const pdoc = emptyDoc(); pdoc.modules = [{ ...newModule('Basics'), moduleId: 'X', lessons: [{ ...newLesson('Caps intro'), lessonId: 'PL', objectives: ['Read a liability cap'] }] }];
  const ins = h.sqlite.prepare("INSERT INTO academy_discovery (id, title, status, doc, version, course_id, created_at, updated_at) VALUES (?, 'C', 'converted', ?, 1, ?, 'now', 'now')");
  ins.run('D1', JSON.stringify(doc), 'C1'); ins.run('D2', JSON.stringify(pdoc), 'P1');
});

const get = async (qs: string) => { const r = await onRequestGet({ request: new Request(`https://x.test/api?${qs}`), env: {}, params: {}, waitUntil: () => {} } as any); return { status: r.status, body: await r.json() as any }; };
const post = async (body: any) => { const r = await onRequestPost({ request: new Request('https://x.test/api', { method: 'POST', body: JSON.stringify(body) }), env: {}, params: {}, waitUntil: () => {} } as any); return { status: r.status, body: await r.json() as any }; };

describe('goal coverage endpoint (Q13, X5)', () => {
  it('offers a module quiz only its own lessons, and the final assessment every lesson', async () => {
    expect((await get('courseId=C1&quizId=Q1')).body.lessons.map((l: any) => l.lessonId)).toEqual(['L1']);
    const f = (await get('courseId=C1&quizId=F1')).body;
    expect(f.final).toBe(true);
    expect(f.lessons.map((l: any) => l.lessonId)).toEqual(['L1', 'L2']);
  });
  it('saves a question\'s goals, drops goals outside its quiz, and reports coverage', async () => {
    const r = await post({ courseId: 'C1', questionId: 'a', links: [{ lessonId: 'L1', goal: 'explain who pays.' }, { lessonId: 'L2', goal: 'Read a liability cap' }] });
    expect(r.body.links).toEqual([{ lessonId: 'L1', goal: 'Explain who pays' }]);
    await post({ courseId: 'C1', questionId: 'f', links: [{ lessonId: 'L1', goal: 'Explain who pays' }] });
    expect((await get('courseId=C1&quizId=Q1')).body.links).toEqual({ a: [{ lessonId: 'L1', goal: 'Explain who pays' }] });
    const c = (await get('courseId=C1')).body;
    expect(c.lessons[0].goals[0]).toMatchObject({ tested: 1, inFinal: true });
    expect(c.findings.map((x: any) => x.id)).toEqual(['goals-untested', 'goals-final', 'prereq-not-live', 'prereq-repeat']);
    await post({ courseId: 'C1', questionId: 'a', links: [] });
    expect((await get('courseId=C1&quizId=Q1')).body.links).toEqual({});
  });
  it('refuses a question from another course', async () => {
    h.sqlite.exec("INSERT INTO academy_quizzes (id, course_id, title) VALUES ('QX', 'P1', 'x'); INSERT INTO academy_quiz_questions (id, quiz_id, question_text, options, correct_answer, sort_order) VALUES ('z', 'QX', 'q', '[]', 'x', 1);");
    expect((await post({ courseId: 'C1', questionId: 'z', links: [] })).status).toBe(404);
  });
});

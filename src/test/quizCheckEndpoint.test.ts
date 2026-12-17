// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshDb } from './helpers/sqliteDb';
import { gradeQuestion, allowsInstantFeedback } from '../../functions/api/academy/_quizGrading';

const ctx = vi.hoisted(() => ({ db: null as any }));
vi.mock('../../functions/api/academy/auth/middleware', async (orig) => ({ ...(await orig<any>()), verifyAcademyUser: async () => ({ context: { user: { id: 'U1' }, db: ctx.db } }) }));
import { onRequestPost as check } from '../../functions/api/academy/quizzes/[id]/check';
import { onRequestGet as getQuiz } from '../../functions/api/academy/quizzes/[id]';

describe('quiz grading rules', () => {
  it('grades mcq, true/false and multi-select with one set of rules', () => {
    expect(gradeQuestion({ question_type: 'mcq', correct_answer: 'Six' }, 'Six').correct).toBe(true);
    expect(gradeQuestion({ question_type: 'mcq', correct_answer: 'Six' }, 'Four')).toEqual({ correct: false, correctAnswer: 'Six' });
    const multi = { question_type: 'multi_select', correct_answer: JSON.stringify(['b', 'a']) };
    expect(gradeQuestion(multi, ['a', 'b']).correct).toBe(true);
    expect(gradeQuestion(multi, ['a']).correct).toBe(false);
    expect(gradeQuestion(multi, ['a', 'b', 'c']).correct).toBe(false);
    expect(gradeQuestion(multi, undefined).correct).toBe(false);
  });
  it('allows instant feedback on everything except certification exams', () => {
    expect(allowsInstantFeedback({})).toBe(true);
    expect(allowsInstantFeedback({ is_certification_exam: 0 })).toBe(true);
    expect(allowsInstantFeedback({ is_certification_exam: 1 })).toBe(false);
  });
});

let h: ReturnType<typeof freshDb>;
beforeEach(() => {
  h = freshDb(); ctx.db = h.db;
  h.sqlite.exec(`INSERT INTO academy_users (id, email, password_hash, full_name, created_at, updated_at) VALUES ('U1', 'a@x.test', 'h', 'A', 'n', 'n');
    INSERT INTO academy_courses (id, title, description, level, duration, category, has_certification, created_at, updated_at) VALUES ('C1', 'Risk', 'd', 'Beginner', '1w', 'CLM', 1, 'n', 'n');
    INSERT INTO academy_enrollments (id, user_id, course_id, enrolled_at, status) VALUES ('E1', 'U1', 'C1', 'n', 'active');
    INSERT INTO academy_quizzes (id, course_id, title) VALUES ('Q1', 'C1', 'Open'), ('Q2', 'C1', 'Limited'), ('Q3', 'C1', 'Exam');
    UPDATE academy_quizzes SET max_attempts = 2 WHERE id = 'Q2'; UPDATE academy_quizzes SET is_certification_exam = 1 WHERE id = 'Q3';
    INSERT INTO academy_quiz_questions (id, quiz_id, question_text, question_type, options, correct_answer, explanation, sort_order) VALUES
      ('a', 'Q1', 'Stages?', 'mcq', '["Four","Six"]', 'Six', 'There are six.', 1), ('s', 'Q1', 'Explain', 'short_answer', '[]', '', NULL, 2), ('b', 'Q2', 'x?', 'mcq', '["x","y"]', 'x', NULL, 1);
    INSERT INTO academy_quiz_sessions (id, user_id, quiz_id, started_at, status) VALUES ('S1', 'U1', 'Q1', 'n', 'in_progress'), ('S2', 'U1', 'Q2', 'n', 'in_progress'), ('SX', 'U1', 'Q1', 'n', 'completed');`);
});
const post = async (quizId: string, body: any) => { const r = await check({ request: new Request('https://x.test', { method: 'POST', body: JSON.stringify(body) }), env: {}, params: { id: quizId }, waitUntil: () => {} } as any); return { status: r.status, body: await r.json() as any }; };

describe('POST /quizzes/:id/check', () => {
  it('says right or wrong with the answer and the author explanation', async () => {
    expect((await post('Q1', { sessionId: 'S1', questionId: 'a', answer: 'Six' })).body).toMatchObject({ correct: true, explanation: 'There are six.' });
    expect((await post('Q1', { sessionId: 'S1', questionId: 'a', answer: 'Four' })).body).toMatchObject({ correct: false, correctAnswer: 'Six' });
  });
  it('leaves written answers to the instructor', async () => {
    expect((await post('Q1', { sessionId: 'S1', questionId: 's', answer: 'because' })).body).toEqual({ success: true, pendingGrading: true });
  });
  it('refuses exams, and sessions that are not live', async () => {
    expect((await post('Q3', { sessionId: 'S2', questionId: 'b', answer: 'x' })).status).toBe(403);
    expect((await post('Q1', { sessionId: 'SX', questionId: 'a', answer: 'Six' })).status).toBe(403);
    expect((await post('Q1', { sessionId: 'nope', questionId: 'a', answer: 'Six' })).status).toBe(403);
  });
  it('the quiz page tells the player whether instant feedback is on, and never sends the answers', async () => {
    const get = async (id: string) => (await (await getQuiz({ request: new Request('https://x.test'), env: {}, params: { id }, waitUntil: () => {} } as any)).json()) as any;
    const open = await get('Q1');
    expect(open.instantFeedback).toBe(true);
    expect(open.questions[0]).not.toHaveProperty('correct_answer');
    expect(open.questions[0]).not.toHaveProperty('explanation');
    expect((await get('Q3')).instantFeedback).toBe(false);
  });
});

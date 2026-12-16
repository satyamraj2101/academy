// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshDb } from './helpers/sqliteDb';
import { biggestDrop, isRight, questionStats, retention, videoStats } from '../../functions/api/admin/academy/_learnerStats';

const ctx = vi.hoisted(() => ({ admin: null as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { onRequestGet } from '../../functions/api/admin/academy/learner-stats';

const video = (over: any = {}) => ({ v: 1, videoId: 'V1', title: 'Indemnity in 5 minutes', src: 'v.mp4', duration: 200, stations: [], buttons: [],
  chapters: [{ index: 0, id: 'c1', title: 'Who pays', start: 0, end: 100 }, { index: 1, id: 'c2', title: 'Caps', start: 100, end: 200 }],
  checkpoints: [{ sceneId: 's1', question: 'Who pays?', options: ['A', 'B'], answer: 0, pauseAt: 50, revealAt: 55 }], ...over });

describe('learner stats (M9)', () => {
  it('counts a part as watched only when half of it was played', () => {
    expect(retention([[[0, 100]], [[0, 200]]], 200, 4)).toEqual([100, 100, 50, 50]);
    expect(retention([[[0, 20]]], 200, 4)).toEqual([0, 0, 0, 0]);
    expect(retention([], 200)).toEqual([]);
  });
  it('finds where most viewers stop, and the chapter it is in', () => {
    expect(biggestDrop([100, 100, 40, 35], 200, video().chapters)).toEqual({ at: 100, fall: 60, chapter: 'Caps' });
    expect(biggestDrop([100, 96, 92], 120)).toBeNull();
  });
  it('sums up one video from its progress rows', () => {
    const rows = [
      { watched: '[[0,200]]', answers: '{"s1":{"choice":0,"correct":true}}', completed: 1 },
      { watched: '[[0,100]]', answers: '{"s1":{"choice":1,"correct":false}}', completed: 0 },
      { watched: '[]', answers: '{}', completed: 0 },
    ];
    const v = videoStats(video() as any, rows);
    expect(v).toMatchObject({ viewers: 2, finished: 1, watchedShare: 75, few: true, drop: { at: 100, fall: 50, chapter: 'Caps' } });
    expect(v.checkpoints).toEqual([{ id: 's1', text: 'Who pays?', answered: 2, wrong: 1, wrongShare: 50 }]);
  });
  it('grades quiz answers as the quiz does, counts first tries only and puts the hardest first', () => {
    const qs = [
      { id: 'a', question_text: 'Easy', question_type: 'mcq', correct_answer: 'x' },
      { id: 'b', question_text: 'Hard', question_type: 'multi_select', correct_answer: '["p","q"]' },
      { id: 'c', question_text: 'Explain', question_type: 'short_answer', correct_answer: '' },
    ];
    expect(isRight(qs[1], ['q', 'p'])).toBe(true);
    expect(isRight(qs[2], 'anything')).toBeNull();
    const r = questionStats(qs, [
      { user_id: 'u1', attempted_at: '2026-12-01', answers: '{"a":"x","b":["p"],"c":"because"}' },
      { user_id: 'u1', attempted_at: '2026-12-02', answers: '{"a":"x","b":["p","q"]}' },
      { user_id: 'u2', attempted_at: '2026-12-01', answers: '{"a":"y","b":["q"]}' },
    ]);
    expect(r.takers).toBe(2);
    expect(r.questions.map(q => [q.id, q.answered, q.wrong])).toEqual([['b', 2, 2], ['a', 2, 1], ['c', 0, 0]]);
  });
});

describe('learner stats endpoint', () => {
  let h: ReturnType<typeof freshDb>;
  beforeEach(() => {
    h = freshDb(); ctx.db = h.db; ctx.admin = { role: 'admin', email: 'aditya@x.com', permissions: ['academy'] };
    h.sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, category, created_at, updated_at) VALUES ('C1', 'Risk', 'd', 'Beginner', '1w', 'CLM', 'n', 'n');
      INSERT INTO academy_modules (id, course_id, title, sort_order) VALUES ('M1', 'C1', 'Risk', 1);
      INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order) VALUES ('L1', 'M1', 'Indemnity', 'blocks', 1);
      INSERT INTO academy_users (id, email, password_hash, full_name, created_at, updated_at) VALUES ('u1', 'a@x', 'h', 'Ana', 'n', 'n'), ('u2', 'b@x', 'h', 'Bo', 'n', 'n');
      INSERT INTO academy_enrollments (id, user_id, course_id, enrolled_at) VALUES ('e1', 'u1', 'C1', 'n'), ('e2', 'u2', 'C1', 'n');
      INSERT INTO academy_lesson_progress (id, user_id, lesson_id, completed) VALUES ('p1', 'u1', 'L1', 1);
      INSERT INTO academy_quizzes (id, course_id, module_id, title) VALUES ('Q1', 'C1', 'M1', 'Risk quiz');
      INSERT INTO academy_quiz_questions (id, quiz_id, question_text, options, correct_answer, sort_order) VALUES ('a', 'Q1', 'Who pays?', '["x","y"]', 'x', 1);
      INSERT INTO academy_quiz_attempts (id, user_id, quiz_id, score, answers, attempted_at) VALUES ('t1', 'u1', 'Q1', 0, '{"a":"y"}', '2026-12-01');`);
    h.sqlite.prepare("INSERT INTO academy_lesson_sections (id, lesson_id, section_type, sort_order, content) VALUES ('s', 'L1', 'interactive_video', 1, ?)").run(JSON.stringify(video()));
    h.sqlite.prepare("INSERT INTO academy_video_progress (id, user_id, lesson_id, video_id, watched, answers, completed, created_at, updated_at) VALUES ('vp1', 'u1', 'L1', 'V1', '[[0,200]]', '{}', 1, 'n', 'n')").run();
  });
  const get = async (qs = '') => { const r = await onRequestGet({ request: new Request(`https://x.test/api${qs}`), env: {}, params: {}, waitUntil: () => {} } as any); return { status: r.status, body: await r.json() as any }; };

  it('lists courses with their learner counts, then gives one course\'s stats with no learner named', async () => {
    expect((await get()).body.courses).toEqual([{ id: 'C1', title: 'Risk', learners: 2 }]);
    const r = await get('?courseId=C1');
    expect(r.body.learners).toBe(2);
    const lesson = r.body.modules[0].lessons[0];
    expect(lesson).toMatchObject({ title: 'Indemnity', completed: 1 });
    expect(lesson.videos[0]).toMatchObject({ viewers: 1, finished: 1, watchedShare: 100 });
    expect(r.body.modules[0].quizzes[0]).toMatchObject({ title: 'Risk quiz', takers: 1, questions: [{ id: 'a', answered: 1, wrong: 1 }] });
    expect(JSON.stringify(r.body)).not.toMatch(/Ana|Bo"|u1|a@x/);
    expect((await get('?courseId=nope')).status).toBe(404);
  });
});

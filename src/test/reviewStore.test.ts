// The review queue against a real database built from every migration (needs node:sqlite, Node 22+).
import { describe, it, expect } from 'vitest';
import { freshDb } from './helpers/sqliteDb';
import { seedFromAttempt, reviewOverview, answerReview, backfillIfEmpty } from '../../functions/api/academy/_reviewStore';
import { loadPrefs, mergePrefs, savePrefs, parseEmailPrefs, DEFAULT_PREFS } from '../../functions/api/academy/_prefs';
import { touchStreak } from '../../functions/api/academy/_gamification';

const TODAY = '2026-12-17';

function world() {
  const { sqlite, db } = freshDb();
  sqlite.exec(`INSERT INTO academy_users (id, email, password_hash, full_name, referral_code, created_at, updated_at) VALUES ('u1','a@b.c','x','Asha Kumar','R1','n','n'), ('u2','b@b.c','x','Ben Lee','R2','n','n')`);
  sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, category, created_at, updated_at) VALUES ('c1','Course One','d','Beginner','1h','CLM','n','n')`);
  sqlite.exec(`INSERT INTO academy_enrollments (id, user_id, course_id, enrolled_at, status) VALUES ('e1','u1','c1','n','active')`);
  sqlite.exec(`INSERT INTO academy_quizzes (id, course_id, title, passing_score, is_certification_exam) VALUES ('z1','c1','Quiz',70,0), ('exam','c1','Final',70,1)`);
  const q = (id: string, quiz: string, type: string, options: string, answer: string) =>
    sqlite.exec(`INSERT INTO academy_quiz_questions (id, quiz_id, question_text, question_type, options, correct_answer, sort_order) VALUES ('${id}','${quiz}','Question ${id}','${type}','${options}','${answer}',1)`);
  q('q1', 'z1', 'mcq', '["A","B","C"]', 'B');
  q('q2', 'z1', 'true_false', '["True","False"]', 'True');
  q('q3', 'z1', 'short_answer', '[]', '');
  q('q4', 'z1', 'multi_select', '["A","B","C"]', '["A","C"]');
  q('qx', 'exam', 'mcq', '["A","B"]', 'A');
  return { sqlite, db };
}

describe('seeding from a quiz attempt', () => {
  it('seeds wrong answers as due now and right ones for later, skipping written answers and certification exams', async () => {
    const { sqlite, db } = world();
    await seedFromAttempt(db, 'u1', 'z1', { q1: 'A', q2: 'True', q3: 'words', q4: '["A","C"]' }, TODAY);
    await seedFromAttempt(db, 'u1', 'exam', { qx: 'B' }, TODAY);
    const rows = sqlite.prepare('SELECT question_id, due_on, reps, lapses FROM academy_review_items WHERE user_id = ? ORDER BY question_id').all('u1') as any[];
    expect(rows.map(r => r.question_id)).toEqual(['q1', 'q2', 'q4']);
    expect(rows[0]).toMatchObject({ due_on: TODAY, reps: 0, lapses: 1 });
    expect(rows[1]).toMatchObject({ due_on: '2026-12-20', reps: 1, lapses: 0 });
  });
  it('does not add a question the learner did not answer', async () => {
    const { sqlite, db } = world();
    await seedFromAttempt(db, 'u1', 'z1', { q1: 'B' }, TODAY);
    expect((sqlite.prepare('SELECT COUNT(*) AS n FROM academy_review_items').get() as any).n).toBe(1);
  });
  it('a miss on a retake makes the known item due again, a right answer leaves it alone', async () => {
    const { sqlite, db } = world();
    await seedFromAttempt(db, 'u1', 'z1', { q1: 'B', q2: 'True' }, '2026-12-10');
    await seedFromAttempt(db, 'u1', 'z1', { q1: 'A', q2: 'True' }, TODAY);
    const get = (id: string) => sqlite.prepare('SELECT due_on, lapses FROM academy_review_items WHERE question_id = ?').get(id) as any;
    expect(get('q1')).toMatchObject({ lapses: 1, due_on: '2026-12-13' }); // already due earlier: stays at its earlier date
    expect(get('q2')).toMatchObject({ lapses: 0, due_on: '2026-12-13' });
  });
  it('builds the queue from past attempts when the learner has no items yet', async () => {
    const { sqlite, db } = world();
    sqlite.exec(`INSERT INTO academy_quiz_attempts (id, user_id, quiz_id, score, answers, passed, attempted_at) VALUES ('a1','u1','z1',50,'{"q1":"A","q2":"True"}',0,'2026-12-16T10:00:00.000Z')`);
    await backfillIfEmpty(db, 'u1');
    expect((sqlite.prepare('SELECT COUNT(*) AS n FROM academy_review_items WHERE user_id = ?').get('u1') as any).n).toBe(2);
    await backfillIfEmpty(db, 'u1'); // idempotent
    expect((sqlite.prepare('SELECT COUNT(*) AS n FROM academy_review_items WHERE user_id = ?').get('u1') as any).n).toBe(2);
  });
});

describe('the session and answering', () => {
  it('lists due questions without their right answers, and says how long it will take', async () => {
    const { db } = world();
    await seedFromAttempt(db, 'u1', 'z1', { q1: 'A', q2: 'False', q4: '["A"]' }, TODAY);
    const o = await reviewOverview(db, 'u1', TODAY);
    expect(o).toMatchObject({ dueTotal: 3, shown: 3, minutes: 2, label: '3 questions, about 2 minutes' });
    expect(o.questions).toHaveLength(3);
    expect(JSON.stringify(o)).not.toMatch(/correct/i);
    expect(o.questions[0]).toMatchObject({ courseTitle: 'Course One' });
  });
  it('skips courses the learner is no longer in, and another learner has nothing', async () => {
    const { sqlite, db } = world();
    await seedFromAttempt(db, 'u1', 'z1', { q1: 'A' }, TODAY);
    expect((await reviewOverview(db, 'u2', TODAY)).dueTotal).toBe(0);
    sqlite.exec("UPDATE academy_enrollments SET status = 'cancelled'");
    expect((await reviewOverview(db, 'u1', TODAY)).dueTotal).toBe(0);
  });
  it('grades on the server, moves the date, logs the answer, and refuses a question that is not due', async () => {
    const { sqlite, db } = world();
    await seedFromAttempt(db, 'u1', 'z1', { q1: 'A' }, TODAY);
    const id = (sqlite.prepare('SELECT id FROM academy_review_items').get() as any).id;
    expect(await answerReview(db, 'u2', id, 'B', TODAY)).toMatchObject({ ok: false, status: 404 }); // someone else's item
    const right = await answerReview(db, 'u1', id, 'B', TODAY);
    expect(right).toMatchObject({ ok: true, correct: true, correctAnswer: 'B', nextInDays: 1, nextDueOn: '2026-12-18' });
    expect(await answerReview(db, 'u1', id, 'B', TODAY)).toMatchObject({ ok: false, status: 409 });
    expect(sqlite.prepare('SELECT answered, correct FROM academy_review_log WHERE user_id = ?').get('u1')).toMatchObject({ answered: 1, correct: 1 });
    const wrong = await answerReview(db, 'u1', id, 'C', '2026-12-18');
    expect(wrong).toMatchObject({ ok: true, correct: false, nextInDays: 1 });
    expect(sqlite.prepare('SELECT lapses, reps FROM academy_review_items').get()).toMatchObject({ lapses: 2, reps: 0 });
  });
  it('grades a multi-select answer as a set', async () => {
    const { sqlite, db } = world();
    await seedFromAttempt(db, 'u1', 'z1', { q4: '["B"]' }, TODAY);
    const id = (sqlite.prepare('SELECT id FROM academy_review_items').get() as any).id;
    expect(await answerReview(db, 'u1', id, ['C', 'A'], TODAY)).toMatchObject({ ok: true, correct: true });
  });
  it('shows when the next review is once nothing is due', async () => {
    const { db } = world();
    await seedFromAttempt(db, 'u1', 'z1', { q1: 'B' }, TODAY);
    expect((await reviewOverview(db, 'u1', TODAY)).label).toBe('Nothing due. Next review in 3 days');
  });
  it('works with no Phase 3 recap table: the adapter returns nothing instead of failing', async () => {
    const { db } = world();
    await expect(reviewOverview(db, 'u1', TODAY)).resolves.toMatchObject({ dueTotal: 0 });
  });
  it('picks up recap questions once their table exists and they are approved', async () => {
    const { sqlite, db } = world();
    sqlite.exec(`CREATE TABLE academy_recap_questions (id TEXT PRIMARY KEY, lesson_id TEXT, question_text TEXT, options TEXT, correct_answer TEXT, explanation TEXT, status TEXT);
      INSERT INTO academy_modules (id, course_id, title, sort_order, is_published) VALUES ('m1','c1','M',1,1);
      INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_published) VALUES ('l1','m1','L','text',1,1);
      INSERT INTO academy_recap_questions VALUES ('r1','l1','Recall one','["X","Y"]','Y','Because','approved'), ('r2','l1','Draft','["X","Y"]','Y',NULL,'draft')`);
    const o = await reviewOverview(db, 'u1', TODAY);
    expect(o.questions.map((q: any) => [q.source, q.text])).toEqual([['recap', 'Recall one']]);
    const id = o.questions[0].itemId;
    expect(await answerReview(db, 'u1', id, 'Y', TODAY)).toMatchObject({ ok: true, correct: true, explanation: 'Because' });
  });
});

describe('preferences', () => {
  it('start private and small, and merge only known fields', () => {
    expect(DEFAULT_PREFS).toMatchObject({ dailyGoal: 1, leaderboardOptIn: false });
    expect(DEFAULT_PREFS.email.reminders).toBe(false);
    const m = mergePrefs(DEFAULT_PREFS, { dailyGoal: 99, leaderboardOptIn: 'yes', email: { reminders: true, bogus: true, courses: 'no' }, role: 'admin' });
    expect(m).toEqual({ dailyGoal: 5, leaderboardOptIn: false, email: { courses: true, certificates: true, reminders: true, announcements: true } });
    expect(parseEmailPrefs('not json')).toEqual(DEFAULT_PREFS.email);
  });
  it('are saved and read back per learner', async () => {
    const { db } = world();
    await savePrefs(db, 'u1', mergePrefs(DEFAULT_PREFS, { dailyGoal: 3, leaderboardOptIn: true }));
    expect(await loadPrefs(db, 'u1')).toMatchObject({ dailyGoal: 3, leaderboardOptIn: true });
    expect(await loadPrefs(db, 'u2')).toEqual(DEFAULT_PREFS);
    await savePrefs(db, 'u1', mergePrefs(await loadPrefs(db, 'u1'), { leaderboardOptIn: false }));
    expect((await loadPrefs(db, 'u1')).leaderboardOptIn).toBe(false);
  });
});

describe('the stored streak uses the forgiving rules', () => {
  it('starts, keeps a one-day gap and restarts after more', async () => {
    const { sqlite, db } = world();
    const day = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
    sqlite.exec(`INSERT INTO academy_streaks (user_id, current_streak, longest_streak, last_active_date) VALUES ('u1', 4, 4, '${day(2)}'), ('u2', 6, 6, '${day(5)}')`);
    await touchStreak(db, 'u1'); await touchStreak(db, 'u2');
    expect(sqlite.prepare('SELECT current_streak AS c FROM academy_streaks WHERE user_id = ?').get('u1')).toEqual({ c: 5 });
    expect(sqlite.prepare('SELECT current_streak AS c, longest_streak AS l FROM academy_streaks WHERE user_id = ?').get('u2')).toEqual({ c: 1, l: 6 });
  });
});

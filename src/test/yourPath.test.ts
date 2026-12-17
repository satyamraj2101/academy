// @vitest-environment node
// "Your path" end to end on a real schema: the onboarding endpoint saves and resumes, the path is built from the live catalogue and the
// student's progress, the one-line reasons are written once per set of answers (and never past the daily cap), and changing the answers
// in settings changes the path.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SignJWT } from 'jose';
import { freshDb } from './helpers/sqliteDb';
import { onRequestGet as onboardingGet, onRequestPost as onboardingPost } from '../../functions/api/academy/onboarding';
import { onRequestGet as pathGet } from '../../functions/api/academy/my-path';
import { onRequestGet as notifyGet, onRequestPost as notifyPost } from '../../functions/api/academy/certifications/notify';
import { getYourPath, REASON_DAILY_CAP } from '../../functions/api/academy/_pathService';

const SECRET = 'a-long-test-secret-for-the-academy-login';
let h: ReturnType<typeof freshDb>;
const token = (sub: string, role = 'student') => new SignJWT({ email: `${sub}@x.com`, role }).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).setExpirationTime('2h').sign(new TextEncoder().encode(SECRET));
const call = async (fn: any, url: string, o: { user?: string; role?: string; body?: unknown; method?: string } = {}) => {
  const headers: Record<string, string> = o.user ? { Authorization: `Bearer ${await token(o.user, o.role)}` } : {};
  const r = await fn({ request: new Request(`https://x.test${url}`, { method: o.method || (o.body ? 'POST' : 'GET'), headers, body: o.body ? JSON.stringify(o.body) : undefined }), env: { DB: h.db, ACADEMY_JWT_SECRET: SECRET }, params: {}, waitUntil: () => {} });
  return { status: r.status, body: JSON.parse(await r.text()) };
};

const course = (id: string, title: string, level: string, price: number) => {
  h.sqlite.prepare("INSERT INTO academy_courses (id, title, description, level, duration, price_usd, price_inr, category, status, is_published, created_at, updated_at) VALUES (?, ?, 'A real description of the course.', ?, '2 hours', ?, ?, 'CLM', 'published', 1, 'now', 'now')").run(id, title, level, price, price);
  h.sqlite.prepare("INSERT INTO academy_modules (id, course_id, title, sort_order, is_published) VALUES (?, ?, 'M', 1, 1)").run(`m-${id}`, id);
  for (const n of [1, 2]) h.sqlite.prepare("INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_published) VALUES (?, ?, 'L', 'blocks', ?, 1)").run(`l-${id}-${n}`, `m-${id}`, n);
};
const finish = (user: string, id: string) => {
  h.sqlite.prepare("INSERT OR IGNORE INTO academy_enrollments (id, user_id, course_id, status, progress_percent, enrolled_at) VALUES (?, ?, ?, 'active', 0, 'now')").run(`e-${user}-${id}`, user, id);
  for (const n of [1, 2]) h.sqlite.prepare("INSERT INTO academy_lesson_progress (id, user_id, lesson_id, completed, completed_at) VALUES (?, ?, ?, 1, 'now')").run(`p-${user}-${id}-${n}`, user, `l-${id}-${n}`);
};
const answers = { role: 'newcomer', goal: 'basics', experience: 'new' };
const setAnswers = async (user: string, a: any = answers) => call(onboardingPost, '/x', { user, body: { action: 'update', ...a } });

beforeEach(() => {
  h = freshDb();
  for (const u of ['u1', 'u2']) h.sqlite.exec(`INSERT OR IGNORE INTO academy_users (id, email, password_hash, full_name, is_active, created_at, updated_at) VALUES ('${u}', '${u}@x.com', 'x', 'Student ${u}', 1, 'now', 'now')`);
  course('intro', 'CLM Platform Fundamentals', 'Beginner', 0);
  course('admin', 'Platform Master Administration', 'Intermediate', 1500);
  course('flow', 'Advanced Workflow & Automation', 'Advanced', 3000);
  h.sqlite.prepare("INSERT INTO academy_courses (id, title, description, level, duration, price_usd, price_inr, category, status, created_at, updated_at) VALUES ('draft', 'Draft Fundamentals', 'd', 'Beginner', '1h', 0, 0, 'CLM', 'draft', 'now', 'now')").run();
});

describe('onboarding endpoint', () => {
  it('needs a signed-in student', async () => { expect((await call(onboardingGet, '/x')).status).toBe(401); });

  it('shows itself to a student with no record and no courses, and not to staff', async () => {
    expect((await call(onboardingGet, '/x', { user: 'u1' })).body).toMatchObject({ show: true, saved: false, state: { step: 'role' } });
    expect((await call(onboardingGet, '/x', { user: 'u1', role: 'admin' })).body.show).toBe(false);
  });

  it('does not interrupt a student who already has a course', async () => {
    finish('u1', 'intro');
    expect((await call(onboardingGet, '/x', { user: 'u1' })).body.show).toBe(false);
  });

  it('saves each answer and resumes at the next question after a reload', async () => {
    await call(onboardingPost, '/x', { user: 'u1', body: { action: 'answer', role: 'admin' } });
    await call(onboardingPost, '/x', { user: 'u1', body: { action: 'answer', goal: 'run' } });
    const again = await call(onboardingGet, '/x', { user: 'u1' });
    expect(again.body).toMatchObject({ show: true, saved: true, state: { status: 'in_progress', step: 'experience', role: 'admin', goal: 'run' } });
  });

  it('skip is remembered: it does not open again by itself', async () => {
    await call(onboardingPost, '/x', { user: 'u1', body: { action: 'skip' } });
    const r = await call(onboardingGet, '/x', { user: 'u1' });
    expect(r.body).toMatchObject({ show: false, state: { status: 'skipped' } });
  });

  it('finishing is remembered and is never shown again', async () => {
    await setAnswers('u1');
    expect((await call(onboardingGet, '/x', { user: 'u1' })).body).toMatchObject({ show: false, state: { status: 'done', step: 'done' } });
  });

  it('rejects a wrong answer and an unknown action, in words', async () => {
    expect((await call(onboardingPost, '/x', { user: 'u1', body: { action: 'answer', role: 'wizard' } })).body.error).toMatch(/role/);
    expect((await call(onboardingPost, '/x', { user: 'u1', body: { action: 'nope' } })).status).toBe(400);
    expect((await call(onboardingPost, '/x', { user: 'u1', body: { action: 'finish' } })).body.error).toMatch(/first three/);
  });

  it("one student's answers are not another's", async () => {
    await setAnswers('u1');
    expect((await call(onboardingGet, '/x', { user: 'u2' })).body.saved).toBe(false);
  });
});

describe('the path', () => {
  it('is empty until the questions are answered', async () => {
    expect((await call(pathGet, '/x', { user: 'u1' })).body).toMatchObject({ hasPath: false, onboarding: 'none', items: [] });
  });

  it('lists only live courses, starts with the free beginner course and marks it the next step', async () => {
    await setAnswers('u1');
    const { body } = await call(pathGet, '/x', { user: 'u1' });
    expect(body.hasPath).toBe(true);
    expect(body.items.map((i: any) => i.courseId)).not.toContain('draft');
    expect(body.items[0]).toMatchObject({ courseId: 'intro', state: 'current', free: true, position: 1 });
    expect(body.next.courseId).toBe('intro');
    expect(body.items[0].reason).toMatch(/^Start here because/);
  });

  it('moves a finished course to done and the next course becomes the step', async () => {
    await setAnswers('u1');
    finish('u1', 'intro');
    const { body } = await call(pathGet, '/x', { user: 'u1' });
    expect(body.items[0]).toMatchObject({ courseId: 'intro', state: 'done', percent: 100 });
    expect(body.doneCount).toBe(1);
    expect(body.next.courseId).not.toBe('intro');
  });

  it('recomputes when the student changes their answers in settings', async () => {
    await setAnswers('u1');
    const before = (await call(pathGet, '/x', { user: 'u1' })).body.items.map((i: any) => i.courseId);
    await setAnswers('u1', { role: 'admin', goal: 'workflows', experience: 'experienced' });
    const after = (await call(pathGet, '/x', { user: 'u1' })).body;
    expect(after.items[0].courseId).toBe('flow');
    expect(after.items.map((i: any) => i.courseId)).not.toEqual(before);
    expect(after.answers).toMatchObject({ role: 'admin', experience: 'experienced' });
  });

  it('keeps the check answers when the settings page saves without retaking it', async () => {
    const all = { d1: 0, d2: 0, d3: 0, d4: 0, d5: 0 };
    await call(onboardingPost, '/x', { user: 'u1', body: { action: 'update', ...answers, diagnostic: all } });
    await call(onboardingPost, '/x', { user: 'u1', body: { action: 'update', role: 'legal', goal: 'basics', experience: 'new' } });
    expect((await call(pathGet, '/x', { user: 'u1' })).body.answers.diagnostic).toEqual(all);
  });

  it('never touches the lessons: the endpoint returns courses only', async () => {
    await setAnswers('u1');
    const { body } = await call(pathGet, '/x', { user: 'u1' });
    expect(JSON.stringify(body)).not.toMatch(/lessonId|"lessons"\s*:\s*\[/);
  });
});

describe('the one-line reason', () => {
  const good = ['Start here because you are new and want the basics.', 'Then the platform it all runs on.', 'Finally design workflows once the basics are solid.'];
  const writer = () => vi.fn(async () => JSON.stringify(good));
  const userDb = async () => { await setAnswers('u1'); return h.db; };

  it('is written once and then read from the database', async () => {
    const db = await userDb(); const write = writer();
    const first = await getYourPath(db, 'u1', { writeReasons: write });
    expect(first.items[0]).toMatchObject({ reason: good[0], reasonSource: 'model' });
    await getYourPath(db, 'u1', { writeReasons: write });
    await getYourPath(db, 'u1', { writeReasons: write });
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('sends the model only the answers and course titles, not the student', async () => {
    const db = await userDb(); const write = writer();
    await getYourPath(db, 'u1', { writeReasons: write });
    const prompt = (write.mock.calls[0] as any)[0] as string;
    expect(prompt).toContain('CLM Platform Fundamentals');
    expect(prompt).not.toMatch(/u1@x\.com|Student u1/);
  });

  it('is written again when the answers change, and not before', async () => {
    const db = await userDb(); const write = writer();
    await getYourPath(db, 'u1', { writeReasons: write });
    await setAnswers('u1', { role: 'admin', goal: 'run', experience: 'some' });
    await getYourPath(db, 'u1', { writeReasons: write });
    expect(write).toHaveBeenCalledTimes(2);
  });

  it('falls back to the rules sentence when the model fails or answers badly, and does not retry at once', async () => {
    const db = await userDb();
    const broken = vi.fn(async () => { throw new Error('quota'); });
    const r = await getYourPath(db, 'u1', { writeReasons: broken });
    expect(r.items[0]).toMatchObject({ reasonSource: 'rules' });
    expect(r.items[0].reason).toMatch(/^Start here because/);
    await getYourPath(db, 'u1', { writeReasons: broken });
    expect(broken).toHaveBeenCalledTimes(1);
    const junk = vi.fn(async () => 'sorry I cannot');
    await getYourPath(db, 'u1', { writeReasons: junk });
    expect(junk).not.toHaveBeenCalled();
  });

  it('tries a model again after a day for a sentence the rules wrote', async () => {
    const db = await userDb();
    await getYourPath(db, 'u1', { writeReasons: vi.fn(async () => 'junk') });
    const write = writer();
    const tomorrow = Date.now() + 25 * 3600 * 1000;
    const r = await getYourPath(db, 'u1', { writeReasons: write, now: () => tomorrow });
    expect(write).toHaveBeenCalledTimes(1);
    expect(r.items[0].reasonSource).toBe('model');
  });

  it('works with no model at all', async () => {
    const db = await userDb();
    const r = await getYourPath(db, 'u1', {});
    expect(r.items[0].reasonSource).toBe('rules');
  });

  it('stops asking the model once the daily cap is reached', async () => {
    const db = await userDb(); const write = vi.fn(async () => 'junk');
    let used = REASON_DAILY_CAP;
    const r = await getYourPath(db, 'u1', { writeReasons: write, quota: { used: async () => used, bump: async () => { used++; } } });
    expect(write).not.toHaveBeenCalled();
    expect(r.items[0].reason).toMatch(/^Start here because/);
  });

  it('counts a try against the cap', async () => {
    const db = await userDb(); let used = 0;
    await getYourPath(db, 'u1', { writeReasons: writer(), quota: { used: async () => used, bump: async () => { used++; } } });
    expect(used).toBe(1);
  });
});

describe('notify me when a certification opens', () => {
  it('saves and removes the request', async () => {
    expect((await call(notifyPost, '/x', { user: 'u1', body: { certificationId: 'cert-workflow-architect', on: true } })).body.on).toBe(true);
    expect((await call(notifyGet, '/x', { user: 'u1' })).body.ids).toEqual(['cert-workflow-architect']);
    await call(notifyPost, '/x', { user: 'u1', body: { certificationId: 'cert-workflow-architect', on: false } });
    expect((await call(notifyGet, '/x', { user: 'u1' })).body.ids).toEqual([]);
  });
  it('is saved once however many times it is pressed, and refuses odd ids', async () => {
    for (let i = 0; i < 3; i++) await call(notifyPost, '/x', { user: 'u1', body: { certificationId: 'cert-a' } });
    expect((await call(notifyGet, '/x', { user: 'u1' })).body.ids).toEqual(['cert-a']);
    expect((await call(notifyPost, '/x', { user: 'u1', body: { certificationId: "x'; drop" } })).status).toBe(400);
  });
});

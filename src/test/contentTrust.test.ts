// @vitest-environment node
// Content and trust: only published courses reach students (catalogue, course page, dashboard, notifications), a draft never announces itself,
// an announcement sent twice shows once, and a lesson with placeholder media cannot be published.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SignJWT } from 'jose';
import { readFileSync } from 'node:fs';
import { freshDb } from './helpers/sqliteDb';
import { liveCourseSql, visibleNotifications, courseIdOfActionUrl, slugify, resolveCourseKey } from '../../functions/api/academy/_courseVisibility';
import { placeholderReason, mediaProblems, youtubeId } from '../../functions/api/academy/_placeholderMedia';
import { checkPackage, blocking } from '../../functions/api/admin/academy/_publishCheck';
import { onRequestGet as catalogGet } from '../../functions/api/academy/courses/index';
import { onRequestGet as courseGet } from '../../functions/api/academy/courses/[id]';
import { onRequestGet as enrollmentsGet } from '../../functions/api/academy/enrollments/index';
import { onRequestGet as notificationsGet } from '../../functions/api/academy/notifications/index';

const ctx = vi.hoisted(() => ({ admin: { email: 'a@x.com' } as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { onRequestPut as adminLessonPut, onRequestPost as adminLessonPost } from '../../functions/api/admin/academy/lessons';
import { onRequestPut as adminCoursePut } from '../../functions/api/admin/academy/courses';

const SECRET = 'a-long-test-secret-for-the-academy-login';
let h: ReturnType<typeof freshDb>;
const token = (sub: string) => new SignJWT({ email: `${sub}@x.com`, role: 'student' }).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).setExpirationTime('2h').sign(new TextEncoder().encode(SECRET));
const call = async (fn: any, url: string, o: { params?: any; user?: string; method?: string; body?: unknown } = {}) => {
  const headers: Record<string, string> = o.user ? { Authorization: `Bearer ${await token(o.user)}` } : {};
  const r = await fn({ request: new Request(`https://x.test${url}`, { method: o.method || 'GET', headers, body: o.body ? JSON.stringify(o.body) : undefined }), env: { DB: h.db, ACADEMY_JWT_SECRET: SECRET }, params: o.params || {}, waitUntil: () => {} });
  return { status: r.status, body: JSON.parse(await r.text()) };
};
const course = (id: string, title: string, status: string, isPublished = 0) =>
  h.sqlite.prepare("INSERT INTO academy_courses (id, title, description, level, duration, price_usd, price_inr, category, status, is_published, created_at, updated_at) VALUES (?, ?, 'A real description of the course.', 'Beginner', '2 hours', 100, 100, 'CLM', ?, ?, 'now', 'now')").run(id, title, status, isPublished);

beforeEach(() => {
  h = freshDb(); ctx.db = h.db;
  course('live', 'Intro to CLM', 'published', 1);
  course('seed', 'Seeded published', 'published', 0);       // published by status only (older seed rows never set the flag)
  course('draft', 'Draft course', 'draft');
  course('stale', 'Moved back to draft', 'draft', 1);       // the flag was never cleared: it must still be hidden
  h.sqlite.exec("INSERT OR IGNORE INTO academy_users (id, email, password_hash, full_name, is_active, created_at, updated_at) VALUES ('u1', 'u1@x.com', 'x', 'Student One', 1, 'now', 'now')");
});

describe('one rule for what a student may see', () => {
  it('is the status alone', () => { expect(liveCourseSql('c')).toBe("c.status = 'published'"); });

  it('the catalogue lists published courses only, including one whose flag was never set, and not a draft whose flag was left on', async () => {
    const r = await call(catalogGet, '/api/academy/courses');
    expect(r.body.courses.map((c: any) => c.id).sort()).toEqual(['live', 'seed']);
  });

  it('the course page answers 404 for a draft and finds a live course by its id or by the slug of its title', async () => {
    expect((await call(courseGet, '/x', { params: { id: 'draft' } })).status).toBe(404);
    expect((await call(courseGet, '/x', { params: { id: 'stale' } })).status).toBe(404);
    expect((await call(courseGet, '/x', { params: { id: 'live' } })).body.course.id).toBe('live');
    expect((await call(courseGet, '/x', { params: { id: 'intro-to-clm' } })).body.course.id).toBe('live');
    expect((await call(courseGet, '/x', { params: { id: 'draft-course' } })).status).toBe(404);
  });

  it('the dashboard does not list a course that is not published, even for a student enrolled in it', async () => {
    h.sqlite.exec("INSERT INTO academy_enrollments (id, user_id, course_id, enrolled_at, progress_percent, status) VALUES ('e1', 'u1', 'live', 'now', 10, 'active'), ('e2', 'u1', 'draft', 'now', 0, 'active')");
    const r = await call(enrollmentsGet, '/api/academy/enrollments', { user: 'u1' });
    expect(r.body.enrollments.map((e: any) => e.course_id)).toEqual(['live']);
  });

  it('notifications about a draft course are hidden, and a repeated announcement shows once, with the unread count to match', async () => {
    const ins = h.sqlite.prepare("INSERT INTO academy_notifications (id, user_id, title, message, action_url, is_read, created_at) VALUES (?, 'u1', ?, ?, ?, 0, ?)");
    ins.run('n1', 'New course available', '"Intro to CLM" just went live', '/courses/live', '2026-01-03');
    ins.run('n2', 'New course available', '"Intro to CLM" just went live', '/courses/live', '2026-01-02');
    ins.run('n3', 'New course available', '"Draft course" just went live', '/courses/draft', '2026-01-04');
    ins.run('n4', 'Welcome', 'Hello there', null, '2026-01-01');
    const r = await call(notificationsGet, '/api/academy/notifications', { user: 'u1' });
    expect(r.body.notifications.map((n: any) => n.id)).toEqual(['n1', 'n4']);
    expect(r.body.unreadCount).toBe(2);
  });

  it('visibleNotifications and the address helpers behave on their own', () => {
    expect(courseIdOfActionUrl('/courses/abc?x=1')).toBe('abc');
    expect(courseIdOfActionUrl('/course-player/abc/lesson/l1')).toBe('abc');
    expect(courseIdOfActionUrl('/settings')).toBeNull();
    expect(visibleNotifications([{ title: 'A', message: 'm', action_url: '/courses/z' }], new Set())).toEqual([]);
    expect(slugify('Mastering Workflow Management & Templates')).toBe('mastering-workflow-management-and-templates');
    expect(resolveCourseKey('same', [{ id: '1', title: 'Same' }, { id: '2', title: 'Same' }])).toBeNull();
  });
});

describe('a draft never announces itself', () => {
  const put = (body: any) => adminCoursePut({ request: new Request('https://x.test/api/admin/academy/courses', { method: 'PUT', body: JSON.stringify(body) }), env: {} as any, params: {}, waitUntil: () => {} } as any);
  const countNotes = () => (h.sqlite.prepare("SELECT COUNT(*) AS n FROM academy_notifications WHERE title = 'New course available'").get() as any).n;

  it('saving a draft sends nothing; publishing sends once; saving the published course again, or publishing twice, adds nothing', async () => {
    const base = { id: 'draft', title: 'Draft course', description: 'x', level: 'Beginner', duration: '1h', price_usd: 1, price_inr: 1, category: 'CLM' };
    await put({ ...base, status: 'draft' });
    expect(countNotes()).toBe(0);
    await put({ ...base, status: 'published' });
    expect(countNotes()).toBe(1);
    await put({ ...base, status: 'published' });
    h.sqlite.exec("UPDATE academy_courses SET status = 'draft' WHERE id = 'draft'");
    await put({ ...base, status: 'published' });
    expect(countNotes()).toBe(1);
  });
});

describe('placeholder media', () => {
  it('knows the joke and sample videos, in every link shape', () => {
    expect(youtubeId('https://www.youtube.com/embed/dQw4w9WgXcQ?rel=0')).toBe('dQw4w9WgXcQ');
    expect(placeholderReason('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toMatch(/Never Gonna Give You Up/);
    expect(placeholderReason('https://youtu.be/jNQXAC9IVRw')).toMatch(/Me at the zoo/);
    expect(placeholderReason('https://example.com/video.mp4')).toMatch(/placeholder/);
    expect(placeholderReason('/api/assets/videos/v1/final.mp4')).toBeNull();
    expect(placeholderReason('')).toBeNull();
  });

  it('says in plain words what is wrong with a lesson, and accepts a real one', () => {
    expect(mediaProblems({ title: 'Welcome', content_type: 'video', video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' })[0]).toMatch(/"Welcome" has a placeholder video.*Replace it/);
    expect(mediaProblems({ title: 'Empty', content_type: 'video', video_url: '' })[0]).toMatch(/video lesson with no video/);
    expect(mediaProblems({ title: 'Block', content_type: 'blocks', blocks: [{ section_type: 'interactive_video', content: JSON.stringify({ src: '' }) }] })[0]).toMatch(/no video in it/);
    expect(mediaProblems({ title: 'Real', content_type: 'video', video_url: 'https://www.youtube.com/watch?v=abcdefghijk' })).toEqual([]);
    expect(mediaProblems({ title: 'Text', content_type: 'text', content_body: '<p>No video here</p>' })).toEqual([]);
  });

  it('the package checker blocks a course with a placeholder video', () => {
    const pkg: any = { course: { title: 'T', description: 'one two three four five six', level: 'Beginner', category: 'CLM', price_usd: 0 }, modules: [], lessons: [{ id: 'L1', title: 'Welcome', content_type: 'video', video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', content_body: 'x'.repeat(200) }], blocks: [], quizzes: [], media: [], assets: [] };
    expect(blocking(checkPackage(pkg)).map(f => f.id)).toContain('placeholder-media');
    pkg.lessons[0].video_url = 'https://www.youtube.com/watch?v=abcdefghijk';
    expect(blocking(checkPackage(pkg)).map(f => f.id)).not.toContain('placeholder-media');
  });

  describe('the lesson save', () => {
    const send = (fn: any, body: any, method: string) => fn({ request: new Request('https://x.test/api/admin/academy/lessons', { method, body: JSON.stringify(body) }), env: {} as any, params: {}, waitUntil: () => {} } as any).then(async (r: Response) => ({ status: r.status, body: JSON.parse(await r.text()) }));
    beforeEach(() => { h.sqlite.exec("INSERT INTO academy_modules (id, course_id, title, sort_order, is_published) VALUES ('m1', 'live', 'Module', 1, 1)"); });

    it('refuses to publish a lesson with a placeholder video and says why; the same lesson saved as unpublished is allowed', async () => {
      const lesson = { module_id: 'm1', title: 'Welcome', content_type: 'video', video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' };
      const refused = await send(adminLessonPost, lesson, 'POST');
      expect(refused.status).toBe(422);
      expect(refused.body.error).toMatch(/placeholder video/);
      expect((h.sqlite.prepare('SELECT COUNT(*) AS n FROM academy_lessons').get() as any).n).toBe(0);
      expect((await send(adminLessonPost, { ...lesson, is_published: 0 }, 'POST')).status).toBe(200);
    });

    it('refuses to publish an existing video lesson with no video, but lets a text lesson through', async () => {
      h.sqlite.exec("INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_published) VALUES ('l1', 'm1', 'Video', 'video', 1, 0), ('l2', 'm1', 'Text', 'text', 2, 0)");
      const bad = await send(adminLessonPut, { id: 'l1', title: 'Video', content_type: 'video', sort_order: 1, is_published: 1 }, 'PUT');
      expect(bad.status).toBe(422);
      expect(bad.body.error).toMatch(/video lesson with no video/);
      expect((await send(adminLessonPut, { id: 'l2', title: 'Text', content_type: 'text', content_body: 'Words', sort_order: 2, is_published: 1 }, 'PUT')).status).toBe(200);
    });
  });
});

describe('migration 0061', () => {
  it('gives a course with no preview its first lesson as a preview, and leaves every other course alone', () => {
    // freshDb has already run every migration on an empty database: run the 0061 statements on a populated one
    const sql = readFileSync('migrations/0061_content_trust.sql', 'utf8');
    h.sqlite.exec(`
      INSERT INTO academy_modules (id, course_id, title, sort_order, is_published) VALUES ('mA2', 'live', 'Second', 2, 1), ('mA1', 'live', 'First', 1, 1), ('mB', 'seed', 'Only', 1, 1);
      INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_published, is_preview) VALUES
        ('a-late', 'mA2', 'Later', 'text', 1, 1, 0), ('a2', 'mA1', 'Second lesson', 'text', 2, 1, 0), ('a1', 'mA1', 'First lesson', 'text', 1, 1, 0),
        ('b1', 'mB', 'Already a preview', 'text', 3, 1, 1), ('b0', 'mB', 'First but not preview', 'text', 1, 1, 0);
    `);
    h.sqlite.exec(sql);
    const previews = (h.sqlite.prepare('SELECT id FROM academy_lessons WHERE is_preview = 1 ORDER BY id').all() as any[]).map(r => r.id);
    expect(previews).toEqual(['a1', 'b1']);
    h.sqlite.exec(sql);       // running it twice changes nothing
    expect((h.sqlite.prepare('SELECT id FROM academy_lessons WHERE is_preview = 1 ORDER BY id').all() as any[]).map(r => r.id)).toEqual(['a1', 'b1']);
  });
});

describe('the preview check for lesson text', () => {
  it('names what would show as raw markup, and passes clean text', async () => {
    const { rawMarkupIssues } = await import('../../functions/api/academy/_lessonText');
    expect(rawMarkupIssues('Documentation\\n\\n> [!IMPORTANT]\\n> Name every file.')[0]).toMatch(/written out as/);
    expect(rawMarkupIssues('> [!BANANA]\n> x')[0]).toMatch(/not a callout type/);
    expect(rawMarkupIssues('<fancy-box>x</fancy-box>')[0]).toMatch(/fancy-box/);
    expect(rawMarkupIssues('Intro\n\ndid-you-know\n\nBody')[0]).toMatch(/placeholder/);
    expect(rawMarkupIssues('> [!NOTE]\n> fine\n\nand <did-you-know>fine</did-you-know>')).toEqual([]);
    expect(rawMarkupIssues('Plain text.')).toEqual([]);
  });
  it('the package checker raises it as an acknowledgeable warning', () => {
    const pkg: any = { course: { title: 'T', description: 'one two three four five six', level: 'Beginner', category: 'CLM', price_usd: 0 }, modules: [], lessons: [{ id: 'L1', title: 'Docs', content_type: 'text', content_body: 'Intro\\n\\n> [!IMPORTANT]\\n> Name every file.' + ' word'.repeat(80) }], blocks: [], quizzes: [], media: [], assets: [] };
    const f = checkPackage(pkg).find(x => x.id === 'raw-markup');
    expect(f?.level).toBe('warn');
    expect(f?.lessons).toEqual(['Docs']);
  });
});

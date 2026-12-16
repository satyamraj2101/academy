// @vitest-environment node
// Free preview lessons end to end, on a real database: anyone can open a preview lesson and its video with no account; nothing else is reachable that way; a paid lesson's
// video is reachable only through a link signed for the signed-in learner; the open asset route no longer serves lesson media in the school build.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SignJWT } from 'jose';
import { freshDb } from './helpers/sqliteDb';

const ctx = vi.hoisted(() => ({ admin: null as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { onRequestGet as previewGet, MAX_PREVIEW_OPENS_PER_HOUR } from '../../functions/api/academy/preview/lessons/[id]';
import { onRequestGet as mediaGet } from '../../functions/api/academy/media/[[path]]';
import { onRequestGet as lessonGet } from '../../functions/api/academy/lessons/[id]';
import { onRequestGet as schoolAssets } from '../../functions/api/assets/[[path]].school';
import { onRequestGet as studioAssets } from '../../functions/api/assets/[[path]]';
import { onRequestGet as previewAdminGet, onRequestPost as previewAdminPost } from '../../functions/api/admin/academy/course-preview';
import { USER_TTL_SECONDS, signMedia } from '../../functions/api/academy/_media';

const SECRET = 'a-long-test-secret-for-the-academy-login';
const VIDEO = JSON.stringify({ videoId: 'v1', src: '/api/assets/videos/v1/final.mp4', captionsSrc: '/api/assets/videos/v1/en.vtt', scriptSrc: '/api/assets/videos/v1/script.json', duration: 60, stations: [], chapters: [], checkpoints: [] });
const PAID_VIDEO = JSON.stringify({ videoId: 'v2', src: '/api/assets/videos/v2/final.mp4', duration: 60, stations: [], chapters: [], checkpoints: [] });
const FILES: Record<string, string> = { 'videos/v1/final.mp4': 'PREVIEW-VIDEO-BYTES', 'videos/v1/en.vtt': 'WEBVTT', 'videos/v2/final.mp4': 'PAID-VIDEO-BYTES', 'uploads/cover.png': 'PNG' };

let h: ReturnType<typeof freshDb>;
const bucket = () => ({
  async get(key: string, opts?: { range?: Headers }) {
    const data = FILES[key]; if (data === undefined) return null;
    const body = new Response(data).body!;
    const base = { size: data.length, httpEtag: '"e"', writeHttpMetadata: (hd: Headers) => hd.set('Content-Type', key.endsWith('.png') ? 'image/png' : 'video/mp4'), body };
    if (opts?.range) return { ...base, body: new Response(data.slice(0, 5)).body!, range: { offset: 0, length: 5 } };
    return base;
  },
});
const envOf = (over: Record<string, unknown> = {}) => ({ DB: h.db, ACADEMY_JWT_SECRET: SECRET, ASSETS_BUCKET: bucket(), ...over });
const token = (sub: string) => new SignJWT({ email: `${sub}@x.com`, role: 'student' }).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).setExpirationTime('2h').sign(new TextEncoder().encode(SECRET));
const call = async (fn: any, url: string, o: { headers?: Record<string, string>; params?: any; env?: any } = {}) => {
  const r = await fn({ request: new Request(`https://x.test${url}`, { headers: o.headers }), env: o.env || envOf(), params: o.params || {}, waitUntil: () => {} });
  return { status: r.status, headers: r.headers, text: await r.text() };
};
const json = (r: { text: string }) => JSON.parse(r.text);

beforeEach(() => {
  h = freshDb();
  h.sqlite.exec(`
    INSERT INTO academy_courses (id, title, description, level, duration, category, price_usd, price_inr, status, created_at, updated_at) VALUES ('C1', 'Foundation', 'd', 'Beginner', '4w', 'CLM', 30, 2500, 'published', 'n', 'n'), ('C2', 'Draft course', 'd', 'Beginner', '4w', 'CLM', 30, 2500, 'draft', 'n', 'n');
    INSERT INTO academy_modules (id, course_id, title, sort_order, is_published) VALUES ('M1', 'C1', 'One', 1, 1), ('M2', 'C2', 'Two', 1, 1);
    INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_published, is_preview, video_url) VALUES
      ('LP', 'M1', 'Free preview', 'blocks', 1, 1, 1, NULL), ('LPAID', 'M1', 'Paid lesson', 'blocks', 2, 1, 0, '/api/assets/videos/v2/legacy.mp4'),
      ('LDRAFT', 'M1', 'Unpublished preview', 'blocks', 3, 0, 1, NULL), ('LCDRAFT', 'M2', 'Preview of a draft course', 'blocks', 1, 1, 1, NULL);
    INSERT INTO academy_users (id, email, password_hash, full_name, created_at, updated_at) VALUES ('U1', 'u1@x.com', 'x', 'U One', 'n', 'n'), ('U2', 'u2@x.com', 'x', 'U Two', 'n', 'n');
    INSERT INTO academy_enrollments (id, user_id, course_id, enrolled_at, status) VALUES ('E1', 'U1', 'C1', 'n', 'active');
    INSERT INTO academy_lesson_progress (id, user_id, lesson_id, completed, completed_at) VALUES ('PR1', 'U1', 'LP', 1, 'n');`);   // U1 finished the first lesson, so the second is open
  const sec = h.sqlite.prepare('INSERT INTO academy_lesson_sections (id, lesson_id, section_type, sort_order, content, is_mandatory, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)');
  sec.run('p1', 'LP', 'markdown', 1, '# Welcome\nWhat a clause is.', 'n'); sec.run('p2', 'LP', 'interactive_video', 2, VIDEO, 'n'); sec.run('p3', 'LP', 'quiz', 3, '{"quizId":"Q1"}', 'n'); sec.run('p4', 'LP', 'assignment', 4, '{"assignmentId":"A1"}', 'n');
  sec.run('q1', 'LPAID', 'markdown', 1, 'Paid text', 'n'); sec.run('q2', 'LPAID', 'interactive_video', 2, PAID_VIDEO, 'n');
});

describe('the free preview route', () => {
  it('opens for anyone with no account: its text and video only, the video as a signed one-hour link, and the course price', async () => {
    const r = await call(previewGet, '/api/academy/preview/lessons/LP', { params: { id: 'LP' } });
    expect(r.status).toBe(200);
    const b = json(r);
    expect(b.lesson.title).toBe('Free preview');
    expect(b.lesson.sections.map((s: any) => s.section_type)).toEqual(['markdown', 'interactive_video']);          // no quiz, no assignment
    expect(b.course).toMatchObject({ id: 'C1', title: 'Foundation', price_inr: 2500, price_usd: 30, enroll_url: '/courses/C1' });
    const iv = JSON.parse(b.lesson.sections[1].content);
    expect(iv.src).toMatch(/^\/api\/academy\/media\/videos\/v1\/final\.mp4\?e=\d+&u=p&s=/); expect(iv.captionsSrc).toMatch(/\/media\/videos\/v1\/en\.vtt/); expect(iv.scriptSrc).toBeUndefined();
    expect(r.text).not.toContain('/api/assets/videos'); expect(r.headers.get('Cache-Control')).toBe('no-store');
  });

  it('gives one answer for a lesson that is not a preview, is not published, is on an unpublished course, or does not exist', async () => {
    for (const id of ['LPAID', 'LDRAFT', 'LCDRAFT', 'NOPE']) {
      const r = await call(previewGet, `/api/academy/preview/lessons/${id}`, { params: { id } });
      expect(r.status, id).toBe(404); expect(json(r)).toEqual({ error: 'Lesson not found' });
    }
    expect((await call(previewGet, '/x', { params: { id: "x'; DROP TABLE academy_lessons;--" } })).status).toBe(404);
  });

  it('is limited per visitor address, and the limit is per address', { timeout: 30_000 }, async () => {
    const open = (ip: string) => call(previewGet, '/api/academy/preview/lessons/LP', { params: { id: 'LP' }, headers: { 'cf-connecting-ip': ip } });
    for (let i = 0; i < MAX_PREVIEW_OPENS_PER_HOUR; i++) expect((await open('203.0.113.5')).status).toBe(200);
    const over = await open('203.0.113.5');
    expect(over.status).toBe(429); expect(json(over).error).toMatch(/Too many previews/);
    expect((await open('203.0.113.6')).status).toBe(200);
    for (let i = 0; i < 20; i++) await open('203.0.113.5');
    expect((h.sqlite.prepare('SELECT opens FROM academy_preview_hits ORDER BY opens DESC').get() as any).opens).toBe(MAX_PREVIEW_OPENS_PER_HOUR);       // an over-limit visitor writes nothing more
    expect(JSON.stringify(h.sqlite.prepare('SELECT * FROM academy_preview_hits').all())).not.toContain('203.0.113');       // only a hash is kept
  });
});

describe('the media route', () => {
  const previewLink = async () => { const b = json(await call(previewGet, '/api/academy/preview/lessons/LP', { params: { id: 'LP' } })); return JSON.parse(b.lesson.sections[1].content).src as string; };
  const get = (link: string, headers: Record<string, string> = {}, env?: any) => {
    const u = new URL(link, 'https://x.test');
    return call(mediaGet, u.pathname + u.search, { headers, env, params: { path: u.pathname.replace('/api/academy/media/', '').split('/') } });
  };

  it('serves a preview video with no login, never cached by a shared cache, with byte ranges for seeking', async () => {
    const link = await previewLink();
    const r = await get(link);
    expect(r.status).toBe(200); expect(r.text).toBe('PREVIEW-VIDEO-BYTES');
    expect(r.headers.get('Cache-Control')).toBe('private, no-store'); expect(r.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin'); expect(r.headers.get('X-Content-Type-Options')).toBe('nosniff');
    const ranged = await get(link, { Range: 'bytes=0-4' });
    expect(ranged.status).toBe(206); expect(ranged.headers.get('Content-Range')).toBe('bytes 0-4/19'); expect(ranged.text).toBe('PREVI');
  });

  it('a preview link cannot be pointed at a paid video, changed, or used late; and an unsigned address gets nothing', async () => {
    const link = await previewLink();
    const paid = link.replace('videos/v1/final.mp4', 'videos/v2/final.mp4');
    expect((await get(paid)).status).toBe(403);
    expect((await get(link.replace(/s=[0-9a-f]{64}/, `s=${'0'.repeat(64)}`))).status).toBe(403);
    expect((await get('/api/academy/media/videos/v2/final.mp4')).status).toBe(400);
    const expired = await signMedia(SECRET, 'videos/v1/final.mp4', { kind: 'preview' }, 60, Date.now() - 3600_000);
    const e = await get(expired); expect(e.status).toBe(403); expect(json(e).error).toMatch(/expired/);
    expect((await get(link, {}, envOf({ ACADEMY_JWT_SECRET: undefined }))).status).toBe(503);
    expect((await get('/api/academy/media/videos/missing.mp4?e=1&u=p&s=' + 'a'.repeat(64))).status).toBe(403);
  });

  it('a learner\'s link works only with that learner\'s own login', async () => {
    const link = await signMedia(SECRET, 'videos/v2/final.mp4', { kind: 'user', id: 'U1' }, USER_TTL_SECONDS);
    expect((await get(link)).status).toBe(401);                                                         // a copied link, no login
    expect((await get(link, { Cookie: `academy_token=${await token('U2')}` })).status).toBe(403);       // another learner's login
    expect((await get(link, { Cookie: 'academy_token=garbage' })).status).toBe(401);
    const ok = await get(link, { Cookie: `academy_token=${await token('U1')}` });
    expect(ok.status).toBe(200); expect(ok.text).toBe('PAID-VIDEO-BYTES');
    expect((await get(link, { Authorization: `Bearer ${await token('U1')}` })).status).toBe(200);
  });
});

describe('the learner lesson route and the open asset route', () => {
  const lesson = async (id: string, userId: string) => call(lessonGet, `/api/academy/lessons/${id}`, { params: { id }, headers: { Cookie: `academy_token=${await token(userId)}` } });

  it('an enrolled learner gets signed links for the lesson\'s video and its legacy video address; a learner who has not paid is refused', async () => {
    const r = await lesson('LPAID', 'U1');
    expect(r.status).toBe(200);
    const b = json(r).lesson;
    expect(b.video_url).toMatch(/^\/api\/academy\/media\/videos\/v2\/legacy\.mp4\?e=\d+&u=u%3AU1&s=/);
    const iv = JSON.parse(b.sections.find((s: any) => s.section_type === 'interactive_video').content);
    expect(iv.src).toMatch(/\/api\/academy\/media\/videos\/v2\/final\.mp4\?/); expect(r.text).not.toContain('/api/assets/videos');
    expect((await lesson('LPAID', 'U2')).status).toBe(403);
  });

  it('a preview lesson opened by a signed-in learner who has not enrolled also gets links tied to them', async () => {
    const r = await lesson('LP', 'U2');
    expect(r.status).toBe(200); expect(r.text).toMatch(/u%3AU2/); expect(r.text).not.toContain('/api/assets/videos');
  });

  it('the school build refuses lesson media on the open asset route and still serves pictures; the studio build is unchanged for authors', async () => {
    const asset = (fn: any, key: string) => call(fn, `/api/assets/${key}`, { params: { path: key.split('/') } });
    for (const key of ['videos/v2/final.mp4', 'videos/v1/en.vtt']) { const r = await asset(schoolAssets, key); expect(r.status, key).toBe(403); expect(r.text).not.toContain('PAID'); }
    expect((await asset(schoolAssets, 'uploads/cover.png')).status).toBe(200);
    FILES['public/trailer.mp4'] = 'TRAILER';
    expect((await asset(schoolAssets, 'public/trailer.mp4')).text).toBe('TRAILER');          // a trailer kept under public/ is meant for everyone
    expect((await asset(studioAssets, 'videos/v2/final.mp4')).text).toBe('PAID-VIDEO-BYTES');
    // a video uploaded under an odd name is refused because of what it is
    FILES['uploads/odd-name.bin'] = 'SNEAKY'; const bucketWithType = { async get(key: string) { return { size: 6, httpEtag: '"e"', writeHttpMetadata: (hd: Headers) => hd.set('Content-Type', 'video/mp4'), body: new Response('SNEAKY').body! }; } };
    const odd = await call(schoolAssets, '/api/assets/uploads/odd-name.bin', { params: { path: ['uploads', 'odd-name.bin'] }, env: envOf({ ASSETS_BUCKET: bucketWithType }) });
    expect(odd.status).toBe(403); expect(odd.text).not.toContain('SNEAKY');
  });
});

describe('switching a preview on and off (A7, A10)', () => {
  const as = { role: 'admin', email: 'a@x.com', permissions: ['academy'] };
  const post = async (body: unknown) => { ctx.admin = as; ctx.db = h.db; const r = await previewAdminPost({ request: new Request('https://x.test/api', { method: 'POST', body: JSON.stringify(body) }), env: {}, params: {} } as any); return { status: r.status, body: await r.json() as any }; };
  const status = async () => { ctx.admin = as; ctx.db = h.db; const r = await previewAdminGet({ request: new Request('https://x.test/api?courseId=C1'), env: {}, params: {} } as any); return await r.json() as any; };

  it('reports the preview lessons and suggests the first lesson with a video; the default switches it on once and never overrides a choice', async () => {
    h.sqlite.exec("UPDATE academy_lessons SET is_preview = 0 WHERE module_id = 'M1'");
    const s = await status();
    expect(s.course).toMatchObject({ paid: true }); expect(s.previews).toHaveLength(0); expect(s.suggested.id).toBe('LP');
    expect((await post({ courseId: 'C1', action: 'default' })).body).toMatchObject({ changed: true });
    expect(h.sqlite.prepare("SELECT is_preview FROM academy_lessons WHERE id = 'LP'").get()).toMatchObject({ is_preview: 1 });
    expect((await post({ courseId: 'C1', action: 'default' })).body).toMatchObject({ changed: false });
  });
  it('the creator switches any lesson of the course on or off, and nothing outside the course', async () => {
    expect((await post({ courseId: 'C1', lessonId: 'LPAID', on: true })).body.note).toMatch(/without an account/);
    expect(h.sqlite.prepare("SELECT is_preview FROM academy_lessons WHERE id = 'LPAID'").get()).toMatchObject({ is_preview: 1 });
    expect((await post({ courseId: 'C1', lessonId: 'LPAID', on: false })).body.note).toMatch(/no longer/);
    expect((await post({ courseId: 'C1', lessonId: 'LCDRAFT', on: true })).status).toBe(404);          // a lesson of another course
    expect((await post({ courseId: 'C1', lessonId: 'LP', on: 'yes' })).status).toBe(400);
  });
  it('a service key (an outside AI) cannot make a lesson public', async () => {
    ctx.admin = { role: 'service', email: 'runner', permissions: ['academy'] }; ctx.db = h.db;
    const r = await previewAdminPost({ request: new Request('https://x.test/api', { method: 'POST', body: JSON.stringify({ courseId: 'C1', lessonId: 'LPAID', on: true }) }), env: {}, params: {} } as any);
    expect(r.status).toBe(403); expect(h.sqlite.prepare("SELECT is_preview FROM academy_lessons WHERE id = 'LPAID'").get()).toMatchObject({ is_preview: 0 });
  });
  it('says so when no lesson has a video yet', async () => {
    h.sqlite.exec("UPDATE academy_lessons SET is_preview = 0, video_url = NULL WHERE module_id = 'M1'; DELETE FROM academy_lesson_sections WHERE section_type = 'interactive_video'");
    expect((await post({ courseId: 'C1', action: 'default' })).status).toBe(409);
  });
});

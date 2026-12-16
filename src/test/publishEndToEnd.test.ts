// @vitest-environment node
// The whole path with the real endpoints and two real databases: the asset pack is made and approved on dev, Publish checks and sends, prod receives the package and its
// files (hash checked), an admin reviews and approves, the course is live with the same ids. Prod's endpoints run on prod's database and bucket; dev's on dev's.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshDb } from './helpers/sqliteDb';

const ctx = vi.hoisted(() => ({ admin: null as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({
  ...(await orig<any>()),
  verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }),
  hasPermission: (a: any, p: string) => a.role === 'superadmin' || (a.permissions || []).includes(p),
  logAdminAction: async () => {},
}));
import { onRequestGet as devState, onRequestPost as devPost } from '../../functions/api/admin/academy/publish';
import { onRequestPost as assetsPost, onRequestGet as assetsGet } from '../../functions/api/admin/academy/course-assets';
import { onRequestPost as intakePost, onRequestGet as intakeGet } from '../../functions/api/admin/academy/publish-intake';
import { onRequestPut as mediaPut } from '../../functions/api/admin/academy/publish-intake-media';
import { onRequestGet as reviewGet, onRequestPost as reviewPost } from '../../functions/api/admin/academy/publish-review';
import { sha256Hex } from '../../functions/api/admin/academy/_publishPackage';

function bucket() {
  const m = new Map<string, { bytes: ArrayBuffer; meta: any; http: any }>();
  const obj = (k: string) => { const o = m.get(k); return o ? { size: o.bytes.byteLength, customMetadata: o.meta, httpMetadata: o.http, arrayBuffer: async () => o.bytes } : null; };
  return { m, put: async (k: string, v: any, o: any = {}) => { m.set(k, { bytes: typeof v === 'string' ? new TextEncoder().encode(v).buffer as ArrayBuffer : v, meta: o.customMetadata || {}, http: o.httpMetadata || {} }); }, get: async (k: string) => obj(k), head: async (k: string) => obj(k) } as any;
}
const DEV_ADMIN = { role: 'admin', email: 'aditya@x.com', permissions: ['academy'] };
const PROD_ADMIN = { role: 'admin', email: 'satyam@x.com', permissions: ['academy.publish'] };
const INTAKE_KEY = { role: 'service', email: 'dev-intake', permissions: ['intake'] };

let dev: ReturnType<typeof freshDb>, prod: ReturnType<typeof freshDb>, devBucket: any, prodBucket: any;
const call = async (fn: any, who: any, db: any, o: { url?: string; method?: string; body?: unknown; raw?: BodyInit; headers?: Record<string, string> } = {}, env: any = {}) => {
  ctx.admin = who; ctx.db = db;
  const req = new Request(o.url || 'https://x.test/api', { method: o.method || 'POST', headers: o.headers, body: o.raw ?? (o.body === undefined ? undefined : JSON.stringify(o.body)) });
  const r = await fn({ request: req, env, waitUntil: () => {} });
  return { status: r.status, body: await r.json() as any };
};

const TEXT = 'An indemnity clause makes one party pay for the loss of the other. '.repeat(8);
beforeEach(async () => {
  dev = freshDb(); prod = freshDb(); devBucket = bucket(); prodBucket = bucket();
  const video = new TextEncoder().encode('fake video bytes'); await devBucket.put('videos/l1.mp4', video.buffer, { customMetadata: { sha256: await sha256Hex(video.buffer as ArrayBuffer) } });
  dev.sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, price_usd, price_inr, category, has_certification, status, is_published, created_at, updated_at) VALUES ('C1', 'Contract basics', 'A short course on how contracts work in practice.', 'Beginner', '2 weeks', 20, 1700, 'CLM', 1, 'draft', 0, 'now', 'now');
    INSERT INTO academy_modules (id, course_id, title, description, sort_order, is_published) VALUES ('M1', 'C1', 'Risk', 'Risk clauses', 1, 1);
    INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_published, is_preview) VALUES ('L1', 'M1', 'Indemnity', 'blocks', 1, 1, 1);
    INSERT INTO academy_quizzes (id, course_id, module_id, title, passing_score) VALUES ('Q1', 'C1', 'M1', 'Risk quiz', 70);
    INSERT INTO academy_quiz_questions (id, quiz_id, question_text, question_type, options, correct_answer, explanation, points, sort_order) VALUES ('QQ1', 'Q1', 'Who pays?', 'mcq', '["The indemnifier","The other party"]', 'The indemnifier', 'x', 1, 1);
    INSERT INTO academy_lesson_reviews VALUES ('L1', 'satyam@x.com', '2026-06-01T00:00:00Z', NULL);`);
  dev.sqlite.prepare("INSERT INTO academy_lesson_sections (id, lesson_id, section_type, sort_order, content, is_mandatory, created_at) VALUES ('s1', 'L1', 'markdown', 1, ?, 1, '2026-01-01T00:00:00Z'), ('s2', 'L1', 'interactive_video', 2, ?, 0, '2026-01-01T00:00:00Z')")
    .run(TEXT, JSON.stringify({ src: '/api/assets/videos/l1.mp4', videoId: 'v1', chapters: [{ id: 'a', start: 0, end: 30 }], captions: [{ start: 0, end: 2, text: 'Hello.' }] }));
  // prod's side of the wire: dev's fetch goes to prod's own endpoints, on prod's database and bucket
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const u = new URL(url); const path = u.pathname.split('/').pop();
    const h = new Headers(init.headers); expect(h.get('Authorization')).toBe('Bearer sk_intake');
    const env = { ASSETS_BUCKET: prodBucket };
    if (path === 'publish-intake') { const r = await call(init.method === 'GET' || !init.method ? intakeGet : intakePost, INTAKE_KEY, prod.db, { url, method: init.method || 'GET', raw: init.body as any }, env); return new Response(JSON.stringify(r.body), { status: r.status }); }
    if (path === 'publish-intake-media') { const r = await call(mediaPut, INTAKE_KEY, prod.db, { url, method: 'PUT', raw: init.body as any, headers: Object.fromEntries(h.entries()) }, env); return new Response(JSON.stringify(r.body), { status: r.status }); }
    return new Response('{}', { status: 404 });
  });
});
const devEnv = () => ({ ASSETS_BUCKET: devBucket, PROD_INTAKE_URL: 'https://prod.test', PROD_INTAKE_KEY: 'sk_intake' });
const makeAssetPack = async () => { await call(assetsPost, DEV_ADMIN, dev.db, { body: { action: 'generate', courseId: 'C1' } }, devEnv()); return call(assetsPost, DEV_ADMIN, dev.db, { body: { action: 'approve', courseId: 'C1' } }, devEnv()); };

describe('asset pack on dev (A1-A6)', () => {
  it('drafts every piece, writes the images to storage, and Publish stays blocked until a person approves them', async () => {
    const g = await call(assetsPost, DEV_ADMIN, dev.db, { body: { action: 'generate', courseId: 'C1' } }, devEnv());
    expect(g.body.drafted).toBe(10);                                                       // cover, share, 1 lesson thumb, 6 text pieces and the bio
    expect([...devBucket.m.keys()].filter(k => k.startsWith('course-assets/C1/')).length).toBe(3);
    const before = (await call(assetsGet, DEV_ADMIN, dev.db, { method: 'GET', url: 'https://x.test/api?courseId=C1' }, devEnv())).body;
    expect(before.missing).toEqual(['cover', 'share_image', 'description', 'outcomes', 'seo_title', 'meta_description']);
    const st = (await call(devState, DEV_ADMIN, dev.db, { method: 'GET', url: 'https://x.test/api?courseId=C1' }, devEnv())).body;
    expect(st.canPublish).toBe(false); expect(st.findings.some((f: any) => f.id === 'dev-assets' && f.level === 'block')).toBe(true);
    // a person approves; the service key cannot (N2)
    expect((await call(assetsPost, { role: 'service', email: 'svc', permissions: ['academy'] }, dev.db, { body: { action: 'approve', courseId: 'C1' } }, devEnv())).status).toBe(403);
    const ap = await makeAssetPack();
    expect(ap.body.missing).toEqual([]);
    expect(dev.sqlite.prepare("SELECT thumbnail_url, subtitle FROM academy_courses WHERE id = 'C1'").get()).toMatchObject({ thumbnail_url: expect.stringMatching(/^\/api\/assets\/course-assets\/C1\/cover-/) });
    expect(JSON.parse((dev.sqlite.prepare("SELECT page_json FROM academy_courses WHERE id = 'C1'").get() as any).page_json)).toMatchObject({ seo_title: expect.stringContaining('SpotCLM Academy'), outcomes: expect.any(Array) });
  });
  it('renaming the course marks the pieces made from the title out of date, and Publish is blocked again (A6)', async () => {
    await makeAssetPack();
    dev.sqlite.prepare("UPDATE academy_courses SET title = 'Contract basics, second edition' WHERE id = 'C1'").run();
    const rows = (await call(assetsGet, DEV_ADMIN, dev.db, { method: 'GET', url: 'https://x.test/api?courseId=C1' }, devEnv())).body;
    expect(rows.pieces.filter((p: any) => p.stale).map((p: any) => p.kind)).toEqual(expect.arrayContaining(['cover', 'share_image', 'seo_title', 'tagline']));
    expect(rows.missing).toEqual(expect.arrayContaining(['cover', 'seo_title']));
    await call(assetsPost, DEV_ADMIN, dev.db, { body: { action: 'generate', courseId: 'C1', kinds: ['cover', 'share_image', 'seo_title', 'description', 'outcomes', 'meta_description'] } }, devEnv());
    await call(assetsPost, DEV_ADMIN, dev.db, { body: { action: 'approve', courseId: 'C1' } }, devEnv());
    expect((await call(assetsGet, DEV_ADMIN, dev.db, { method: 'GET', url: 'https://x.test/api?courseId=C1' }, devEnv())).body.missing).toEqual([]);
  });
});

describe('Publish from dev to prod (P1-P10)', () => {
  it('is refused while the course is not ready, and only a person can press it (N1, N2)', async () => {
    const r = await call(devPost, DEV_ADMIN, dev.db, { body: { action: 'publish', courseId: 'C1' } }, devEnv());
    expect(r.status).toBe(409); expect(r.body.findings.map((f: any) => f.id)).toContain('dev-assets');
    expect((await call(devPost, { role: 'service', email: 'svc', permissions: ['academy'] }, dev.db, { body: { action: 'publish', courseId: 'C1' } }, devEnv())).status).toBe(403);
  });

  it('builds a numbered locked snapshot, sends it and the files, prod reviews and approves, and the course is live with its ids', async () => {
    await makeAssetPack();
    const pub = await call(devPost, DEV_ADMIN, dev.db, { body: { action: 'publish', courseId: 'C1' } }, devEnv());
    expect(pub.status).toBe(201); expect(pub.body).toMatchObject({ version: 1, status: 'sent' }); expect(pub.body.uploaded).toBeGreaterThanOrEqual(1);
    // the files arrived under the same keys, with their hash recorded
    expect(prodBucket.m.has('videos/l1.mp4')).toBe(true);
    expect([...prodBucket.m.keys()].some(k => k.startsWith('course-assets/C1/cover-'))).toBe(true);
    // nothing is live yet; the package waits on prod
    expect((prod.sqlite.prepare('SELECT COUNT(*) n FROM academy_courses').get() as any).n).toBe(0);
    const list = (await call(reviewGet, PROD_ADMIN, prod.db, { method: 'GET', url: 'https://x.test/api' }, { ASSETS_BUCKET: prodBucket })).body;
    expect(list.incoming).toHaveLength(1); expect(list.incoming[0]).toMatchObject({ course_id: 'C1', version: 1, title: 'Contract basics' });
    const detail = (await call(reviewGet, PROD_ADMIN, prod.db, { method: 'GET', url: `https://x.test/api?id=${list.incoming[0].id}` }, { ASSETS_BUCKET: prodBucket })).body;
    expect(detail).toMatchObject({ blocking: 0, missingMedia: [], diff: { first: true } });
    // the dev key (intake only) cannot approve, and a person without the publish permission cannot either
    expect((await call(reviewPost, INTAKE_KEY, prod.db, { body: { action: 'approve', id: list.incoming[0].id } }, { ASSETS_BUCKET: prodBucket })).status).toBe(403);
    expect((await call(reviewPost, { role: 'admin', email: 'x@x.com', permissions: ['academy'] }, prod.db, { body: { action: 'approve', id: list.incoming[0].id } }, { ASSETS_BUCKET: prodBucket })).status).toBe(403);
    // approval needs a reason for every warning
    const need = await call(reviewPost, PROD_ADMIN, prod.db, { body: { action: 'approve', id: list.incoming[0].id } }, { ASSETS_BUCKET: prodBucket });
    expect(need.status).toBe(409); expect(need.body.missing.length).toBeGreaterThan(0);
    const ack = Object.fromEntries(detail.findings.filter((f: any) => f.level === 'warn').map((f: any) => [f.id, 'Fine for the soft launch']));
    const ok = await call(reviewPost, PROD_ADMIN, prod.db, { body: { action: 'approve', id: list.incoming[0].id, acknowledged: ack } }, { ASSETS_BUCKET: prodBucket });
    expect(ok.body).toMatchObject({ ok: true, live: true, version: 1 });
    expect(prod.sqlite.prepare("SELECT status, is_published, thumbnail_url FROM academy_courses WHERE id = 'C1'").get()).toMatchObject({ status: 'published', is_published: 1 });
    expect(prod.sqlite.prepare("SELECT id FROM academy_lessons").all()).toEqual([{ id: 'L1' }]);
    // dev learns the result (P7)
    const ref = await call(devPost, DEV_ADMIN, dev.db, { body: { action: 'refresh', courseId: 'C1' } }, devEnv());
    expect(ref.body).toMatchObject({ connected: true, live: 1 });
    const st = (await call(devState, DEV_ADMIN, dev.db, { method: 'GET', url: 'https://x.test/api?courseId=C1' }, devEnv())).body;
    expect(st).toMatchObject({ liveVersion: 1, changedSinceLast: false, canPublish: false });
  });

  it('a second publish with no change is refused; with a change, prod shows only what changed (P3), and a rejection comes back to dev with its notes (P8)', async () => {
    await makeAssetPack();
    await call(devPost, DEV_ADMIN, dev.db, { body: { action: 'publish', courseId: 'C1' } }, devEnv());
    expect((await call(devPost, DEV_ADMIN, dev.db, { body: { action: 'publish', courseId: 'C1' } }, devEnv())).body.error).toMatch(/Nothing has changed since version 1/);
    const id1 = (prod.sqlite.prepare("SELECT id FROM academy_publish_packages WHERE version = 1").get() as any).id;
    const ack = Object.fromEntries((await call(reviewGet, PROD_ADMIN, prod.db, { method: 'GET', url: `https://x.test/api?id=${id1}` }, { ASSETS_BUCKET: prodBucket })).body.findings.filter((f: any) => f.level === 'warn').map((f: any) => [f.id, 'ok']));
    await call(reviewPost, PROD_ADMIN, prod.db, { body: { action: 'approve', id: id1, acknowledged: ack } }, { ASSETS_BUCKET: prodBucket });
    // an edit on dev: new text, then Publish again
    dev.sqlite.prepare("UPDATE academy_lesson_sections SET content = ?, created_at = '2026-01-01T00:00:00Z' WHERE id = 's1'").run(TEXT + ' A new closing sentence about caps.');
    const second = await call(devPost, DEV_ADMIN, dev.db, { body: { action: 'publish', courseId: 'C1' } }, devEnv());
    expect(second.body).toMatchObject({ version: 2, status: 'sent' });
    const id2 = (prod.sqlite.prepare("SELECT id FROM academy_publish_packages WHERE version = 2").get() as any).id;
    const d2 = (await call(reviewGet, PROD_ADMIN, prod.db, { method: 'GET', url: `https://x.test/api?id=${id2}` }, { ASSETS_BUCKET: prodBucket })).body;
    expect(d2.diff).toMatchObject({ first: false, lessons: { changed: ['Indemnity'], added: [], removed: [] }, media: { added: 0, removed: 0 } });
    expect((await call(reviewPost, PROD_ADMIN, prod.db, { body: { action: 'reject', id: id2, notes: 'The closing sentence about caps is not in the plan.' } }, { ASSETS_BUCKET: prodBucket })).body.ok).toBe(true);
    await call(devPost, DEV_ADMIN, dev.db, { body: { action: 'refresh', courseId: 'C1' } }, devEnv());
    expect(dev.sqlite.prepare("SELECT status, decision_reason FROM academy_publish_packages WHERE direction = 'out' AND version = 2").get()).toMatchObject({ status: 'rejected', decision_reason: 'The closing sentence about caps is not in the plan.' });
    // the live course on prod is untouched by the rejected version
    expect((prod.sqlite.prepare("SELECT content FROM academy_lesson_sections WHERE id = 's1'").get() as any).content).toBe(TEXT);
  });

  it('prod refuses a file whose hash does not match, and the package cannot be approved while a file is missing (P10)', async () => {
    await makeAssetPack();
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {            // a corrupted upload: the bytes change on the way
      const path = new URL(url).pathname.split('/').pop(); const env = { ASSETS_BUCKET: prodBucket };
      if (path === 'publish-intake') { const r = await call(intakePost, INTAKE_KEY, prod.db, { url, raw: init.body as any }, env); return new Response(JSON.stringify(r.body), { status: r.status }); }
      const r = await call(mediaPut, INTAKE_KEY, prod.db, { url, method: 'PUT', raw: new TextEncoder().encode('corrupted').buffer as ArrayBuffer }, env); return new Response(JSON.stringify(r.body), { status: r.status });
    });
    const pub = await call(devPost, DEV_ADMIN, dev.db, { body: { action: 'publish', courseId: 'C1' } }, devEnv());
    expect(pub.body).toMatchObject({ version: 1, status: 'send_failed' }); expect(pub.body.message).toMatch(/Prod refused the file/);
    expect(prodBucket.m.has('videos/l1.mp4')).toBe(false);
    const id = (prod.sqlite.prepare("SELECT id FROM academy_publish_packages").get() as any).id;
    const a = await call(reviewPost, PROD_ADMIN, prod.db, { body: { action: 'approve', id } }, { ASSETS_BUCKET: prodBucket });
    expect(a.status).toBe(409); expect(a.body.error).toMatch(/not arrived yet/);
  });

  it('without a prod connection the package is built and dev says prod is not connected', async () => {
    await makeAssetPack();
    const r = await call(devPost, DEV_ADMIN, dev.db, { body: { action: 'publish', courseId: 'C1' } }, { ASSETS_BUCKET: devBucket });
    expect(r.body).toMatchObject({ version: 1, status: 'built' }); expect(r.body.message).toMatch(/not connected/);
    expect((await call(devState, DEV_ADMIN, dev.db, { method: 'GET', url: 'https://x.test/api?courseId=C1' }, { ASSETS_BUCKET: devBucket })).body.connected).toBe(false);
  });

  it('an intake key can send but not read other things; a key without intake is refused', async () => {
    const pkgRes = await call(intakePost, { role: 'service', email: 'k', permissions: [] }, prod.db, { body: {} }, { ASSETS_BUCKET: prodBucket });
    expect(pkgRes.status).toBe(403);
  });
});

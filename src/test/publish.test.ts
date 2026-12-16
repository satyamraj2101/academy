// @vitest-environment node
// Publish and sync between two real databases: dev builds a locked package, prod checks, reviews and applies it, a second version shows only what changed,
// a rejection sends notes back, and a rollback puts the earlier version back. Prod never deletes what learners may have progress on.
import { describe, it, expect, beforeEach } from 'vitest';
import { freshDb } from './helpers/sqliteDb';
import { buildPackage, checksumOf, diffPackages, mediaKeysOf, validatePackage, canonical } from '../../functions/api/admin/academy/_publishPackage';
import { checkPackage, blocking, warnings } from '../../functions/api/admin/academy/_publishCheck';
import { receivePackage, approvePackage, rejectPackage, rollbackCourse, livePackage } from '../../functions/api/admin/academy/_publishFlow';

const TEXT = 'An indemnity clause makes one party pay for the loss of the other. '.repeat(8);
function seedCourse(sqlite: any, over: { l2Text?: string; extraLesson?: boolean } = {}) {
  sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, price_usd, price_inr, category, has_certification, status, is_published, created_at, updated_at) VALUES ('C1', 'Contract basics', 'A short course on how contracts work in practice.', 'Beginner', '2 weeks', 20, 1700, 'CLM', 1, 'draft', 0, 'now', 'now');
    INSERT INTO academy_modules (id, course_id, title, description, sort_order, is_published) VALUES ('M1', 'C1', 'Risk', 'Risk clauses', 1, 1);
    INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_published, is_preview) VALUES ('L1', 'M1', 'Indemnity', 'blocks', 1, 1, 1), ('L2', 'M1', 'Liability', 'blocks', 2, 1, 0);`);
  sqlite.prepare("INSERT INTO academy_lesson_sections (id, lesson_id, section_type, sort_order, content, is_mandatory, created_at) VALUES ('s1', 'L1', 'markdown', 1, ?, 1, 'now'), ('s2', 'L1', 'interactive_video', 2, ?, 0, 'now'), ('s3', 'L2', 'markdown', 1, ?, 1, 'now')")
    .run(TEXT, JSON.stringify({ src: '/api/assets/videos/l1.mp4', videoId: 'v1', chapters: [{ id: 'a', start: 0, end: 30 }], captions: [{ start: 0, end: 2, text: 'Hello.' }] }), over.l2Text ?? TEXT);
  sqlite.exec(`INSERT INTO academy_quizzes (id, course_id, module_id, title, passing_score) VALUES ('Q1', 'C1', 'M1', 'Risk quiz', 70);
    INSERT INTO academy_quiz_questions (id, quiz_id, question_text, question_type, options, correct_answer, explanation, points, sort_order) VALUES ('QQ1', 'Q1', 'Who pays under an indemnity?', 'mcq', '["The indemnifier","The other party"]', 'The indemnifier', 'It shifts loss.', 1, 1);`);
  if (over.extraLesson) sqlite.exec("INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_published) VALUES ('L3', 'M1', 'Caps', 'blocks', 3, 1); INSERT INTO academy_lesson_sections (id, lesson_id, section_type, sort_order, content, is_mandatory, created_at) VALUES ('s4', 'L3', 'markdown', 1, '" + TEXT + "', 1, 'now')");
}
const assets = (kinds = ['cover', 'share_image', 'description', 'outcomes', 'seo_title', 'meta_description']) => kinds.map(kind => ({ kind, ref: '', status: 'approved', content: { text: 'x' } }));
const media = async (key: string) => ({ size: 1000, sha256: 'a'.repeat(63) + key.length });

let dev: ReturnType<typeof freshDb>, prod: ReturnType<typeof freshDb>;
beforeEach(() => { dev = freshDb(); prod = freshDb(); seedCourse(dev.sqlite); });
const build = (version: number, o: Partial<Parameters<typeof buildPackage>[2]> = {}) => buildPackage(dev.db, 'C1', { version, by: 'aditya@x.com', mediaInfo: media, assets: assets(), ...o }) as Promise<any>;
const ackAll = (pkg: any) => Object.fromEntries(warnings(checkPackage(pkg)).map(f => [f.id, 'Known, fine for the soft launch']));

describe('the package (P2)', () => {
  it('holds the course with ids kept, its files with size and hash, and a checksum that detects any change', async () => {
    const pkg = await build(1);
    expect(pkg.manifest).toMatchObject({ schema: 2, courseId: 'C1', version: 1, counts: { modules: 1, lessons: 2, blocks: 3, quizzes: 1, questions: 1, media: 1 } });
    expect(pkg.manifest.requires.blockTypes).toEqual(['interactive_video', 'markdown']);
    expect(pkg.lessons.map((l: any) => l.id)).toEqual(['L1', 'L2']);
    expect(pkg.media).toEqual([{ key: 'videos/l1.mp4', size: 1000, sha256: expect.any(String) }]);
    expect(await validatePackage(pkg)).toEqual([]);
    const tampered = JSON.parse(JSON.stringify(pkg)); tampered.lessons[0].title = 'Changed after the build';
    expect((await validatePackage(tampered))[0]).toMatch(/checksum/);
    expect(await checksumOf(pkg)).toBe(pkg.checksum);
    expect(canonical({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}');
  });
  it('finds the files a course points to', () => { expect(mediaKeysOf([{ a: '/api/assets/videos/x.mp4' }, '<img src="/api/assets/img/y.png">'])).toEqual(['img/y.png', 'videos/x.mp4']); });
  it('a version of the package format this site does not read is refused with a plain message', async () => { expect((await validatePackage({ manifest: { schema: 9 } }))[0]).toMatch(/version 9/); });
  it('a course that uses a block type prod cannot show is blocked with "deploy dev first"', async () => {
    const pkg = await build(1); pkg.manifest.requires.blockTypes.push('hologram'); pkg.checksum = await checksumOf(pkg);
    const r = await receivePackage(prod.db, pkg, 'dev-key');
    expect(r).toMatchObject({ ok: false, status: 422 }); expect((r as any).error).toMatch(/hologram.*Deploy the newer dev code/);
  });
});

describe('the checker (same code on dev and prod)', () => {
  it('a complete course has no blocking findings; warnings are listed', async () => {
    const f = checkPackage(await build(1));
    expect(blocking(f)).toEqual([]);
    expect(warnings(f).map(x => x.id)).toEqual(expect.arrayContaining(['no-video', 'asset-trailer', 'asset-certificate_preview', 'lesson-thumbs']));
  });
  it('blocks starter text, missing text, a broken video, a bad quiz and a missing asset pack (P13)', async () => {
    dev.sqlite.prepare("UPDATE academy_lesson_sections SET content = 'Part of the module. Expand this lesson with the AI studio tab.' WHERE id = 's3'").run();
    dev.sqlite.prepare("UPDATE academy_lesson_sections SET content = '{\"src\":\"/api/assets/gone.mp4\",\"chapters\":[]}' WHERE id = 's2'").run();
    dev.sqlite.prepare("UPDATE academy_quiz_questions SET correct_answer = 'Nobody' WHERE id = 'QQ1'").run();
    const f = checkPackage(await build(1, { assets: assets(['cover']) }));
    expect(blocking(f).map(x => x.id).sort()).toEqual(['assets', 'bad-quiz', 'broken-video', 'no-captions', 'starter-text']);
    expect(blocking(f).find(x => x.id === 'assets')!.text).toMatch(/missing share_image, description, outcomes/);
  });
});

describe('captions on every published video (Q9)', () => {
  const video = (extra: object) => JSON.stringify({ src: '/api/assets/videos/l1.mp4', videoId: 'v1', chapters: [{ id: 'a', start: 0, end: 30 }], ...extra });
  const ids = async () => blocking(checkPackage(await build(1))).map(x => x.id);
  it('a video with no captions blocks Publish, and says which lesson', async () => {
    dev.sqlite.prepare("UPDATE academy_lesson_sections SET content = ? WHERE id = 's2'").run(video({}));
    expect(await ids()).toEqual(['no-captions']);
    const f = checkPackage(await build(1)).find(x => x.id === 'no-captions')!;
    expect(f.lessons).toEqual(['Indemnity']);
  });
  it('timed captions, a caption file, or a captioned picture with its plain copy all count', async () => {
    for (const extra of [{ captions: [{ start: 0, end: 2, text: 'Hello.' }] }, { captionsSrc: '/api/assets/c.vtt' }, { srcPlain: '/api/assets/plain.mp4' }]) {
      dev.sqlite.prepare("UPDATE academy_lesson_sections SET content = ? WHERE id = 's2'").run(video(extra));
      expect(await ids()).toEqual([]);
    }
  });
});

describe('prod: receive, review, approve (P1, P3, P13, P14)', () => {
  it('a first package waits; nothing is applied until an admin approves; then it is live with the same ids', async () => {
    const pkg = await build(1);
    const r = await receivePackage(prod.db, pkg, 'dev-key') as any;
    expect(r.ok).toBe(true); expect(r.diff.first).toBe(true);
    expect((prod.sqlite.prepare('SELECT COUNT(*) n FROM academy_courses').get() as any).n).toBe(0);            // nothing applied yet
    const needReasons = await approvePackage(prod.db, r.id, { actor: 'satyam@x.com' });
    expect(needReasons).toMatchObject({ ok: false, status: 409 }); expect((needReasons as any).missing.length).toBeGreaterThan(0);
    const ok = await approvePackage(prod.db, r.id, { actor: 'satyam@x.com', acknowledged: ackAll(pkg) });
    expect(ok).toMatchObject({ ok: true, live: true, version: 1 });
    expect(prod.sqlite.prepare("SELECT status, is_published FROM academy_courses WHERE id = 'C1'").get()).toMatchObject({ status: 'published', is_published: 1 });
    expect(prod.sqlite.prepare('SELECT id FROM academy_lessons ORDER BY sort_order').all().map((x: any) => x.id)).toEqual(['L1', 'L2']);
    expect(prod.sqlite.prepare("SELECT content FROM academy_lesson_sections WHERE id = 's1'").get()).toMatchObject({ content: TEXT });
    expect(prod.sqlite.prepare('SELECT COUNT(*) n FROM academy_quiz_questions').get()).toMatchObject({ n: 1 });
    // the course on prod builds back into the same package: nothing is lost on the way (the round trip)
    const back = await buildPackage(prod.db, 'C1', { version: 1, by: 'aditya@x.com', mediaInfo: media, assets: assets() }) as any;
    expect(diffPackages(pkg, back).empty).toBe(true);
    expect((await livePackage(prod.db, 'C1'))!.version).toBe(1);
  });
  it('a blocking finding cannot be approved past', async () => {
    dev.sqlite.prepare("UPDATE academy_lesson_sections SET content = 'short' WHERE id = 's3'").run();
    const r = await receivePackage(prod.db, await build(1), 'dev-key') as any;
    const a = await approvePackage(prod.db, r.id, { actor: 'satyam@x.com', acknowledged: { 'no-text': 'ok' } });
    expect(a).toMatchObject({ ok: false, status: 409, error: expect.stringMatching(/blocking findings on dev/) });
  });
  it('a launch date in the future approves it without making it live yet (P14)', async () => {
    const pkg = await build(1); const r = await receivePackage(prod.db, pkg, 'dev-key') as any;
    const a = await approvePackage(prod.db, r.id, { actor: 'satyam@x.com', acknowledged: ackAll(pkg), goLiveAt: '2099-01-15T00:00:00Z' });
    expect(a).toMatchObject({ ok: true, live: false });
    expect(prod.sqlite.prepare("SELECT status FROM academy_courses WHERE id = 'C1'").get()).toMatchObject({ status: 'draft' });
  });
});

describe('a second version (P3, P7, P8, P9, P4)', () => {
  async function liveV1() { const pkg = await build(1); const r = await receivePackage(prod.db, pkg, 'k') as any; await approvePackage(prod.db, r.id, { actor: 'satyam@x.com', acknowledged: ackAll(pkg) }); return pkg; }

  it('the review shows only what changed since the live version', async () => {
    const v1 = await liveV1();
    dev.sqlite.prepare("UPDATE academy_lesson_sections SET content = ? WHERE id = 's3'").run(TEXT + ' One more sentence about liability caps.');
    dev.sqlite.exec("INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_published) VALUES ('L3', 'M1', 'Caps', 'blocks', 3, 1); INSERT INTO academy_lesson_sections (id, lesson_id, section_type, sort_order, content, is_mandatory, created_at) VALUES ('s4', 'L3', 'markdown', 1, '" + TEXT + "', 1, 'now')");
    const v2 = await build(2);
    const r = await receivePackage(prod.db, v2, 'k') as any;
    expect(r.diff).toMatchObject({ first: false, lessons: { added: ['Caps'], changed: ['Liability'], removed: [] }, modules: { added: [], changed: [] } });
    expect(diffPackages(v1, v1).empty).toBe(true);
  });

  it('a lesson removed on dev is hidden on prod, never deleted, so progress keeps its place (P9)', async () => {
    await liveV1();
    prod.sqlite.exec("INSERT INTO academy_users (id, email, password_hash, full_name, created_at, updated_at) VALUES ('U1', 'a@b.c', 'x', 'A', 'now', 'now')");
    prod.sqlite.exec("INSERT INTO academy_lesson_progress (id, user_id, lesson_id, completed) VALUES ('P1', 'U1', 'L2', 1)");
    dev.sqlite.exec("UPDATE academy_lessons SET is_published = 0 WHERE id = 'L2'");
    const v2 = await build(2); expect(v2.lessons.map((l: any) => l.id)).toEqual(['L1']);
    const r = await receivePackage(prod.db, v2, 'k') as any;
    const a = await approvePackage(prod.db, r.id, { actor: 'satyam@x.com', acknowledged: ackAll(v2) }) as any;
    expect(a.applied).toMatchObject({ retiredLessons: 1 });
    expect(prod.sqlite.prepare("SELECT is_published FROM academy_lessons WHERE id = 'L2'").get()).toMatchObject({ is_published: 0 });
    expect(prod.sqlite.prepare("SELECT completed FROM academy_lesson_progress WHERE lesson_id = 'L2'").get()).toMatchObject({ completed: 1 });
  });

  it('a rejection keeps its notes for dev and changes nothing on prod (P8); a newer version supersedes a waiting one', async () => {
    const v1 = await liveV1();
    dev.sqlite.prepare("UPDATE academy_courses SET title = 'Contract basics, second edition' WHERE id = 'C1'").run();
    const v2 = await build(2); const r2 = await receivePackage(prod.db, v2, 'k') as any;
    expect(await rejectPackage(prod.db, r2.id, 'satyam@x.com', 'xx')).toMatchObject({ ok: false, status: 400 });
    expect(await rejectPackage(prod.db, r2.id, 'satyam@x.com', 'The title promises more than the lessons cover.')).toMatchObject({ ok: true });
    expect(prod.sqlite.prepare("SELECT title FROM academy_courses WHERE id = 'C1'").get()).toMatchObject({ title: 'Contract basics' });
    expect(prod.sqlite.prepare("SELECT status, decision_reason FROM academy_publish_packages WHERE version = 2").get()).toMatchObject({ status: 'rejected', decision_reason: 'The title promises more than the lessons cover.' });
    const v3 = await build(3); await receivePackage(prod.db, v3, 'k');
    const v4 = await build(4); await receivePackage(prod.db, v4, 'k');
    expect(prod.sqlite.prepare("SELECT version, status FROM academy_publish_packages WHERE version >= 3 ORDER BY version").all()).toMatchObject([{ version: 3, status: 'superseded' }, { version: 4, status: 'pending' }]);
    expect(await receivePackage(prod.db, v1, 'k')).toMatchObject({ ok: true });                         // the same version again is accepted as the same package
    expect(await receivePackage(prod.db, { ...v3, checksum: 'x' }, 'k')).toMatchObject({ ok: false });
  });

  it('rolls back to the previous live version in one step (P4)', async () => {
    await liveV1();
    dev.sqlite.prepare("UPDATE academy_courses SET title = 'Contract basics, second edition' WHERE id = 'C1'").run();
    const v2 = await build(2); const r2 = await receivePackage(prod.db, v2, 'k') as any;
    await approvePackage(prod.db, r2.id, { actor: 'satyam@x.com', acknowledged: ackAll(v2) });
    expect(prod.sqlite.prepare("SELECT title FROM academy_courses WHERE id = 'C1'").get()).toMatchObject({ title: 'Contract basics, second edition' });
    expect(await rollbackCourse(prod.db, 'C1', 'satyam@x.com')).toMatchObject({ ok: true, version: 1 });
    expect(prod.sqlite.prepare("SELECT title FROM academy_courses WHERE id = 'C1'").get()).toMatchObject({ title: 'Contract basics' });
    expect(prod.sqlite.prepare("SELECT version, status FROM academy_publish_packages ORDER BY version").all()).toMatchObject([{ version: 1, status: 'live' }, { version: 2, status: 'rolled_back' }]);
    expect((prod.sqlite.prepare("SELECT action FROM academy_publish_log ORDER BY at, rowid").all() as any[]).map(x => x.action)).toEqual(expect.arrayContaining(['received', 'approved', 'rolled_back']));
    expect(await rollbackCourse(prod.db, 'C1', 'x')).toMatchObject({ ok: false, status: 409 });         // nothing earlier than version 1
  });
});

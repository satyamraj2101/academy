// @vitest-environment node
// Captions for videos made before captions were kept: worked out from the saved script and the chapter times, with no render.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshDb } from './helpers/sqliteDb';

const ctx = vi.hoisted(() => ({ admin: null as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { captionsFromScript, splitLines } from '../../functions/api/admin/academy/_captionsFromScript';
import { onRequestPost } from '../../functions/api/admin/academy/video-captions';
import { buildVideoContent } from '../../functions/api/academy/_interactiveVideo';
import { checkPackage } from '../../functions/api/admin/academy/_publishCheck';

const chapters = [{ id: 'intro', start: 0, end: 17.5 }, { id: 'next', start: 17.5, end: 40 }];
const script = { scenes: [{ id: 'intro', narration: 'Manual contract processes are chaotic and expensive. Teams lose track of where each contract is, who has approved it, and when it ends.' }, { id: 'next', narration: 'A single place for every contract changes that.' }] };

describe('cutting narration into caption lines', () => {
  it('cuts at sentence ends, and a long sentence near its middle, each line short enough to read at a glance', () => {
    expect(splitLines('One short sentence. Another one! A third?')).toEqual(['One short sentence.', 'Another one!', 'A third?']);
    const long = 'Teams lose track of where each contract is, who has approved it, and when it ends, which is why a single shared place for every agreement matters so much to a growing company.';
    const lines = splitLines(long);
    expect(lines.length).toBeGreaterThan(1); expect(lines.every(l => l.length <= 110)).toBe(true); expect(lines.join(' ').replace(/\s+/g, ' ')).toBe(long);
    expect(splitLines('')).toEqual([]);
  });
});

describe('timing the lines over the chapters', () => {
  const r = captionsFromScript(script, chapters, 40);
  it('every line sits inside its chapter, in order, without gaps or overlaps, and the words are the script\'s', () => {
    expect(r.matched).toBe(2); expect(r.unmatched).toEqual([]);
    expect(r.captions[0].start).toBe(0); expect(r.captions.at(-1)!.end).toBeLessThanOrEqual(40);
    for (let i = 1; i < r.captions.length; i++) expect(r.captions[i].start).toBeGreaterThanOrEqual(r.captions[i - 1].end - 0.01);
    const intro = r.captions.filter(c => c.end <= 17.5 + 0.01); expect(intro.map(c => c.text).join(' ')).toContain('Manual contract processes are chaotic and expensive.');
    expect(r.captions.at(-1)!.text).toBe('A single place for every contract changes that.');
  });
  it('a longer line gets more time than a short one', () => {
    const c = captionsFromScript({ scenes: [{ id: 'intro', narration: 'Short. This second sentence is a good deal longer than the first one was.' }] }, [{ id: 'intro', start: 0, end: 10 }], 10).captions;
    expect(c[1].end - c[1].start).toBeGreaterThan(c[0].end - c[0].start);
  });
  it('matches by position when the ids differ, and lists a scene it cannot place', () => {
    const byPos = captionsFromScript({ scenes: [{ id: 'a', narration: 'First.' }, { id: 'b', narration: 'Second.' }] }, [{ id: 'x', start: 0, end: 5 }, { id: 'y', start: 5, end: 9 }], 9);
    expect(byPos.matched).toBe(2);
    const lost = captionsFromScript({ scenes: [{ id: 'a', narration: 'First.' }, { id: 'b', narration: 'Second.' }, { id: 'c', narration: 'Third.' }] }, [{ id: 'a', start: 0, end: 5 }], 9);
    expect(lost.unmatched).toEqual(['b', 'c']); expect(lost.captions).toHaveLength(1);
    expect(captionsFromScript(null, chapters, 40).captions).toEqual([]);
  });
});

describe('the endpoint on a real database', () => {
  let h: ReturnType<typeof freshDb>;
  const FILES: Record<string, string> = { 'scripts/a.json': JSON.stringify(script) };
  const bucket = { async get(k: string) { return k in FILES ? { text: async () => FILES[k] } : null; } };
  const video = (extra: any) => JSON.stringify(buildVideoContent({ src: '/api/assets/videos/a.mp4', title: 'V', duration: 40, stations: [], chapters: [{ id: 'intro', title: 'One', start: 0, end: 17.5 }, { id: 'next', title: 'Two', start: 17.5, end: 40 }], checkpoints: [], ...extra }, 'V1').content);
  const call = async (body: unknown) => { ctx.admin = { role: 'admin', email: 'a@x.com', permissions: ['academy'] }; ctx.db = h.db; const r = await onRequestPost({ request: new Request('https://x.test/api', { method: 'POST', body: JSON.stringify(body) }), env: { ASSETS_BUCKET: bucket }, params: {} } as any); return { status: r.status, body: await r.json() as any }; };
  const saved = (id: string) => JSON.parse((h.sqlite.prepare('SELECT content FROM academy_lesson_sections WHERE id = ?').get(id) as any).content);
  beforeEach(() => {
    h = freshDb();
    h.sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, category, created_at, updated_at) VALUES ('C1', 'Course', 'd', 'Beginner', '1w', 'CLM', 'n', 'n');
      INSERT INTO academy_modules (id, course_id, title, sort_order) VALUES ('M1', 'C1', 'One', 1);
      INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order) VALUES ('L1', 'M1', 'With script', 'blocks', 1), ('L2', 'M1', 'No script', 'blocks', 2), ('L3', 'M1', 'Already captioned', 'blocks', 3);`);
    const s = h.sqlite.prepare("INSERT INTO academy_lesson_sections (id, lesson_id, section_type, sort_order, content, is_mandatory, created_at) VALUES (?, ?, 'interactive_video', 1, ?, 1, 'n')");
    s.run('s1', 'L1', video({ scriptSrc: '/api/assets/scripts/a.json' })); s.run('s2', 'L2', video({})); s.run('s3', 'L3', video({ captions: [{ start: 0, end: 2, text: 'Hello' }] }));
  });
  it('a dry run says what would change and changes nothing', async () => {
    const r = await call({ courseId: 'C1' });
    expect(r.body).toMatchObject({ applied: false, wouldFix: 1, noScript: 1 }); expect(r.body.videos.map((v: any) => v.status)).toEqual(['would_fix', 'no_script', 'has_captions']);
    expect(saved('s1').captions).toBeUndefined();
  });
  it('applying gives captions to the video that has a script, leaves the others, and the publish check no longer blocks it', async () => {
    const r = await call({ courseId: 'C1', apply: true });
    expect(r.body).toMatchObject({ applied: true, fixed: 1 }); expect(r.body.videos[0]).toMatchObject({ status: 'fixed' }); expect(r.body.videos[0].cues).toBeGreaterThan(2);
    expect(saved('s1').captions[0]).toMatchObject({ start: 0 }); expect(saved('s2').captions).toBeUndefined(); expect(saved('s3').captions).toHaveLength(1);
    const pkg: any = { course: { title: 'C', description: 'A course about contracts', level: 'Beginner', category: 'CLM', price_usd: 0, has_certification: 1 }, lessons: [{ id: 'L1', title: 'With script', content_body: 'x'.repeat(500) }], blocks: [{ lesson_id: 'L1', section_type: 'interactive_video', content: JSON.stringify(saved('s1')) }], quizzes: [], media: [], assets: [], modules: [] };
    expect(checkPackage(pkg).some(f => f.id === 'no-captions')).toBe(false);
    expect((await call({ courseId: 'C1', apply: true })).body.fixed).toBe(0);                      // a second run changes nothing
  });
});

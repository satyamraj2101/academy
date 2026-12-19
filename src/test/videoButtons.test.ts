// @vitest-environment node
// Timed video buttons (B1 to B8): what a button may be, when it shows, how suggestions are worked out and approved, what the Publish check says, and what happens when a video is replaced.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshDb } from './helpers/sqliteDb';

const ctx = vi.hoisted(() => ({ admin: null as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { buildVideoContent, buttonsAt, checkButtons, cleanButton, cleanButtons, safeLink, MAX_BUTTONS } from '../../functions/api/academy/_interactiveVideo';
import { suggestButtons, linksOf, fingerprintOf } from '../../functions/api/admin/academy/_videoButtons';
import { checkPackage } from '../../functions/api/admin/academy/_publishCheck';
import { onRequestGet, onRequestPost, checkLinks } from '../../functions/api/admin/academy/video-buttons';
import { onRequestPost as replaceVideo } from '../../functions/api/admin/academy/lesson-videos';

const video = (over: any = {}) => ({ src: '/api/assets/videos/v1/final.mp4', title: 'Contracts', duration: 100, stations: [], chapters: [{ id: 'c1', title: 'What a clause is', start: 0, end: 40 }, { id: 'c2', title: 'Practice with an exercise', keyPoint: 'Try it on a real clause', start: 40, end: 100 }], checkpoints: [], ...over });
const link = (over: any = {}) => ({ at: 10, seconds: 8, label: 'Read more', target: { type: 'link', url: 'https://example.com/guide' }, ...over });

describe('what a button may be', () => {
  it('only a public https address is a link: no http, sign-in details, numeric or internal hosts', () => {
    expect(safeLink('https://example.com/a?b=1')).toBe(true);
    for (const u of ['http://example.com', 'https://user:pw@example.com', 'https://127.0.0.1/x', 'https://10.0.0.5', 'https://localhost/x', 'https://printer.local/x', 'https://[::1]/', 'javascript:alert(1)', 'https://exa mple.com', 'https://' + 'a'.repeat(600) + '.com']) expect(safeLink(u), u).toBe(false);
  });
  it('checks the label, the time, how long it stays and the target, and says what to fix', () => {
    expect(cleanButton(link(), 100, 0).button).toMatchObject({ id: 'b1', at: 10, seconds: 8, label: 'Read more' });
    expect(cleanButton(link({ seconds: undefined }), 100, 0).button!.seconds).toBe(8);
    for (const bad of [link({ label: '' }), link({ label: 'x'.repeat(41) }), link({ at: -1 }), link({ at: 'x' }), link({ seconds: 2 }), link({ seconds: 31 }), link({ target: { type: 'link', url: 'http://x.com' } }), link({ target: { type: 'download', url: 'https://x.com/a.pdf' } }), link({ target: { type: 'download', url: '/api/assets/../secret' } }), link({ target: { type: 'section', anchor: 'has space' } }), link({ target: { type: 'quiz' } }), link({ target: { type: 'nope' } }), link({ target: undefined })]) expect(cleanButton(bad, 100, 0).error, JSON.stringify(bad.target)).toBeTruthy();
    expect(cleanButton(link({ target: { type: 'download', url: '/api/assets/uploads/handout.pdf' } }), 100, 0).button!.target).toEqual({ type: 'download', url: '/api/assets/uploads/handout.pdf' });
    expect(cleanButton(link({ target: { type: 'enroll' } }), 100, 0).button!.target).toEqual({ type: 'enroll' });
  });
  it('a button at or after the end is kept but marked late (B8); the list is in time order, limited, with unique ids', () => {
    expect(cleanButton(link({ at: 100 }), 100, 0).button!.late).toBe(true); expect(cleanButton(link({ at: 99 }), 100, 0).button!.late).toBeUndefined();
    const r = cleanButtons([link({ at: 50, id: 'x' }), link({ at: 5, id: 'x' })], 100);
    expect(r.buttons!.map(b => b.at)).toEqual([5, 50]); expect(new Set(r.buttons!.map(b => b.id)).size).toBe(2);
    expect(cleanButtons(Array.from({ length: MAX_BUTTONS + 1 }, () => link()), 100).error).toMatch(/at most/);
    expect(cleanButtons('x', 100).error).toBeTruthy(); expect(cleanButtons(undefined, 100)).toEqual({ buttons: [] });
  });
  it('buildVideoContent stores valid buttons with the video and refuses a bad one', () => {
    const ok = buildVideoContent(video({ buttons: [link()] }), 'v1');
    expect(ok.content!.buttons).toHaveLength(1);
    expect(buildVideoContent(video(), 'v1').content!.buttons).toBeUndefined();
    expect(buildVideoContent(video({ buttons: [link({ target: { type: 'link', url: 'ftp://x' } })] }), 'v1').error).toMatch(/https/);
  });
});

describe('when a button shows (B2, B6)', () => {
  const list = cleanButtons([link({ id: 'a', at: 10, seconds: 5 }), { at: 12, label: 'Enroll', target: { type: 'enroll' }, id: 'e' }], 100).buttons!;
  it('from its time for the seconds it was given, and not before or after', () => {
    expect(buttonsAt(list, 9.9, false)).toHaveLength(0);
    expect(buttonsAt(list, 10, false).map(b => b.id)).toEqual(['a']);
    expect(buttonsAt(list, 14.9, true).map(b => b.id)).toEqual(['a']);
    expect(buttonsAt(list, 15, true)).toHaveLength(0);
  });
  it('the enroll button is shown only to someone who has not enrolled', () => {
    expect(buttonsAt(list, 13, false).map(b => b.id)).toEqual(['a', 'e']);
    expect(buttonsAt(list, 13, true).map(b => b.id)).toEqual(['a']);
  });
});

describe('suggestions from the chapters (B4): no AI model, only what the lesson holds', () => {
  const facts = { isPreview: false, quizzes: [{ id: 'Q1', title: 'Quiz' }], exercises: [{ id: 'E1', title: '' }], assignments: [], downloads: [] as string[] };
  const v = buildVideoContent(video(), 'v1').content!;
  it('an exercise chapter offers the exercise, and the lesson\'s quiz is offered near the end', () => {
    const s = suggestButtons(v, facts);
    expect(s.find(x => x.label === 'Open the exercise')).toMatchObject({ target: { type: 'section', anchor: 'ex-E1' }, at: 42 });
    expect(s.find(x => x.label === 'Take the quiz')).toMatchObject({ target: { type: 'quiz', quizId: 'Q1' }, at: 85 });
    expect(s.every(x => x.reason.length > 10)).toBe(true);
  });
  it('points only at what exists, adds enroll only on a preview, skips what is already a button, and never exceeds the video', () => {
    expect(suggestButtons(v, { ...facts, quizzes: [], exercises: [] })).toEqual([]);
    expect(suggestButtons(v, { ...facts, isPreview: true }).some(x => x.target.type === 'enroll')).toBe(true);
    expect(suggestButtons(v, facts).some(x => x.target.type === 'enroll')).toBe(false);
    const withQuiz = { ...v, buttons: cleanButtons([{ at: 80, label: 'Quiz', target: { type: 'quiz', quizId: 'Q1' } }], 100).buttons! };
    expect(suggestButtons(withQuiz, facts).some(x => x.target.type === 'quiz')).toBe(false);
    expect(suggestButtons({ ...v, duration: 5 }, facts).every(x => x.at <= 1)).toBe(true);
    expect(fingerprintOf({ at: 41, target: { type: 'quiz', quizId: 'Q1' } })).toBe(fingerprintOf({ at: 42, target: { type: 'quiz', quizId: 'Q1' } }));
  });
});

describe('the Publish check (B5, B7, B8)', () => {
  const v = (buttons: any[]) => buildVideoContent(video({ buttons }), 'v1').content!;
  const ctx2 = { mediaKeys: new Set(['uploads/handout.pdf']), quizIds: new Set(['Q1']), anchors: new Set(['ex-E1']), isPreview: false };
  it('flags a button after the video, a file that does not travel, a quiz or part that is not there, and an enroll button nobody will see', () => {
    const probs = checkButtons(v([{ at: 120, label: 'Late', target: { type: 'quiz', quizId: 'Q1' } }, { at: 5, label: 'File', target: { type: 'download', url: '/api/assets/uploads/other.pdf' } }, { at: 6, label: 'Quiz', target: { type: 'quiz', quizId: 'Q9' } }, { at: 7, label: 'Part', target: { type: 'section', anchor: 'ex-nope' } }, { at: 8, label: 'Join', target: { type: 'enroll' } }]), ctx2);
    expect(probs.map(p => p.id).sort()).toEqual(['download', 'enroll', 'late', 'quiz', 'section']);
    expect(probs.find(p => p.id === 'enroll')!.level).toBe('warn'); expect(probs.filter(p => p.level === 'block')).toHaveLength(4);
  });
  it('passes buttons that all lead somewhere real', () => {
    expect(checkButtons(v([{ at: 5, label: 'File', target: { type: 'download', url: '/api/assets/uploads/handout.pdf' } }, { at: 6, label: 'Quiz', target: { type: 'quiz', quizId: 'Q1' } }, { at: 7, label: 'Ex', target: { type: 'section', anchor: 'ex-E1' } }, { at: 8, label: 'Read', target: { type: 'link', url: 'https://example.com' } }]), ctx2)).toEqual([]);
    expect(checkButtons(v([{ at: 8, label: 'Join', target: { type: 'enroll' } }]), { ...ctx2, isPreview: true })).toEqual([]);
  });
  it('the course check reports button problems with the lesson named', () => {
    const content = JSON.stringify(v([{ at: 150, label: 'Late', target: { type: 'link', url: 'https://example.com' } }]));
    const pkg: any = { course: { title: 'C', description: 'A course about contracts', level: 'Beginner', category: 'CLM', price_usd: 0, has_certification: 1 }, lessons: [{ id: 'L1', title: 'Intro', content_body: 'x'.repeat(500), is_preview: 0 }], blocks: [{ lesson_id: 'L1', section_type: 'interactive_video', content }], quizzes: [], media: [], assets: [], modules: [] };
    const f = checkPackage(pkg).find(x => x.id === 'buttons-block');
    expect(f).toMatchObject({ level: 'block', lessons: ['Intro'] }); expect(f!.text).toMatch(/after the end of the video/);
  });
  it('finds the outside addresses of a course once each, and opens them, saying which are broken', async () => {
    const vs = [v([{ at: 1, label: 'A', target: { type: 'link', url: 'https://example.com/a' } }, { at: 2, label: 'B', target: { type: 'link', url: 'https://example.com/b' } }]), v([{ at: 1, label: 'A again', target: { type: 'link', url: 'https://example.com/a' } }])];
    expect(linksOf(vs)).toEqual(['https://example.com/a', 'https://example.com/b']);
    const calls: string[] = [];
    const f = (async (u: any, init: any) => { calls.push(`${init.method} ${u}`); if (String(u).endsWith('/b')) return new Response('', { status: 404 }); if (init.method === 'HEAD' && String(u).endsWith('/a')) return new Response('', { status: 405 }); return new Response('', { status: 200 }); }) as any;
    const r = await checkLinks(['https://example.com/a', 'https://example.com/b', 'http://insecure.example.com', 'https://127.0.0.1/x'], f);
    expect(r.map(x => [x.url, x.ok])).toEqual([['https://example.com/a', true], ['https://example.com/b', false], ['http://insecure.example.com', false], ['https://127.0.0.1/x', false]]);
    expect(r[1].note).toMatch(/not found/); expect(calls).toContain('GET https://example.com/a');                   // a site that refuses HEAD is asked with a small GET
    expect(calls.some(c => c.includes('127.0.0.1') || c.includes('insecure'))).toBe(false);                          // unsafe addresses are never opened
    const down = await checkLinks(['https://example.com/x'], (async () => { const e: any = new Error('t'); e.name = 'TimeoutError'; throw e; }) as any);
    expect(down[0].note).toMatch(/did not answer/);
  });
});

describe('the endpoint on a real database', () => {
  let h: ReturnType<typeof freshDb>;
  const PERSON = { role: 'admin', email: 'aditya@x.com', permissions: ['academy'] }, SERVICE = { role: 'service', email: 'runner', permissions: ['academy'] };
  const content = (extra: any = {}) => JSON.stringify(buildVideoContent(video(extra), 'V1').content);
  const call = async (fn: any, who: any, o: { url?: string; body?: unknown; headers?: Record<string, string> } = {}) => {
    ctx.admin = who; ctx.db = h.db;
    const r = await fn({ request: new Request(o.url || 'https://x.test/api', { method: o.body === undefined ? 'GET' : 'POST', headers: o.headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) }), env: {}, params: {} });
    return { status: r.status, body: await r.json() as any };
  };
  const saved = () => JSON.parse((h.sqlite.prepare("SELECT content FROM academy_lesson_sections WHERE id = 's1'").get() as any).content);
  beforeEach(() => {
    h = freshDb();
    h.sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, category, created_at, updated_at) VALUES ('C1', 'Course', 'd', 'Beginner', '1w', 'CLM', 'n', 'n');
      INSERT INTO academy_modules (id, course_id, title, sort_order) VALUES ('M1', 'C1', 'Risk', 1);
      INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_published, is_preview) VALUES ('L1', 'M1', 'Indemnity', 'blocks', 1, 1, 1);`);
    h.sqlite.prepare("INSERT INTO academy_lesson_sections (id, lesson_id, section_type, sort_order, content, is_mandatory, created_at) VALUES ('s1', 'L1', 'interactive_video', 1, ?, 1, 'n'), ('s2', 'L1', 'exercise', 2, '{\"exerciseId\":\"E1\"}', 0, 'n')").run(content());
  });

  it('a person places and removes buttons; they are checked and saved with the video', async () => {
    const r = await call(onRequestPost, PERSON, { body: { action: 'set', lessonId: 'L1', videoId: 'V1', buttons: [link()] } });
    expect(r.status).toBe(200); expect(saved().buttons).toHaveLength(1);
    expect((await call(onRequestPost, PERSON, { body: { action: 'set', lessonId: 'L1', videoId: 'V1', buttons: [link({ target: { type: 'link', url: 'http://bad.example.com' } })] } })).status).toBe(400);
    expect(saved().buttons).toHaveLength(1);
    await call(onRequestPost, PERSON, { body: { action: 'set', lessonId: 'L1', videoId: 'V1', buttons: [] } });
    expect(saved().buttons).toBeUndefined();
    const view = await call(onRequestGet, PERSON, { url: 'https://x.test/api?lessonId=L1' });
    expect(view.body.videos[0]).toMatchObject({ videoId: 'V1', duration: 100 }); expect(view.body.facts.exercises).toEqual([{ id: 'E1', title: '' }]);
  });

  it('an outside AI can only offer buttons: they wait as suggestions, nothing changes for learners, and it cannot approve them', async () => {
    for (const [who, headers] of [[SERVICE, {}], [PERSON, { 'X-Acting-As': 'aditya@x.com' }]] as const) {
      const r = await call(onRequestPost, who, { headers, body: { action: 'set', lessonId: 'L1', videoId: 'V1', buttons: [link({ at: 20 })], reason: 'The handout helps here' } });
      expect(r.status).toBe(202); expect(r.body).toMatchObject({ waiting_for_approval: true });
    }
    expect(saved().buttons).toBeUndefined();
    const pending = (await call(onRequestGet, PERSON, { url: 'https://x.test/api?lessonId=L1' })).body.videos[0].suggestions;
    expect(pending).toHaveLength(1);                                                                   // the same suggestion twice is kept once
    expect(pending[0]).toMatchObject({ reason: 'The handout helps here', source: 'connector' });
    expect((await call(onRequestPost, SERVICE, { body: { action: 'decide', id: pending[0].id, approve: true } })).status).toBe(403);
    expect((await call(onRequestPost, PERSON, { headers: { 'X-Acting-As': 'aditya@x.com' }, body: { action: 'decide', id: pending[0].id, approve: true } })).status).toBe(403);
    expect(saved().buttons).toBeUndefined();
    const ok = await call(onRequestPost, PERSON, { body: { action: 'decide', id: pending[0].id, approve: true } });
    expect(ok.status).toBe(200); expect(saved().buttons).toHaveLength(1); expect(saved().buttons[0]).toMatchObject({ label: 'Read more', at: 20 });
    expect((await call(onRequestPost, PERSON, { body: { action: 'decide', id: pending[0].id, approve: true } })).status).toBe(404);          // already decided
  });

  it('suggestions made from the chapters wait for approval; a dismissed one is not stacked again; the preview lesson gets an enroll suggestion', async () => {
    const s = await call(onRequestPost, PERSON, { body: { action: 'suggest', lessonId: 'L1', videoId: 'V1' } });
    const sug = s.body.videos[0].suggestions;
    expect(sug.map((x: any) => x.button.label).sort()).toEqual(['Enroll in the full course', 'Open the exercise']);
    expect(saved().buttons).toBeUndefined();
    await call(onRequestPost, PERSON, { body: { action: 'decide', id: sug.find((x: any) => x.button.label === 'Open the exercise').id, approve: false } });
    const again = await call(onRequestPost, PERSON, { body: { action: 'suggest', lessonId: 'L1', videoId: 'V1' } });
    expect(again.body.videos[0].suggestions.map((x: any) => x.button.label)).toEqual(['Enroll in the full course']);
    expect(again.body.note).toMatch(/Nothing new/);
  });

  it('a replacing video whose id is not in the lesson is published as the lesson\'s current video, with a warning, never refused (a finished render must not be thrown away)', async () => {
    ctx.admin = SERVICE; ctx.db = h.db;
    const post = (replaceVideoId: string | undefined, v: any = {}) => replaceVideo({ request: new Request('https://x.test/api', { method: 'POST', body: JSON.stringify({ lessonId: 'L1', ...(replaceVideoId ? { replaceVideoId } : {}), video: video({ title: 'Rendered on 12-19', ...v }) }) }), env: {}, params: {} } as any);
    const rows = () => (h.sqlite.prepare("SELECT id, content FROM academy_lesson_sections WHERE lesson_id = 'L1' AND section_type = 'interactive_video' ORDER BY sort_order").all() as any[]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      // a stale id: the lesson has one video, the new one takes its place (same section), and the answer says so
      let r = await post('video-that-was-swapped-since');
      let body = await r.json() as any;
      expect(r.status).toBe(201);
      expect(body.warning).toMatch(/was not found in this lesson.*current video/);
      expect(body.sectionId).toBe('s1'); expect(rows()).toHaveLength(1); expect(saved().title).toBe('Rendered on 12-19'); expect(saved().videoId).toBe(body.videoId);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('lesson=L1'));
      // the buttons of the video it took the place of are kept
      h.sqlite.prepare("UPDATE academy_lesson_sections SET content = ? WHERE id = 's1'").run(content({ buttons: [link({ at: 20, label: 'Kept' })] }));
      r = await post('another-stale-id');
      expect(r.status).toBe(201); expect(saved().buttons.map((b: any) => b.label)).toEqual(['Kept']);
      // a lesson with two video blocks: the last one is the current one
      h.sqlite.prepare("INSERT INTO academy_lesson_sections (id, lesson_id, section_type, sort_order, content, is_mandatory, created_at) VALUES ('s3', 'L1', 'interactive_video', 3, ?, 1, 'n')").run(content({ title: 'Newest' }));
      r = await post('stale-again'); body = await r.json() as any;
      expect(body.sectionId).toBe('s3'); expect(rows().map(x => x.id)).toEqual(['s1', 's3']);
      // the exact id still works as before, with no warning
      const exact = rows()[0]; const exactId = JSON.parse(exact.content).videoId;
      r = await post(exactId); body = await r.json() as any;
      expect(body.sectionId).toBe('s1'); expect(body.warning).toBeUndefined();
      // a lesson with no video at all: the new one is added
      h.sqlite.prepare("DELETE FROM academy_lesson_sections WHERE section_type = 'interactive_video'").run();
      r = await post('gone'); body = await r.json() as any;
      expect(r.status).toBe(201); expect(body.warning).toMatch(/lesson has no video/); expect(rows()).toHaveLength(1);
    } finally { warn.mockRestore(); }
  });

  it('replacing a video keeps its buttons, and any that now sit after a shorter video are marked late so Publish stops (B8)', async () => {
    await call(onRequestPost, PERSON, { body: { action: 'set', lessonId: 'L1', videoId: 'V1', buttons: [link({ at: 30 }), link({ at: 90, label: 'Near the end' })] } });
    ctx.admin = PERSON; ctx.db = h.db;
    const r = await replaceVideo({ request: new Request('https://x.test/api', { method: 'POST', body: JSON.stringify({ lessonId: 'L1', replaceVideoId: 'V1', video: video({ duration: 60, chapters: [{ id: 'c1', title: 'One', start: 0, end: 60 }] }) }) }), env: {}, params: {} } as any);
    expect(r.status).toBe(201);
    const b = saved().buttons;
    expect(b.map((x: any) => [x.at, !!x.late])).toEqual([[30, false], [90, true]]);
    expect(checkButtons(saved(), { mediaKeys: new Set(), quizIds: new Set(), anchors: new Set(), isPreview: false }).map(p => p.id)).toEqual(['late']);
    // new buttons sent with the replacement win over the old ones
    ctx.db = h.db;
    const sectionVid = saved().videoId;
    await replaceVideo({ request: new Request('https://x.test/api', { method: 'POST', body: JSON.stringify({ lessonId: 'L1', replaceVideoId: sectionVid, video: video({ buttons: [link({ at: 3, label: 'Fresh' })] }) }) }), env: {}, params: {} } as any);
    expect(saved().buttons.map((x: any) => x.label)).toEqual(['Fresh']);
  });
});

// @vitest-environment node
// Ask Soomy on a real database with the model mocked: retrieval and citations, the not-covered reply, the graded-attempt rule, the KV cap,
// the answer cache, hint-then-answer, the streamed events, the script never leaving the server, and the private thumbs. No real model is ever called.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SignJWT } from 'jose';
import { freshDb } from './helpers/sqliteDb';
import { onRequestPost as ask, onRequestGet as history } from '../../functions/api/academy/ai/tutor';
import { onRequestPost as rate } from '../../functions/api/academy/ai/tutor-feedback';
import { onRequestPost as oldAsk } from '../../functions/api/academy/ai/ask';
import { providers, streamTutor, sseData, geminiText, groqText, workersText, TutorUnavailable } from '../../functions/api/academy/ai/_tutorModels';
import { readSoomyStream } from '../lib/soomyStream';

const SECRET = 'a-long-test-secret-for-the-academy-login';
const SCRIPT_LINE = 'the renewal notice must be sent ninety days before the contract end date so nobody is caught out by an automatic extension';
let h: ReturnType<typeof freshDb>;
let calls: { url: string; body: any }[] = [];
let reply: (url: string) => Response;

const token = (sub: string) => new SignJWT({ email: `${sub}@x.com`, role: 'student' }).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).setExpirationTime('2h').sign(new TextEncoder().encode(SECRET));
const geminiStream = (...parts: string[]) => new Response(parts.map(t => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] })}\n\n`).join(''), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
const kv = () => { const m = new Map<string, string>(); return { m, get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => { m.set(k, v); } } as any; };
const envOf = (over: Record<string, unknown> = {}) => ({ DB: h.db, ACADEMY_JWT_SECRET: SECRET, GEMINI_API_KEY: 'test-not-a-key', ...over });
async function post(body: unknown, user = 'U1', env: any = envOf(), fn: any = ask) {
  const r = await fn({ request: new Request('https://x.test/api/academy/ai/tutor', { method: 'POST', headers: { Cookie: `academy_token=${await token(user)}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env, params: {}, waitUntil: () => {} });
  const text = await r.text();
  const events = r.headers.get('Content-Type')?.includes('event-stream') ? text.split('\n\n').filter(Boolean).map(f => JSON.parse(f.replace(/^data: /, ''))) : [];
  return { status: r.status, text, events, json: events.length ? null : (() => { try { return JSON.parse(text); } catch { return null; } })() };
}
const answerOf = (ev: any[]) => ev.filter(e => e.type === 'delta').map(e => e.t).join('');
const q = (question: string, extra: object = {}) => ({ lessonId: 'L1', question, ...extra });

beforeEach(() => {
  h = freshDb(); calls = [];
  reply = () => geminiStream('Think about ', 'what the notice protects.');
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => { calls.push({ url: String(url), body: JSON.parse(init?.body || '{}') }); return reply(String(url)); }));
  h.sqlite.exec(`
    INSERT INTO academy_courses (id, title, description, level, duration, category, price_usd, price_inr, status, created_at, updated_at) VALUES ('C1', 'Contracts', 'd', 'Beginner', '4w', 'CLM', 0, 0, 'published', 'n', 'n');
    INSERT INTO academy_modules (id, course_id, title, sort_order, is_published) VALUES ('M1', 'C1', 'One', 1, 1);
    INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_published, is_preview) VALUES ('L1', 'M1', 'Renewals', 'blocks', 1, 1, 0), ('L2', 'M1', 'Termination', 'blocks', 2, 1, 0);
    INSERT INTO academy_users (id, email, password_hash, full_name, created_at, updated_at) VALUES ('U1', 'u1@x.com', 'x', 'U One', 'n', 'n'), ('U2', 'u2@x.com', 'x', 'U Two', 'n', 'n'), ('U3', 'u3@x.com', 'x', 'U Three', 'n', 'n');
    INSERT INTO academy_enrollments (id, user_id, course_id, enrolled_at, status) VALUES ('E1', 'U1', 'C1', 'n', 'active'), ('E2', 'U2', 'C1', 'n', 'active');
    INSERT INTO academy_quizzes (id, course_id, title) VALUES ('Q1', 'C1', 'Final quiz');`);
  const sec = h.sqlite.prepare('INSERT INTO academy_lesson_sections (id, lesson_id, section_type, sort_order, content, is_mandatory, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)');
  sec.run('s1', 'L1', 'markdown', 1, '## Renewal notice\nA renewal notice tells the other side that the contract will renew or end. Send the renewal notice before the deadline in the clause.\n\n## Auto renewal\nAn auto renewal clause extends the contract by itself unless someone cancels.', 'n');
  sec.run('s2', 'L2', 'markdown', 1, '## Termination for cause\nTermination for cause ends the contract when a party breaks a material term and does not fix it within the cure period.', 'n');
  h.sqlite.prepare('INSERT INTO academy_video_drafts (id, course_id, lesson_id, version, status, script, created_at) VALUES (?, ?, ?, 1, ?, ?, ?)').run('D1', 'C1', 'L1', 'published', JSON.stringify({ scenes: [{ id: 'sc1', title: 'Why timing matters', narration: SCRIPT_LINE }] }), 'n');
});
afterEach(() => vi.unstubAllGlobals());

describe('answers and citations', () => {
  it('answers from the current lesson, streams it, cites the section by name, and saves both messages', async () => {
    const r = await post(q('What is a renewal notice?'));
    expect(r.status).toBe(200);
    expect(r.events.map(e => e.type)).toEqual(['meta', 'delta', 'done']);        // the lesson's video narration was used, so the reply is held and checked, then sent whole
    expect(answerOf(r.events)).toBe('Think about what the notice protects.');
    const meta = r.events[0];
    expect(meta.level).toBe('hint');
    expect(meta.sources[0]).toMatchObject({ lessonId: 'L1', lessonTitle: 'Renewals', heading: 'Renewal notice', kind: 'text' });
    expect(meta.sources.every((s: any) => s.lessonId === 'L1')).toBe(true);       // the lesson covers it, so the course is not searched
    const rows = h.sqlite.prepare('SELECT role, level FROM academy_tutor_messages ORDER BY created_at').all();
    expect(rows).toEqual([{ role: 'user', level: 'hint' }, { role: 'assistant', level: 'hint' }]);
    expect(r.events.at(-1).messageId).toBeTruthy();
  });
  it('streams chunk by chunk when no video narration was used', async () => {
    const r = await post(q('When does termination for cause apply with a cure period?'));
    expect(r.events.map(e => e.type)).toEqual(['meta', 'delta', 'delta', 'done']);
  });
  it('falls back to the rest of the course when the lesson does not cover the question', async () => {
    const r = await post(q('When does termination for cause apply?'));
    expect(r.events[0].sources.map((s: any) => s.lessonId)).toContain('L2');
    expect(calls).toHaveLength(1);
  });
  it('says the topic is not covered, with no model call and no use of the daily count', async () => {
    const k = kv();
    const r = await post(q('How do I bake sourdough bread?'), 'U1', envOf({ ENQUIRY_KV: k }));
    expect(r.events[0]).toMatchObject({ type: 'meta', level: 'not_covered', sources: [] });
    expect(answerOf(r.events)).toMatch(/isn't covered in this course/);
    expect(calls).toHaveLength(0); expect([...k.m.keys()].filter(x => x.startsWith('soomy:'))).toEqual([]);
  });
  it('follows the ladder: a hint first, the full answer when the same question comes again or the student says so', async () => {
    reply = () => geminiStream('A hint.');
    expect((await post(q('What is an auto renewal clause?'))).events[0].level).toBe('hint');
    expect(calls[0].body.systemInstruction.parts[0].text).toMatch(/Do not give the full answer yet/);
    expect((await post(q('What is an auto renewal clause?'))).events[0].level).toBe('answer');
    expect(calls[1].body.systemInstruction.parts[0].text).toMatch(/asked for the answer/);
    expect((await post(q('just tell me what a renewal notice is'), 'U2')).events[0].level).toBe('answer');
  });
  it('uses the selected text as part of the question', async () => {
    await post(q('Explain this', { selection: 'auto renewal clause extends the contract' }));
    expect(calls[0].body.contents.at(-1).parts[0].text).toContain('auto renewal clause extends');
  });
});

describe('the video script stays on the server', () => {
  it('lets the model see the narration, but the student only gets a section name, and a verbatim recital is replaced', async () => {
    reply = () => geminiStream('As the video says: ', SCRIPT_LINE);
    const r = await post(q('When must the renewal notice be sent before the end date?'));
    expect(calls[0].body.systemInstruction.parts[0].text).toContain('ninety days before the contract end date');
    expect(calls[0].body.systemInstruction.parts[0].text).toMatch(/\(video narration\)/);
    expect(r.text).not.toContain('ninety days before the contract end date so nobody');       // not in the sources, not in what is kept
    expect(answerOf(r.events)).toMatch(/rather not recite/);
    const saved = h.sqlite.prepare("SELECT content FROM academy_tutor_messages WHERE role = 'assistant'").get() as any;
    expect(saved.content).not.toContain('ninety days');
    const meta = r.events[0];
    expect(JSON.stringify(meta.sources)).not.toContain('nobody is caught out');
  });
  it('does not touch the script for a student who is only on a free preview', async () => {
    h.sqlite.exec("UPDATE academy_lessons SET is_preview = 1 WHERE id = 'L1'");
    const r = await post(q('When must the renewal notice be sent?'), 'U3');
    expect(r.status).toBe(200);
    expect(calls[0].body.systemInstruction.parts[0].text).not.toContain('Termination for cause');   // only the current lesson is read
  });
});

describe('who may ask, and the graded-attempt rule', () => {
  it('refuses a student who is not enrolled and a lesson that does not exist', async () => {
    expect((await post(q('renewal notice'), 'U3')).status).toBe(403);
    expect((await post({ lessonId: 'NOPE', question: 'x' })).status).toBe(404);
    expect((await post({ lessonId: 'L1', question: '  ' })).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
  it('declines while a graded quiz of the course is open: no model call, nothing saved, whatever the client sends', async () => {
    h.sqlite.prepare("INSERT INTO academy_quiz_sessions (id, user_id, quiz_id, started_at, expires_at, status) VALUES ('S1', 'U1', 'Q1', ?, ?, 'in_progress')").run(new Date().toISOString(), new Date(Date.now() + 600_000).toISOString());
    const r = await post(q('What is a renewal notice?', { quizActive: false, notInQuiz: true }));
    expect(r.events[0]).toMatchObject({ level: 'declined' });
    expect(answerOf(r.events)).toMatch(/graded quiz/);
    expect(calls).toHaveLength(0);
    expect(h.sqlite.prepare('SELECT COUNT(*) AS n FROM academy_tutor_messages').get()).toEqual({ n: 0 });
    expect((await post(q('What is a renewal notice?'), 'U2')).events[0].level).toBe('hint');       // another student is not affected
  });
  it('answers again once the attempt is finished, abandoned or past its time', async () => {
    const ins = h.sqlite.prepare('INSERT INTO academy_quiz_sessions (id, user_id, quiz_id, started_at, expires_at, status) VALUES (?, ?, ?, ?, ?, ?)');
    ins.run('S1', 'U1', 'Q1', new Date().toISOString(), null, 'completed');
    ins.run('S2', 'U1', 'Q1', new Date().toISOString(), null, 'abandoned');
    ins.run('S3', 'U1', 'Q1', new Date(Date.now() - 7200_000).toISOString(), new Date(Date.now() - 3600_000).toISOString(), 'in_progress');
    expect((await post(q('What is a renewal notice?'))).events[0].level).toBe('hint');
  });
});

describe('the daily cap and the cache', () => {
  it('stops at the cap with a friendly 429, counts per student per day, and honours SOOMY_DAILY_CAP', async () => {
    const k = kv(); const env = envOf({ ENQUIRY_KV: k, SOOMY_DAILY_CAP: '2' });
    expect((await post(q('renewal notice one'), 'U1', env)).status).toBe(200);
    expect((await post(q('renewal notice two'), 'U1', env)).status).toBe(200);
    const third = await post(q('renewal notice three'), 'U1', env);
    expect(third.status).toBe(429); expect(third.json.code).toBe('cap'); expect(third.json.error).toMatch(/today's 2 questions/);
    expect((await post(q('renewal notice three'), 'U2', env)).status).toBe(200);       // another student has their own count
    expect([...k.m.keys()].some(x => /^soomy:cap:U1:\d{4}-\d{2}-\d{2}$/.test(x))).toBe(true);
    expect(calls).toHaveLength(3);
  });
  it('defaults to 30 and counts from saved questions when no KV is bound', async () => {
    const ins = h.sqlite.prepare("INSERT INTO academy_tutor_messages (id, user_id, course_id, lesson_id, role, content, level, created_at) VALUES (?, 'U1', 'C1', 'L1', 'user', 'x', 'hint', ?)");
    for (let i = 0; i < 30; i++) ins.run(`m${i}`, new Date().toISOString());
    const r = await post(q('renewal notice'));
    expect(r.status).toBe(429); expect(r.json.error).toMatch(/30 questions/);
  });
  it('serves an identical question from the cache with no model call and no use of the cap', async () => {
    const k = kv(); const env = envOf({ ENQUIRY_KV: k });
    const first = await post(q('What is an auto renewal clause?'), 'U1', env);
    const second = await post(q('what is an AUTO renewal clause'), 'U2', env);
    expect(calls).toHaveLength(1);
    expect(second.events[0]).toMatchObject({ cached: true, level: 'hint' });
    expect(answerOf(second.events)).toBe(answerOf(first.events));
    expect(k.m.has('soomy:cap:U2:' + new Date().toISOString().slice(0, 10))).toBe(false);
  });
  it('does not reuse a cached answer after the lesson text changes', async () => {
    await post(q('What is an auto renewal clause?'));
    h.sqlite.exec("UPDATE academy_lesson_sections SET content = content || ' It often needs 30 days notice to stop.' WHERE id = 's1'");
    await post(q('What is an auto renewal clause?'), 'U2');
    expect(calls).toHaveLength(2);
  });
});

describe('free provider limits, and the paid switch', () => {
  it('hands over to Groq when Gemini is rate limited, and says so kindly when every provider is', async () => {
    reply = (url) => url.includes('googleapis') ? new Response('{}', { status: 429 }) : new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: 'From Groq.' } }] })}\n\ndata: [DONE]\n\n`);
    const r = await post(q('renewal notice'), 'U1', envOf({ GROQ_API_KEY: 'g' }));
    expect(answerOf(r.events)).toBe('From Groq.'); expect(calls.map(c => new URL(c.url).host)).toEqual(['generativelanguage.googleapis.com', 'api.groq.com']);
    reply = () => new Response('{}', { status: 429 });
    const busy = await post(q('renewal notice again please'), 'U2', envOf({ GROQ_API_KEY: 'g' }));
    expect(busy.status).toBe(503); expect(busy.json.code).toBe('busy'); expect(busy.json.error).toMatch(/limit/);
    expect(h.sqlite.prepare("SELECT COUNT(*) AS n FROM academy_tutor_messages WHERE user_id = 'U2'").get()).toEqual({ n: 0 });
  });
  it('is offline, not busy, when no provider is connected; the chain is free models only and a paid one needs AI_ALLOW_PAID', async () => {
    const r = await post(q('renewal notice'), 'U1', envOf({ GEMINI_API_KEY: undefined }));
    expect(r.status).toBe(503); expect(r.json.code).toBe('offline');
    const all = providers({ GEMINI_API_KEY: 'a', GROQ_API_KEY: 'b', AI: { run: async () => null } }, []);
    expect(all.map(p => p.free)).toEqual([true, true, true]);
    expect(all.map(p => p.name)).toEqual(['gemini-3.5-flash-lite', 'llama-3.3-70b-versatile', '@cf/meta/llama-3.3-70b-instruct-fp8-fast']);
  });
  it('uses Workers AI last, streaming its own event format', async () => {
    reply = () => new Response('{}', { status: 503 });
    const stream = new Response(`data: {"response":"Hel"}\n\ndata: {"response":"lo"}\n\ndata: [DONE]\n\n`).body;
    const r = await post(q('renewal notice'), 'U1', envOf({ AI: { run: async () => stream } }));
    expect(answerOf(r.events)).toBe('Hello');
  });
});

describe('streaming parsers', () => {
  const body = (s: string, cut = 7) => new ReadableStream<Uint8Array>({ start(c) { const b = new TextEncoder().encode(s); for (let i = 0; i < b.length; i += cut) c.enqueue(b.slice(i, i + cut)); c.close(); } });
  it('reads provider events split across chunks, in all three formats', async () => {
    const out: string[] = [];
    for await (const d of sseData(body('data: {"a":1}\n\ndata: {"b":\r\ndata: 2}\n\n: ping\n\ndata: [DONE]\n\n'))) out.push(d);
    expect(out).toEqual(['{"a":1}', '{"b":\n2}', '[DONE]']);
    expect(geminiText({ candidates: [{ content: { parts: [{ text: 'a' }, { text: 'b' }] } }] })).toBe('ab');
    expect(groqText({ choices: [{ delta: { content: 'x' } }] })).toBe('x'); expect(groqText({ choices: [{ delta: {} }] })).toBe('');
    expect(workersText({ response: 'y' })).toBe('y'); expect(workersText({})).toBe('');
  });
  it('the browser reader turns our event stream into events, skipping broken frames', async () => {
    const s = 'data: {"type":"meta","sources":[],"level":"hint","cached":false}\n\ndata: not json\n\ndata: {"type":"delta","t":"Hi"}\n\ndata: {"type":"done","messageId":"m1"}\n\n';
    const ev = []; for await (const e of readSoomyStream(body(s, 5))) ev.push(e);
    expect(ev.map(e => e.type)).toEqual(['meta', 'delta', 'done']);
  });
  it('does not hand over to another provider once words have gone out', async () => {
    reply = () => new Response(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Part' }] } }] })}\n\ndata: {broken`);
    const got: string[] = [];
    for await (const c of streamTutor({ GEMINI_API_KEY: 'a', GROQ_API_KEY: 'b' }, [{ role: 'system', content: 's' }, { role: 'user', content: 'q' }])) got.push(c.text);
    expect(got).toEqual(['Part']); expect(calls).toHaveLength(1);
    await expect((async () => { for await (const _ of streamTutor({}, [])) { /* none */ } })()).rejects.toBeInstanceOf(TutorUnavailable);
  });
});

describe('history, 30 days, and the private thumbs', () => {
  it('returns only this student\'s last 30 days for the lesson, with the day count', async () => {
    await post(q('What is a renewal notice?'));
    h.sqlite.prepare("INSERT INTO academy_tutor_messages (id, user_id, course_id, lesson_id, role, content, level, created_at) VALUES ('old', 'U1', 'C1', 'L1', 'user', 'ancient', 'hint', ?)").run(new Date(Date.now() - 40 * 86_400_000).toISOString());
    const call = (user: string) => history({ request: new Request('https://x.test/api/academy/ai/tutor?lessonId=L1', { headers: { Cookie: `academy_token=${user}` } }), env: envOf(), params: {}, waitUntil: () => {} } as any);
    const mine = await (await call(await token('U1'))).json() as any;
    expect(mine.messages.map((m: any) => m.content)).not.toContain('ancient');
    expect(mine.messages).toHaveLength(2); expect(mine.cap).toBe(30); expect(mine.remaining).toBe(29);
    expect((await (await call(await token('U2'))).json() as any).messages).toHaveLength(0);
    await post(q('What is an auto renewal clause?'));           // saving purges what is older than 30 days
    expect(h.sqlite.prepare("SELECT COUNT(*) AS n FROM academy_tutor_messages WHERE id = 'old'").get()).toEqual({ n: 0 });
  });
  it('stores one rating per student per answer, changes and clears it, and refuses someone else\'s answer or a question', async () => {
    const r = await post(q('What is a renewal notice?'));
    const id = r.events.at(-1).messageId;
    const userMsg = h.sqlite.prepare("SELECT id FROM academy_tutor_messages WHERE role = 'user'").get() as any;
    expect((await post({ messageId: id, rating: 1 }, 'U1', envOf(), rate)).status).toBe(200);
    expect((await post({ messageId: id, rating: -1 }, 'U1', envOf(), rate)).status).toBe(200);
    expect(h.sqlite.prepare('SELECT user_id, rating FROM academy_tutor_feedback').all()).toEqual([{ user_id: 'U1', rating: -1 }]);
    expect((await post({ messageId: id, rating: 1 }, 'U2', envOf(), rate)).status).toBe(404);
    expect((await post({ messageId: userMsg.id, rating: 1 }, 'U1', envOf(), rate)).status).toBe(404);
    expect((await post({ messageId: id, rating: 5 }, 'U1', envOf(), rate)).status).toBe(400);
    const hist = await (await history({ request: new Request('https://x.test/x?lessonId=L1', { headers: { Cookie: `academy_token=${await token('U1')}` } }), env: envOf(), params: {}, waitUntil: () => {} } as any)).json() as any;
    expect(hist.messages.find((m: any) => m.id === id).rating).toBe(-1);
    expect((await post({ messageId: id, rating: 0 }, 'U1', envOf(), rate)).status).toBe(200);
    expect(h.sqlite.prepare('SELECT COUNT(*) AS n FROM academy_tutor_feedback').get()).toEqual({ n: 0 });
  });
  it('the old question endpoint no longer answers, so the graded-attempt rule cannot be walked around', async () => {
    const r = await post({ lessonId: 'L1', question: 'x', mode: 'ask' }, 'U1', envOf(), oldAsk);
    expect(r.status).toBe(410); expect(calls).toHaveLength(0);
  });
});

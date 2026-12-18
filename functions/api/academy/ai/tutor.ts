// Ask Soomy: POST asks a question about the current lesson and streams the answer (server-sent events); GET returns this student's last 30 days of chat for a lesson.
// Order of checks: sign-in, access, graded attempt (the tutor stays out), retrieval (nothing found: say so, no model), cache, daily cap, model chain.
// Student-facing text from the model is never the script: sources shown to the student are section names only.
import { Env, getCorsHeaders, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../auth/middleware';
import { retrieve, sourcesOf, repeatsScript, type Source } from './_tutorRetrieval';
import { streamTutor, TutorUnavailable, type TutorEnv, type Msg } from './_tutorModels';
import * as T from './_tutor';

export const onRequestOptions: PagesFunction = async ({ request }) => corsOptionsResponse(request);
type E = Env & TutorEnv & { SOOMY_DAILY_CAP?: string };

const enc = new TextEncoder();
const frame = (o: unknown) => enc.encode(`data: ${JSON.stringify(o)}\n\n`);
const sse = (request: Request, body: ReadableStream<Uint8Array>) => new Response(body, { status: 200, headers: { ...getCorsHeaders(request), 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' } });
/** A short fixed reply (declined, not covered, cached) in the same event format as a model stream. */
const fixed = (request: Request, text: string, extra: { sources?: Source[]; level: string; messageId?: string; cached?: boolean }) => {
  const parts = [frame({ type: 'meta', sources: extra.sources || [], level: extra.level, cached: !!extra.cached }), frame({ type: 'delta', t: text }), frame({ type: 'done', messageId: extra.messageId || null })];
  return sse(request, new ReadableStream({ start(c) { parts.forEach(p => c.enqueue(p)); c.close(); } }));
};

export const onRequestPost: PagesFunction<E> = async ({ request, env, waitUntil }) => {
  const auth = await verifyAcademyUser(request, env);
  if ('error' in auth) return auth.error;
  const { user, db } = auth.context;

  let body: { lessonId?: string; question?: string; selection?: string };
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400, request); }
  const lessonId = String(body.lessonId || '');
  const question = String(body.question || '').trim().slice(0, T.MAX_QUESTION);
  const selection = String(body.selection || '').trim().slice(0, T.MAX_SELECTION);
  if (!lessonId) return errorResponse('lessonId is required', 400, request);
  if (!question) return errorResponse('Type a question for Soomy first.', 400, request);

  const access = await T.accessOf(db, user.id, lessonId);
  if (!access) return errorResponse('Lesson not found', 404, request);
  if (!access.allowed) return errorResponse('Join this course to ask Soomy about it.', 403, request);

  // Hands off graded work: decided here from the quiz session rows, whatever the page claims. Nothing is saved, nothing is sent to a model.
  if (await T.gradedAttemptActive(db, user.id, access.courseId)) return fixed(request, T.DECLINED, { level: 'declined' });

  const lessons = await T.loadSources(db, access.courseId, lessonId, access.enrolled);
  const found = retrieve(lessons, lessonId, `${selection} ${question}`);
  const base = { userId: user.id, courseId: access.courseId, lessonId };
  const now = Date.now();
  if (!found.covered) {
    await T.saveMessage(db, { ...base, role: 'user', content: question, level: 'not_covered', now });
    const id = await T.saveMessage(db, { ...base, role: 'assistant', content: T.NOT_COVERED, level: 'not_covered', now: now + 1 });
    return fixed(request, T.NOT_COVERED, { level: 'not_covered', messageId: id });
  }

  const sources = sourcesOf(found.hits);
  const level = await T.levelFor(db, user.id, lessonId, question, now);
  const recentRows = (await db.prepare(`SELECT role, content FROM academy_tutor_messages WHERE user_id = ? AND lesson_id = ? AND level IN ('hint','answer') AND created_at >= ? ORDER BY created_at DESC LIMIT 4`).bind(user.id, lessonId, new Date(now - 30 * 60_000).toISOString()).all()).results as any[] || [];
  const recent: Msg[] = recentRows.reverse().map(r => ({ role: r.role === 'user' ? 'user' : 'assistant', content: String(r.content).slice(0, 1500) }));
  const key = await T.cacheKey(lessonId, `${selection} ${question}`, level, found.hits.map(h => h.passage.id + ':' + h.passage.text));
  const cacheable = recent.length === 0;

  if (cacheable) {
    const hit = await T.cacheGet(db, key, now);
    if (hit) {
      await T.saveMessage(db, { ...base, role: 'user', content: question, level, cached: true, now });
      const id = await T.saveMessage(db, { ...base, role: 'assistant', content: hit.answer, sources: hit.sources, level, model: hit.model, cached: true, now: now + 1 });
      return fixed(request, hit.answer, { sources: hit.sources, level, messageId: id, cached: true });
    }
  }

  const cap = T.capOf(env);
  const used = await T.usedToday(env, db, user.id, now);
  if (used >= cap) return corsResponse({ code: 'cap', error: T.CAP_MESSAGE(cap), cap, used }, 429, request);

  const messages = T.buildMessages({ courseTitle: access.courseTitle, lessonTitle: access.lessonTitle, level, question, selection: selection || undefined, recent,
    passages: found.hits.map(h => ({ label: `${h.passage.lessonTitle} > ${h.passage.heading}`, kind: h.passage.kind, text: h.passage.text.slice(0, 1200) })) });
  const guard = found.hits.some(h => h.passage.kind === 'script');
  const gen = streamTutor(env, messages);
  let first: IteratorResult<{ text: string; model: string }>;
  try { first = await gen.next(); } catch (e) {
    if (e instanceof TutorUnavailable) return corsResponse({ code: e.reason === 'limit' ? 'busy' : 'offline', error: e.reason === 'limit' ? T.BUSY_MESSAGE : T.OFFLINE_MESSAGE }, 503, request);
    throw e;
  }
  if (first.done) return corsResponse({ code: 'offline', error: T.OFFLINE_MESSAGE }, 503, request);

  await T.countOne(env, user.id, used, now);
  const ts = new TransformStream<Uint8Array, Uint8Array>();
  const w = ts.writable.getWriter();
  const pump = async () => {
    let text = '', model = first.value.model, ok = true;
    const send = async (o: unknown) => { if (!ok) return; try { await w.write(frame(o)); } catch { ok = false; } };
    try {
      await send({ type: 'meta', sources, level, cached: false });
      let step: IteratorResult<{ text: string; model: string }> = first;
      // When video narration was used, nothing is sent until the whole reply has been checked, so a recital of it never reaches the student, not even for a moment.
      while (!step.done && ok) { text += step.value.text; model = step.value.model; if (!guard) await send({ type: 'delta', t: step.value.text }); step = await gen.next(); }
    } catch (e) {
      console.error('tutor stream failed', String((e as any)?.message || e).slice(0, 80));
      await send({ type: 'error', message: T.OFFLINE_MESSAGE });
    }
    try {
      if (guard && text.trim()) {
        if (repeatsScript(text, found.hits)) text = "I can explain the idea, but I'd rather not recite the lesson video word for word. Ask me about a specific part and I'll put it simply.";
        await send({ type: 'delta', t: text });
      }
      let id: string | null = null;
      if (text.trim()) {
        await T.purgeOld(db, now);
        await T.saveMessage(db, { ...base, role: 'user', content: question, level, now });
        id = await T.saveMessage(db, { ...base, role: 'assistant', content: text, sources, level, model, now: now + 1 });
        if (cacheable && ok) await T.cachePut(db, key, lessonId, text, sources, model, now);
      }
      await send({ type: 'done', messageId: id });
    } catch (e) { console.error('tutor save failed', String((e as any)?.message || e).slice(0, 80)); }
    try { await w.close(); } catch { /* the reader went away */ }
  };
  const job = pump();
  if (waitUntil) waitUntil(job);
  return sse(request, ts.readable);
};

export const onRequestGet: PagesFunction<E> = async ({ request, env }) => {
  const auth = await verifyAcademyUser(request, env);
  if ('error' in auth) return auth.error;
  const { user, db } = auth.context;
  const lessonId = new URL(request.url).searchParams.get('lessonId') || '';
  if (!lessonId) return errorResponse('lessonId is required', 400, request);
  const access = await T.accessOf(db, user.id, lessonId);
  if (!access || !access.allowed) return errorResponse('Lesson not found', 404, request);
  const since = new Date(Date.now() - T.HISTORY_DAYS * 86_400_000).toISOString();
  const rows = (await db.prepare(`SELECT m.id, m.role, m.content, m.sources, m.level, f.rating FROM academy_tutor_messages m LEFT JOIN academy_tutor_feedback f ON f.message_id = m.id AND f.user_id = m.user_id WHERE m.user_id = ? AND m.lesson_id = ? AND m.created_at >= ? ORDER BY m.created_at ASC LIMIT 100`).bind(user.id, lessonId, since).all()).results as any[] || [];
  const cap = T.capOf(env), used = await T.usedToday(env, db, user.id);
  return corsResponse({
    messages: rows.map(r => ({ id: r.id, role: r.role, content: r.content, level: r.level, rating: r.rating || 0, sources: r.sources ? JSON.parse(r.sources) : [] })),
    cap, used, remaining: Math.max(0, cap - used), historyDays: T.HISTORY_DAYS,
  }, 200, request);
};

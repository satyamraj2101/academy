// Ask the course: a plain-language question returns the lesson sections that answer it, ranked, with a two-line written answer on top.
// Same retrieval as the Ask Soomy tutor (_tutorRetrieval.ts) and the same free model chain (_tutorModels.ts); no second index.
// Order: sign-in, scope (only lessons this student could open), graded attempt, retrieval (nothing found: say so, no model),
// cached answer (free), daily cap, free model chain. Video scripts are read here and never leave: results carry lesson titles, never script text.
import { Env, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../auth/middleware';
import { retrieve, repeatsScript, type Hit } from './_tutorRetrieval';
import { streamTutor, TutorUnavailable, type TutorEnv } from './_tutorModels';
import * as S from '../_courseSearch';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();
type E = Env & TutorEnv & { ASK_COURSE_DAILY_CAP?: string };

export interface CourseResult { lessonId: string; courseId: string; courseTitle: string; lessonTitle: string; heading: string; kind: 'text' | 'script'; snippet: string | null }

/** Ranked sections for the student. A script passage becomes "this lesson (video)": its words and scene names are never sent. */
export function resultsOf(hits: Hit[], lessons: S.OpenLesson[], limit = 6): CourseResult[] {
  const info = new Map(lessons.map(l => [l.lessonId, l]));
  const seen = new Set<string>(); const out: CourseResult[] = [];
  for (const { passage: p } of hits) {
    const l = info.get(p.lessonId); if (!l) continue;
    const key = p.kind === 'script' ? `${p.lessonId}:video` : `${p.lessonId}:${p.sectionIndex}:${p.heading}`;
    if (seen.has(key)) continue; seen.add(key);
    const text = p.text.replace(/[#*_`>|-]+/g, ' ').replace(/\s+/g, ' ').trim();
    out.push({ lessonId: p.lessonId, courseId: l.courseId, courseTitle: l.courseTitle, lessonTitle: p.lessonTitle, heading: p.kind === 'script' ? '' : (p.heading === p.lessonTitle ? '' : p.heading), kind: p.kind,
      snippet: p.kind === 'script' ? null : (text.length > 170 ? text.slice(0, 170).replace(/\s+\S*$/, '') + '…' : text) });
    if (out.length >= limit) break;
  }
  return out;
}

const withHeaders = (request: Request, body: unknown, status = 200) => corsResponse(body, status, request);

export const onRequestPost: PagesFunction<E> = async ({ request, env }) => {
  const auth = await verifyAcademyUser(request, env);
  if ('error' in auth) return auth.error;
  const { user, db } = auth.context;

  let body: { question?: string; courseId?: string };
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400, request); }
  const question = String(body.question || '').trim().slice(0, S.MAX_QUESTION);
  const courseId = body.courseId ? String(body.courseId) : null;
  if (!question) return errorResponse('Type a question first.', 400, request);

  const scope = await S.searchScope(db, user.id, courseId);
  const cap = S.capOf(env);
  const base = { results: [] as CourseResult[], answer: null as string | null, note: null as string | null, covered: false, cached: false, cap };

  if (courseId && !scope.courses.length) return errorResponse('That course is not available.', 404, request);
  if (!scope.lessons.length) return withHeaders(request, { ...base, note: S.NOTHING_TO_SEARCH });
  if (await S.gradedAttemptOpen(db, user.id, [...new Set(scope.lessons.map(l => l.courseId))])) return withHeaders(request, { ...base, note: S.DECLINED, declined: true });

  const lessons = await S.loadLessonSources(db, scope.lessons);
  const found = retrieve(lessons, '', question, 6);      // no "current lesson": every open lesson competes equally
  if (!found.covered) return withHeaders(request, { ...base, note: S.NOT_COVERED });
  const results = resultsOf(found.hits, scope.lessons);

  const scopeName = courseId ? `the course "${scope.courses[0]?.title}"` : 'the courses they can open';
  const key = await S.cacheKey(courseId || 'all', question, found.hits.map(h => `${h.passage.id}:${h.passage.text}`));
  if (env.ENQUIRY_KV) {
    try { const hit = await env.ENQUIRY_KV.get(key); if (hit) { const c = JSON.parse(hit); return withHeaders(request, { ...base, results, answer: c.answer, covered: true, cached: true }); } } catch { /* a bad cache entry is a miss */ }
  }

  // The cap lives in KV. With no KV bound it cannot be enforced, so no model is called: the sections still come back.
  const dayKey = `askcourse:cap:${user.id}:${S.dayKey()}`;
  let used = 0;
  if (env.ENQUIRY_KV) { try { used = parseInt((await env.ENQUIRY_KV.get(dayKey)) || '0', 10) || 0; } catch { used = cap; } } else used = cap;
  if (used >= cap) return withHeaders(request, { ...base, results, covered: true, note: S.CAP_NOTE(cap), used });

  const messages = S.buildPrompt({ question, scope: scopeName, passages: found.hits.map(h => ({ label: `${h.passage.lessonTitle} > ${h.passage.heading}`, kind: h.passage.kind, text: h.passage.text.slice(0, 1000) })) });
  let text = '', model = '';
  try { for await (const part of streamTutor(env, messages)) { text += part.text; model = part.model; } }
  catch (e) {
    if (!(e instanceof TutorUnavailable)) console.error('ask-course model failed', String((e as any)?.message || e).slice(0, 80));
    if (!text.trim()) return withHeaders(request, { ...base, results, covered: true, note: e instanceof TutorUnavailable && e.reason === 'limit' ? S.BUSY_NOTE : S.OFFLINE_NOTE });
  }
  if (!text.trim()) return withHeaders(request, { ...base, results, covered: true, note: S.OFFLINE_NOTE });

  // a model call was made: it counts, whatever it said
  if (env.ENQUIRY_KV) { try { await env.ENQUIRY_KV.put(dayKey, String(used + 1), { expirationTtl: 2 * 86_400 }); } catch (e) { console.error('KV cap write failed', e); } }
  if (found.hits.some(h => h.passage.kind === 'script') && repeatsScript(text, found.hits)) return withHeaders(request, { ...base, results, covered: true, note: 'There is no short written answer for that one, but the matching lessons are listed below.', used: used + 1 });
  const answer = S.twoLines(text);
  if (!answer || S.modelSaidNotCovered(answer)) return withHeaders(request, { ...base, note: S.NOT_COVERED, used: used + 1 });
  if (env.ENQUIRY_KV) { try { await env.ENQUIRY_KV.put(key, JSON.stringify({ answer, model }), { expirationTtl: S.CACHE_SECONDS }); } catch { /* the answer is still returned */ } }
  return withHeaders(request, { ...base, results, answer, covered: true, used: used + 1 });
};

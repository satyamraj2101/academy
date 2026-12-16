import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { buildVideoContent, cleanButton, MAX_BUTTONS, parseVideoContent, safeLink, type VideoButton, type VideoContent } from '../../academy/_interactiveVideo';
import { isConnector } from './_connector';
import { fingerprintOf, linksOf, suggestButtons, type LessonFacts } from './_videoButtons';

interface Env { DB?: D1Database }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;
const json = (s: unknown) => { try { return typeof s === 'string' ? JSON.parse(s) : null; } catch { return null; } };

async function videosOf(db: D1Database, lessonId: string) {
  const { results } = await db.prepare("SELECT id, content FROM academy_lesson_sections WHERE lesson_id = ? AND section_type = 'interactive_video' ORDER BY sort_order").bind(lessonId).all();
  return ((results || []) as any[]).map(r => ({ sectionId: r.id as string, content: parseVideoContent(r.content) })).filter((v): v is { sectionId: string; content: VideoContent } => !!v.content);
}

async function factsOf(db: D1Database, lessonId: string): Promise<LessonFacts | null> {
  const l = await db.prepare('SELECT id, is_preview, pdf_url FROM academy_lessons WHERE id = ?').bind(lessonId).first() as any;
  if (!l) return null;
  const { results } = await db.prepare("SELECT section_type, content FROM academy_lesson_sections WHERE lesson_id = ? AND section_type IN ('quiz', 'exercise', 'assignment')").bind(lessonId).all();
  const ids = (type: string, field: string) => ((results || []) as any[]).filter(r => r.section_type === type).map(r => String(json(r.content)?.[field] || '')).filter(x => ID.test(x));
  const titled = async (table: string, list: string[]) => Promise.all(list.map(async id => ({ id, title: String(((await db.prepare(`SELECT title FROM ${table} WHERE id = ?`).bind(id).first().catch(() => null)) as any)?.title || '') })));
  return {
    isPreview: !!l.is_preview,
    quizzes: await titled('academy_quizzes', ids('quiz', 'quizId')),
    exercises: ids('exercise', 'exerciseId').map(id => ({ id, title: '' })),
    assignments: await titled('academy_assignments', ids('assignment', 'assignmentId')),
    downloads: /^\/api\/assets\/[\w./-]+$/.test(String(l.pdf_url || '')) ? [String(l.pdf_url)] : [],
  };
}

const view = async (db: D1Database, lessonId: string) => {
  const vids = await videosOf(db, lessonId);
  const { results } = await db.prepare("SELECT id, video_id, button, reason, source, proposed_by, proposed_at FROM academy_video_button_suggestions WHERE lesson_id = ? AND status = 'pending' ORDER BY proposed_at").bind(lessonId).all();
  const suggestions = ((results || []) as any[]).map(r => ({ id: r.id, videoId: r.video_id, button: json(r.button), reason: r.reason, source: r.source, proposedBy: r.proposed_by, proposedAt: r.proposed_at }));
  const facts = await factsOf(db, lessonId);
  return { videos: vids.map(v => ({ videoId: v.content.videoId, title: v.content.title, duration: v.content.duration, buttons: v.content.buttons || [], suggestions: suggestions.filter(s => s.videoId === v.content.videoId) })), facts, max: MAX_BUTTONS };
};

async function addSuggestions(db: D1Database, lessonId: string, videoId: string, list: { at: number; seconds: number; label: string; target: any; reason: string }[], source: 'chapters' | 'connector', by: string, now: string): Promise<number> {
  let added = 0;
  for (const s of list) {
    const fp = fingerprintOf({ at: s.at, target: s.target });
    const dup = await db.prepare("SELECT id FROM academy_video_button_suggestions WHERE lesson_id = ? AND video_id = ? AND fingerprint = ? AND status IN ('pending', 'dismissed')").bind(lessonId, videoId, fp).first();
    if (dup) continue;
    await db.prepare('INSERT INTO academy_video_button_suggestions (id, lesson_id, video_id, button, fingerprint, reason, source, status, proposed_by, proposed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), lessonId, videoId, JSON.stringify({ at: s.at, seconds: s.seconds, label: s.label, target: s.target }), fp, s.reason.slice(0, 300), source, 'pending', by, now).run();
    added++;
  }
  return added;
}

/** Opens each outside address once (a HEAD request, then a small GET when a site refuses HEAD) and says which are broken (B5). Public https hosts only. */
export async function checkLinks(urls: string[], f: typeof fetch = fetch): Promise<{ url: string; ok: boolean; status: number; note: string }[]> {
  const one = async (url: string) => {
    if (!safeLink(url)) return { url, ok: false, status: 0, note: 'Not a public https address.' };
    const go = async (method: string) => f(url, { method, redirect: 'follow', signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SpotCLM-Academy-LinkCheck)', ...(method === 'GET' ? { Range: 'bytes=0-1023' } : {}) } });
    try {
      let r = await go('HEAD');
      if (r.status === 405 || r.status === 403 || r.status === 501) r = await go('GET');
      return r.status < 400 ? { url, ok: true, status: r.status, note: '' } : { url, ok: false, status: r.status, note: r.status === 404 ? 'The page was not found.' : `The site answered ${r.status}.` };
    } catch (x: any) { return { url, ok: false, status: 0, note: x?.name === 'TimeoutError' ? 'The site did not answer in 8 seconds.' : 'The site could not be reached.' }; }
  };
  const out: Awaited<ReturnType<typeof one>>[] = [];
  for (let i = 0; i < urls.length; i += 4) out.push(...await Promise.all(urls.slice(i, i + 4).map(one)));
  return out;
}

// GET  ?lessonId=              the lesson's videos with their buttons and the suggestions waiting, and what the lesson holds that a button can point at
// GET  ?courseId=&check=links  opens every outside address of the course's buttons and reports the broken ones (B5)
// POST { action: 'set', lessonId, videoId, buttons }   a person replaces the video's buttons; an outside AI (service key or the connector gateway) can only offer them as suggestions (B4, T8)
// POST { action: 'suggest', lessonId, videoId }        works suggestions out from the video's chapters and the lesson (no AI model, no cost)
// POST { action: 'decide', id, approve }               a person approves a suggestion (it joins the video's buttons) or dismisses it
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  const p = new URL(request.url).searchParams;
  if (p.get('check') === 'links') {
    const courseId = p.get('courseId') || '';
    if (!ID.test(courseId)) return errorResponse('courseId is required', 400);
    const { results } = await db.prepare("SELECT s.content FROM academy_lesson_sections s JOIN academy_lessons l ON l.id = s.lesson_id JOIN academy_modules m ON m.id = l.module_id WHERE m.course_id = ? AND s.section_type = 'interactive_video'").bind(courseId).all();
    const urls = linksOf(((results || []) as any[]).map(r => parseVideoContent(r.content)).filter((v): v is VideoContent => !!v));
    return corsResponse({ checked: urls.length, results: await checkLinks(urls.slice(0, 40)) });
  }
  const lessonId = p.get('lessonId') || '';
  if (!ID.test(lessonId)) return errorResponse('lessonId is required', 400);
  if (!(await db.prepare('SELECT id FROM academy_lessons WHERE id = ?').bind(lessonId).first())) return errorResponse('Lesson not found', 404);
  return corsResponse(await view(db, lessonId));
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const now = new Date().toISOString();

  if (body?.action === 'decide') {
    if (isConnector(request, admin)) return errorResponse('A person approves buttons in the admin panel, not through the connector.', 403);
    const id = String(body?.id || '');
    const s = await db.prepare("SELECT * FROM academy_video_button_suggestions WHERE id = ? AND status = 'pending'").bind(id).first() as any;
    if (!s) return errorResponse('That suggestion is not waiting any more.', 404);
    if (body.approve === true) {
      const v = (await videosOf(db, s.lesson_id)).find(x => x.content.videoId === s.video_id);
      if (!v) return errorResponse('The video is no longer in this lesson.', 404);
      const next = [...(v.content.buttons || []), { ...json(s.button), id: `b${Date.now().toString(36)}` }];
      const built = buildVideoContent({ ...v.content, buttons: next }, v.content.videoId);
      if (!built.content) return errorResponse(built.error || 'The button cannot be used.', 400);
      await db.prepare('UPDATE academy_lesson_sections SET content = ? WHERE id = ?').bind(JSON.stringify(built.content), v.sectionId).run();
    }
    await db.prepare('UPDATE academy_video_button_suggestions SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?').bind(body.approve === true ? 'approved' : 'dismissed', admin.email, now, id).run();
    await logAdminAction(db, admin.email, body.approve === true ? 'academy.video_button.approve' : 'academy.video_button.dismiss', 'lesson', s.lesson_id, { suggestion: id }, request);
    return corsResponse({ ok: true, ...(await view(db, s.lesson_id)) });
  }

  const lessonId = String(body?.lessonId || ''), videoId = String(body?.videoId || '');
  if (!ID.test(lessonId) || !ID.test(videoId)) return errorResponse('lessonId and videoId are required', 400);
  const v = (await videosOf(db, lessonId)).find(x => x.content.videoId === videoId);
  if (!v) return errorResponse('Video not found in this lesson', 404);

  if (body?.action === 'suggest') {
    const facts = await factsOf(db, lessonId);
    const list = suggestButtons(v.content, facts!);
    const added = await addSuggestions(db, lessonId, videoId, list, 'chapters', admin.email, now);
    return corsResponse({ added, note: added ? `${added} button${added === 1 ? '' : 's'} suggested. Approve the ones you want.` : 'Nothing new to suggest for this video.', ...(await view(db, lessonId)) });
  }

  if (body?.action === 'set') {
    if (!Array.isArray(body.buttons)) return errorResponse('buttons must be a list', 400);
    if (isConnector(request, admin)) {
      // B4, T8: an outside AI never places a button by itself. Each one it sends is checked and kept as a suggestion for a person to approve.
      const list: { at: number; seconds: number; label: string; target: any; reason: string }[] = [];
      for (const [i, raw] of body.buttons.slice(0, MAX_BUTTONS).entries()) { const r = cleanButton(raw, v.content.duration, i); if (!r.button) return errorResponse(r.error || 'A button is not valid.', 400); list.push({ at: r.button.at, seconds: r.button.seconds, label: r.button.label, target: r.button.target, reason: typeof body.reason === 'string' ? body.reason.slice(0, 300) : 'Suggested through the connector.' }); }
      const added = await addSuggestions(db, lessonId, videoId, list, 'connector', admin.email, now);
      return corsResponse({ waiting_for_approval: true, suggested: added, note: 'The buttons are waiting for a person to approve them in the lesson\'s video panel. Nothing changed for learners.' }, 202);
    }
    const built = buildVideoContent({ ...v.content, buttons: body.buttons }, videoId);
    if (!built.content) return errorResponse(built.error || 'The buttons cannot be used.', 400);
    await db.prepare('UPDATE academy_lesson_sections SET content = ? WHERE id = ?').bind(JSON.stringify(built.content), v.sectionId).run();
    await logAdminAction(db, admin.email, 'academy.video_button.set', 'lesson', lessonId, { videoId, count: (built.content.buttons || []).length }, request);
    return corsResponse({ ok: true, ...(await view(db, lessonId)) });
  }
  return errorResponse('Unknown action', 400);
};

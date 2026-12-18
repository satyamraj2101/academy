import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { buildVideoContent } from '../../academy/_interactiveVideo';
import { cleanAccount, kickAll, withAccount } from './_videoEdit';
import { withWorkspaces } from './_workspaceVault';
import { SCRIPT_JOB, RENDER_JOB } from './_videoWorkflow';
import { isStageScript } from './_scriptEdit';
import {
  TRANSLATE_JOB, VOICE_JOB, langOf, cleanLocale, slotsFrom, budgetChars, sceneTexts, sourceHash, checkTranslation, canMoveLocale, withTrack, withoutTrack, type LocaleStatus,
} from './_locales';

interface Env { DB?: D1Database; MODAL_JOBS_URL?: string; MODAL_JOBS_TOKEN?: string }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;
const MAX_JSON = 200_000;
const J = (s: string | null | undefined) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const LIST = 'id, course_id, lesson_id, draft_id, video_id, locale, label, status, source_hash, audio_src, captions_src, error, note, created_by, created_at, updated_at, approved_at, published_at, review';
const shape = (r: any) => (r ? { ...r, review: J(r.review) } : r);

/** The published video of a lesson: its block id and JSON, which carries the scene times (chapters) and the tracks already offered. */
async function videoBlock(db: D1Database, lessonId: string, videoId?: string) {
  const { results } = await db.prepare("SELECT id, content FROM academy_lesson_sections WHERE lesson_id = ? AND section_type = 'interactive_video' ORDER BY sort_order").bind(lessonId).all();
  for (const r of (results || []) as any[]) { const c = J(r.content); if (c?.videoId && (!videoId || c.videoId === videoId)) return { sectionId: r.id as string, content: c }; }
  return null;
}
/** The newest script that is the one students hear: published, or the one being made. */
async function currentDraft(db: D1Database, lessonId: string, draftId?: string) {
  const row = draftId
    ? await db.prepare('SELECT id, course_id, lesson_id, status, script, video_id FROM academy_video_drafts WHERE id = ? AND lesson_id = ?').bind(draftId, lessonId).first()
    : await db.prepare("SELECT id, course_id, lesson_id, status, script, video_id FROM academy_video_drafts WHERE lesson_id = ? AND status IN ('published', 'review', 'approved', 'rendering') ORDER BY (status = 'published') DESC, version DESC LIMIT 1").bind(lessonId).first();
  return row as any;
}
const busy = async (db: D1Database, lessonId: string) => {
  const j = await db.prepare(`SELECT id FROM academy_ai_jobs WHERE status IN ('queued', 'running') AND type IN ('lesson_video_edit', '${SCRIPT_JOB}', '${RENDER_JOB}', '${TRANSLATE_JOB}', '${VOICE_JOB}') AND json_extract(payload, '$.lessonId') = ?`).bind(lessonId).first();
  return !!j;
};
const wake = (env: Env, waitUntil: (p: Promise<unknown>) => void, account = '') => kickAll(env as any, waitUntil, account) > 0;

/** What a person reviewing a language sees: each scene with its English words, its time, how much it can hold, and the translation so far. */
async function detail(db: D1Database, row: any) {
  const block = await videoBlock(db, row.lesson_id, row.video_id || undefined);
  const draft = await db.prepare('SELECT script FROM academy_video_drafts WHERE id = ?').bind(row.draft_id).first() as any;
  const current = await currentDraft(db, row.lesson_id);
  const script = J(draft?.script), lines = J(row.lines) || {}, lang = langOf(row.locale, row.label || undefined);
  const slots = block ? slotsFrom(block.content.chapters || [], block.content.duration || 0) : [];
  const texts = new Map(sceneTexts(script).map(t => [t.id, t]));
  const scenes = slots.map(sl => ({ id: sl.id, start: +sl.start.toFixed(2), end: +sl.end.toFixed(2), seconds: +sl.seconds.toFixed(1), source: texts.get(sl.id)?.text || '', quiz: !!texts.get(sl.id)?.quiz, budget: budgetChars(sl, lang), text: String(lines[sl.id] ?? '') }));
  const check = checkTranslation(slots, lines, lang, [...texts.values()]);
  return { ...shape(row), lines, lang: { code: lang.code, name: lang.name, rtl: !!lang.rtl, voice: lang.voice, cps: lang.cps }, scenes, check, stale: !!row.source_hash && !!current?.script && sourceHash(J(current.script)) !== row.source_hash };
}

// GET /video-locales?lessonId=   the languages of a lesson (without their text)
// GET /video-locales?id=         one language with its scenes: English words, time, room, and the translation
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  if (!hasPermission(auth.context.admin, 'academy')) return errorResponse('Forbidden', 403);
  const { db } = auth.context;
  const p = new URL(request.url).searchParams, id = p.get('id'), lessonId = p.get('lessonId'), courseId = p.get('courseId');
  if (id) {
    if (!ID.test(id)) return errorResponse('Bad id', 400);
    const row = await db.prepare('SELECT * FROM academy_video_locales WHERE id = ?').bind(id).first();
    return row ? corsResponse(await detail(db, row)) : errorResponse('Language not found', 404);
  }
  if (lessonId || courseId) {
    const key = lessonId || courseId!;
    if (!ID.test(key)) return errorResponse('Bad id', 400);
    const { results } = await db.prepare(`SELECT ${LIST} FROM academy_video_locales WHERE ${lessonId ? 'lesson_id' : 'course_id'} = ? ORDER BY created_at`).bind(key).all();
    const cur = lessonId ? await currentDraft(db, lessonId) : null;
    const hash = cur?.script ? sourceHash(J(cur.script)) : null;
    return corsResponse({ locales: (results || []).map(r => ({ ...shape(r), stale: !!hash && !!(r as any).source_hash && (r as any).source_hash !== hash, lang: langOf((r as any).locale, (r as any).label || undefined) })) });
  }
  return errorResponse('Send id, lessonId or courseId', 400);
};

// POST /video-locales { action: 'translate' | 'edit' | 'approve' | 'remove', ... }
export const onRequestPost: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  env = await withWorkspaces(env as any, db) as any;   // workspaces stored on the AI Engine page
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const acct = cleanAccount(env as any, body?.account);
  if ('error' in acct) return errorResponse(acct.error, 400);
  const account = acct.account;
  const now = new Date().toISOString();

  if (body?.action === 'translate') {
    const lessonId = typeof body?.lessonId === 'string' && ID.test(body.lessonId) ? body.lessonId : '';
    const locale = cleanLocale(body?.locale);
    if (!lessonId) return errorResponse('lessonId is required', 400);
    if (!locale) return errorResponse('Give the language as a code like "hi", "es" or "pt-BR".', 400);
    if (locale.split('-')[0] === 'en') return errorResponse('The video is already in English.', 400);
    const lesson = await db.prepare('SELECT l.id, m.course_id FROM academy_lessons l JOIN academy_modules m ON m.id = l.module_id WHERE l.id = ?').bind(lessonId).first() as any;
    if (!lesson) return errorResponse('Lesson not found', 404);
    const block = await videoBlock(db, lessonId);
    if (!block) return errorResponse('This lesson has no video yet. Make the video first; other languages follow its scenes.', 409);
    if (!(block.content.chapters || []).length) return errorResponse('This video has no scene times, so a voice cannot be fitted to it.', 409);
    const draft = await currentDraft(db, lessonId, typeof body?.draftId === 'string' && ID.test(body.draftId) ? body.draftId : undefined);
    if (!draft?.script) return corsResponse({ error: 'This video has no saved script yet. Open its script once (Script and languages) so it can be read.', code: 'no_script' }, 409);
    const script = J(draft.script);
    if (!isStageScript(script)) return corsResponse({ error: 'This video was made by the older video maker; its script has a different shape. Make the video again once.', code: 'legacy' }, 409);
    if (await busy(db, lessonId)) return errorResponse('Something is already being made for this lesson. Wait for it to finish.', 409);
    const label = typeof body?.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 40) : langOf(locale).name;
    const existing = await db.prepare('SELECT id, status FROM academy_video_locales WHERE lesson_id = ? AND locale = ?').bind(lessonId, locale).first() as any;
    const rowId = existing?.id || crypto.randomUUID(), jobId = crypto.randomUUID();
    const payload = JSON.stringify(withAccount({ courseId: lesson.course_id, lessonId, localeId: rowId, locale, label, draftId: draft.id, videoId: block.content.videoId }, account));
    const stmts = [
      existing
        ? db.prepare("UPDATE academy_video_locales SET status = 'writing', draft_id = ?, video_id = ?, label = ?, source_hash = ?, job_id = ?, error = NULL, review = NULL, updated_at = ? WHERE id = ?").bind(draft.id, block.content.videoId, label, sourceHash(script), jobId, now, rowId)
        : db.prepare("INSERT INTO academy_video_locales (id, course_id, lesson_id, draft_id, video_id, locale, label, status, source_hash, job_id, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'writing', ?, ?, ?, ?, ?)").bind(rowId, lesson.course_id, lessonId, draft.id, block.content.videoId, locale, label, sourceHash(script), jobId, admin.email, now, now),
      db.prepare("INSERT INTO academy_ai_jobs (id, type, status, payload, progress, created_by, created_at) VALUES (?, ?, 'queued', ?, '{\"step\":\"queued\",\"done\":0,\"total\":0}', ?, ?)").bind(jobId, TRANSLATE_JOB, payload, admin.email, now),
    ];
    await db.batch(stmts);
    await logAdminAction(db, admin.email, 'academy.video_locale.translate', 'lesson', lessonId, { locale, localeId: rowId }, request);
    return corsResponse({ id: rowId, jobId, started: wake(env, waitUntil, account), voice: langOf(locale).voice }, 202);
  }

  if (body?.action === 'edit') {
    const id = typeof body?.id === 'string' && ID.test(body.id) ? body.id : '';
    const row = id ? await db.prepare('SELECT * FROM academy_video_locales WHERE id = ?').bind(id).first() as any : null;
    if (!row) return errorResponse('Language not found', 404);
    if (!['review', 'published', 'failed'].includes(row.status)) return errorResponse(`A language that is "${row.status}" cannot be edited now.`, 409);
    const incoming = body?.lines && typeof body.lines === 'object' ? body.lines : {};
    const lines: Record<string, string> = { ...(J(row.lines) || {}) };
    for (const [k, v] of Object.entries(incoming)) if (ID.test(k) && typeof v === 'string') lines[k] = v.replace(/\r\n?/g, '\n').trim().slice(0, 900);
    const sj = JSON.stringify(lines);
    if (sj.length > MAX_JSON) return errorResponse('The text is too large', 413);
    const next: LocaleStatus = row.status === 'failed' ? 'review' : 'review';
    await db.prepare('UPDATE academy_video_locales SET lines = ?, status = ?, error = NULL, updated_at = ?, note = ? WHERE id = ?').bind(sj, next, now, row.status === 'published' ? 'Changed after it went live; make the voice again to use it.' : null, id).run();
    await logAdminAction(db, admin.email, 'academy.video_locale.edit', 'locale', id, { scenes: Object.keys(incoming).length }, request);
    return corsResponse({ ok: true, ...(await detail(db, { ...row, lines: sj, status: next })) });
  }

  if (body?.action === 'approve') {
    const id = typeof body?.id === 'string' && ID.test(body.id) ? body.id : '';
    const row = id ? await db.prepare('SELECT * FROM academy_video_locales WHERE id = ?').bind(id).first() as any : null;
    if (!row) return errorResponse('Language not found', 404);
    if (!canMoveLocale(row.status, 'rendering')) return errorResponse(`A language that is "${row.status}" cannot be made now. Only one in review can.`, 409);
    if (await busy(db, row.lesson_id)) return errorResponse('Something is already being made for this lesson. Wait for it to finish.', 409);
    const d = await detail(db, row);
    if (d.check.missing.length) return corsResponse({ error: 'Every scene needs its text first.', missing: d.check.missing }, 409);
    if (!body?.allowLong && d.check.over.length) return corsResponse({ error: 'Some lines are too long for their scene. Shorten them, or approve anyway and the voice will be sped up as far as it sounds natural.', over: d.check.over, canOverride: true }, 409);
    const jobId = crypto.randomUUID();
    const payload = JSON.stringify(withAccount({ courseId: row.course_id, lessonId: row.lesson_id, localeId: id, locale: row.locale, label: row.label, videoId: row.video_id, captionsOnly: !langOf(row.locale).voice }, account));
    await db.batch([
      db.prepare("UPDATE academy_video_locales SET status = 'rendering', approved_by = ?, approved_at = ?, updated_at = ?, job_id = ?, error = NULL WHERE id = ? AND status = 'review'").bind(admin.email, now, now, jobId, id),
      db.prepare("INSERT INTO academy_ai_jobs (id, type, status, payload, progress, created_by, created_at) VALUES (?, ?, 'queued', ?, '{\"step\":\"queued\",\"done\":0,\"total\":0}', ?, ?)").bind(jobId, VOICE_JOB, payload, admin.email, now),
    ]);
    await logAdminAction(db, admin.email, 'academy.video_locale.approve', 'locale', id, { locale: row.locale }, request);
    return corsResponse({ ok: true, jobId, started: wake(env, waitUntil, account), captionsOnly: !langOf(row.locale).voice }, 202);
  }

  if (body?.action === 'remove') {
    const id = typeof body?.id === 'string' && ID.test(body.id) ? body.id : '';
    const row = id ? await db.prepare('SELECT * FROM academy_video_locales WHERE id = ?').bind(id).first() as any : null;
    if (!row) return errorResponse('Language not found', 404);
    if (row.status === 'rendering') return errorResponse('The voice is being made. Wait for it to finish.', 409);
    // take its tracks off the video, then the row; the video and its other languages are untouched
    const block = await videoBlock(db, row.lesson_id, row.video_id || undefined);
    if (block) {
      const c = block.content;
      const built = buildVideoContent({ ...c, audioTracks: withoutTrack(c.audioTracks, row.locale), captionTracks: withoutTrack(c.captionTracks, row.locale) }, c.videoId);
      if (built.content) await db.prepare('UPDATE academy_lesson_sections SET content = ? WHERE id = ?').bind(JSON.stringify(built.content), block.sectionId).run();
    }
    await db.prepare('DELETE FROM academy_video_locales WHERE id = ?').bind(id).run();
    await logAdminAction(db, admin.email, 'academy.video_locale.remove', 'locale', id, { locale: row.locale }, request);
    return corsResponse({ ok: true });
  }

  return errorResponse('action must be translate, edit, approve or remove', 400);
};

// PATCH /video-locales { id, status?, lines?, review?, error?, publish?: { audioSrc?, captionsSrc } }  — the cloud worker only
// `publish` puts the finished tracks on the video block here, where the block is read and written in one place, so another language is never lost.
export const onRequestPatch: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (admin.role !== 'service' && admin.role !== 'superadmin') return errorResponse('Forbidden — runner only', 403);
  let b: any; try { b = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const id = typeof b?.id === 'string' && ID.test(b.id) ? b.id : '';
  const row = id ? await db.prepare('SELECT * FROM academy_video_locales WHERE id = ?').bind(id).first() as any : null;
  if (!row) return errorResponse('Language not found', 404);
  const sets: string[] = ['updated_at = ?'], vals: unknown[] = [new Date().toISOString()];
  if (b.lines !== undefined) { const s = JSON.stringify(b.lines); if (s.length > MAX_JSON) return errorResponse('lines is too large', 413); sets.push('lines = ?'); vals.push(s); }
  if (b.review !== undefined) { const s = JSON.stringify(b.review); if (s.length > MAX_JSON) return errorResponse('review is too large', 413); sets.push('review = ?'); vals.push(s); }
  if (typeof b.error === 'string' || b.error === null) { sets.push('error = ?'); vals.push(b.error ? b.error.slice(0, 1500) : null); }
  const extra: D1PreparedStatement[] = [];
  if (b.publish) {
    const audioSrc = typeof b.publish.audioSrc === 'string' ? b.publish.audioSrc : '', captionsSrc = typeof b.publish.captionsSrc === 'string' ? b.publish.captionsSrc : '';
    if (!captionsSrc) return errorResponse('publish needs captionsSrc', 400);
    const block = await videoBlock(db, row.lesson_id, row.video_id || undefined);
    if (!block) return errorResponse('The video is no longer in the lesson', 409);
    const c = block.content, label = row.label || langOf(row.locale).name;
    const built = buildVideoContent({
      ...c,
      captionTracks: withTrack(c.captionTracks, { lang: row.locale, label, src: captionsSrc }),
      ...(audioSrc ? { audioTracks: withTrack(c.audioTracks, { lang: row.locale, label, src: audioSrc }) } : {}),
      audioLang: c.audioLang || 'en', captionsLang: c.captionsLang || 'en',
    }, c.videoId);
    if (!built.content) return errorResponse(built.error || 'The tracks could not be added', 400);
    extra.push(db.prepare('UPDATE academy_lesson_sections SET content = ? WHERE id = ?').bind(JSON.stringify(built.content), block.sectionId));
    sets.push('audio_src = ?', 'captions_src = ?', 'published_at = ?', "status = 'published'", 'note = NULL'); vals.push(audioSrc || null, captionsSrc, new Date().toISOString());
  } else if (b.status !== undefined) {
    if (!canMoveLocale(row.status, b.status)) return errorResponse(`A language cannot go from "${row.status}" to "${b.status}"`, 409);
    sets.push('status = ?'); vals.push(b.status);
  }
  await db.batch([db.prepare(`UPDATE academy_video_locales SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id), ...extra]);
  return corsResponse({ ok: true });
};

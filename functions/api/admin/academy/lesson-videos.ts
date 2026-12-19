import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { buildVideoContent } from '../../academy/_interactiveVideo';

interface Env { DB?: D1Database }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

// PATCH { lessonId, videoId, scriptSrc?, clearCaptions?, captionTracks?, audioTracks? } attaches the saved script to a video that was made before scripts were kept, so it can be
// edited scene by scene. Nothing else about the video changes.
export const onRequestPatch: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden — insufficient permissions', 403);
  let body: any;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const lessonId = String(body?.lessonId || ''), videoId = String(body?.videoId || '');
  if (!lessonId || !videoId) return errorResponse('lessonId and videoId are required', 400);
  const { results } = await db.prepare("SELECT id, content FROM academy_lesson_sections WHERE lesson_id = ? AND section_type = 'interactive_video'").bind(lessonId).all();
  const row = ((results || []) as any[]).find(r => { try { return JSON.parse(r.content).videoId === videoId; } catch { return false; } });
  if (!row) return errorResponse('Video not found in this lesson', 404);
  // Attach a script, and/or drop the separate captions file (captions are part of the picture; students must not be able to fetch the lesson as text).
  const built = buildVideoContent({ ...JSON.parse(row.content), ...(body?.scriptSrc !== undefined ? { scriptSrc: body.scriptSrc } : {}), ...(body?.clearCaptions === true ? { captionsSrc: null } : {}), ...(body?.captionTracks !== undefined ? { captionTracks: body.captionTracks } : {}), ...(body?.captionsLang !== undefined ? { captionsLang: body.captionsLang } : {}), ...(body?.audioTracks !== undefined ? { audioTracks: body.audioTracks } : {}), ...(body?.audioLang !== undefined ? { audioLang: body.audioLang } : {}) }, videoId);
  if (!built.content) return errorResponse(built.error || 'Invalid script address', 400);
  await db.prepare('UPDATE academy_lesson_sections SET content = ? WHERE id = ?').bind(JSON.stringify(built.content), row.id).run();
  await logAdminAction(db, admin.email, 'academy.lesson_video.attach_script', 'lesson', lessonId, { videoId }, request);
  return corsResponse({ success: true });
};

// POST { lessonId, video: { src, title, duration, stations, chapters, checkpoints }, replaceVideoId? }
// Appends an "interactive_video" section to the lesson (or swaps one for a new render). The section is mandatory: students
// must watch it and answer its questions before Mark Complete unlocks. Uses a single INSERT, so unlike the lesson editor's
// replace-all save it can never clobber other sections.
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden — insufficient permissions', 403);

  let body: any;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const lessonId = String(body?.lessonId || '');
  if (!lessonId) return errorResponse('lessonId is required', 400);
  const lesson = await db.prepare('SELECT id FROM academy_lessons WHERE id = ?').bind(lessonId).first();
  if (!lesson) return errorResponse('Lesson not found', 404);

  const videoId = crypto.randomUUID();
  // Which block a replacing video goes into: the one named, or, when the id is not in this lesson (it was swapped or deleted since the render started), the lesson's current video
  // block (the last one). A finished render must never be thrown away over a stale id (it cost a whole render, 2026-12-19): publish it and say so.
  const replaceWanted = body.replaceVideoId ? String(body.replaceVideoId) : null;
  let target: any = null;
  let warning: string | undefined;
  if (replaceWanted) {
    const { results: olds } = await db.prepare("SELECT id, content FROM academy_lesson_sections WHERE lesson_id = ? AND section_type = 'interactive_video' ORDER BY sort_order, created_at").bind(lessonId).all();
    const rows = (olds || []) as any[];
    target = rows.find(r => { try { return JSON.parse(r.content).videoId === replaceWanted; } catch { return false; } }) || null;
    if (!target) {
      target = rows.length ? rows[rows.length - 1] : null;
      warning = target
        ? `The video to replace (${replaceWanted}) was not found in this lesson, so the new video took the place of the lesson's current video instead.`
        : `The video to replace (${replaceWanted}) was not found and the lesson has no video, so the new video was added.`;
      console.warn(`[lesson-videos] ${warning} lesson=${lessonId}`);
    }
  }
  // B8: a replacing video keeps the old video's buttons unless new ones are sent; any that now sit after the end of a shorter video are marked late and stop the publish check.
  let carried: unknown;
  if (target && body.video && body.video.buttons === undefined) { try { carried = JSON.parse(target.content).buttons; } catch { /* no buttons */ } }
  const built = buildVideoContent(carried ? { ...body.video, buttons: carried } : body.video, videoId);
  if (!built.content) return errorResponse(built.error || 'Invalid video', 400);
  const json = JSON.stringify(built.content);
  if (json.length > 60_000) return errorResponse('Video metadata is too large', 413);

  const now = new Date().toISOString();
  let sectionId = crypto.randomUUID();
  if (target) {
    sectionId = target.id;
    await db.prepare('UPDATE academy_lesson_sections SET content = ? WHERE id = ?').bind(json, sectionId).run();
  } else {
    const last = await db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS n FROM academy_lesson_sections WHERE lesson_id = ?').bind(lessonId).first() as any;
    await db.prepare(`INSERT INTO academy_lesson_sections (id, lesson_id, section_type, sort_order, content, is_mandatory, created_at) VALUES (?, ?, 'interactive_video', ?, ?, 1, ?)`)
      .bind(sectionId, lessonId, (last?.n || 0) + 1, json, now).run();
  }
  await logAdminAction(db, admin.email, target ? 'academy.lesson_video.replace' : 'academy.lesson_video.publish', 'lesson', lessonId, { videoId, title: built.content.title, duration: built.content.duration, checkpoints: built.content.checkpoints.length, ...(warning ? { warning } : {}) }, request);
  return corsResponse({ success: true, sectionId, videoId, ...(warning ? { warning } : {}) }, 201);
};

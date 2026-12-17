import { archiveLessonVideos } from './_edgeCases';
import { mediaProblems } from '../../academy/_placeholderMedia';
import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';

interface Env {
  DB?: D1Database;
  ADMIN_JWT_AUDIENCE?: string;
  ENV?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
}

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const result = await verifyAdminRequest(request, env);
  if ('error' in result) return result.error;
  const { context } = result;

  if (!hasPermission(context.admin, 'academy')) {
    return errorResponse('Forbidden — insufficient permissions', 403);
  }

  const { db } = context;
  const url = new URL(request.url);
  const moduleId = url.searchParams.get('moduleId');
  const id = url.searchParams.get('id');

  if (id) {
    const lesson = await db.prepare('SELECT * FROM academy_lessons WHERE id = ?').bind(id).first();
    if (!lesson) return errorResponse('Lesson not found', 404);
    return corsResponse({ lesson });
  }

  if (!moduleId) return errorResponse('Missing moduleId or id', 400);

  const { results } = await db.prepare('SELECT * FROM academy_lessons WHERE module_id = ? ORDER BY sort_order ASC').bind(moduleId).all();

  return corsResponse({ lessons: results });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const result = await verifyAdminRequest(request, env);
  if ('error' in result) return result.error;
  const { context } = result;

  if (!hasPermission(context.admin, 'academy')) {
    return errorResponse('Forbidden — insufficient permissions', 403);
  }

  const { db, admin } = context;

  try {
    const data = await request.json() as any;
    const { module_id, title, content_type, content_body, video_url, video_duration_minutes, pdf_url, is_preview, is_published, drip_days, unlock_date } = data;

    if (!module_id || !title || !content_type) return errorResponse('Missing required fields', 400);
    // A new lesson may be empty while the author builds it, but a placeholder video is never published.
    if (Number(is_published) !== 0) {
      const bad = mediaProblems({ title, content_type, video_url, content_body: content_body ?? null }).find(m => m.includes('placeholder'));
      if (bad) return errorResponse(`${bad} The lesson was not saved as published.`, 422);
    }

    const id = data.id || crypto.randomUUID();

    // Get max sort_order
    const maxRow = await db.prepare('SELECT MAX(sort_order) as maxOrder FROM academy_lessons WHERE module_id = ?').bind(module_id).first() as any;
    const nextOrder = (maxRow?.maxOrder ?? 0) + 1;

    await db.prepare(`
      INSERT INTO academy_lessons (id, module_id, title, content_type, content_body, video_url, video_duration_minutes, pdf_url, sort_order, is_preview, is_published, drip_days, unlock_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id, module_id, title, content_type, content_body || null, video_url || null, video_duration_minutes || null,
      pdf_url || null, nextOrder, is_preview === undefined ? 0 : is_preview, is_published === undefined ? 1 : is_published,
      drip_days ?? null, unlock_date || null
    ).run();

    await logAdminAction(db, admin.email, 'academy.lesson.create', 'lesson', id, { title }, request);

    return corsResponse({ success: true, id });
  } catch (err: any) {
    return errorResponse('Failed to create lesson', 500);
  }
};

export const onRequestPut: PagesFunction<Env> = async ({ request, env }) => {
  const result = await verifyAdminRequest(request, env);
  if ('error' in result) return result.error;
  const { context } = result;

  if (!hasPermission(context.admin, 'academy')) {
    return errorResponse('Forbidden — insufficient permissions', 403);
  }

  const { db, admin } = context;

  try {
    const data = await request.json() as any;
    const { id, module_id, title, content_type, content_body, video_url, video_duration_minutes, pdf_url, sort_order, is_preview, is_published, drip_days, unlock_date } = data;

    if (!id) return errorResponse('Missing lesson id', 400);

    // A lesson that students can see must have real media: no joke or sample video, no empty video lesson.
    if (is_published === undefined || Number(is_published) !== 0) {
      const { results: blocks } = await db.prepare('SELECT section_type, content FROM academy_lesson_sections WHERE lesson_id = ?').bind(id).all();
      const problems = mediaProblems({ title, content_type, video_url, content_body: content_body ?? null, blocks: (blocks || []) as any[] });
      if (problems.length) return errorResponse(`${problems[0]} The lesson was not published.`, 422);
    }

    // module_id is optional — omitted on a normal content save, present when
    // dragging a lesson into a different module in the Curriculum tab.
    if (module_id) {
      await db.prepare(`
        UPDATE academy_lessons
        SET module_id = ?, title = ?, content_type = ?, content_body = ?, video_url = ?, video_duration_minutes = ?, pdf_url = ?, sort_order = ?, is_preview = ?, is_published = ?, drip_days = ?, unlock_date = ?
        WHERE id = ?
      `).bind(
        module_id, title, content_type, content_body || null, video_url || null, video_duration_minutes || null,
        pdf_url || null, sort_order, is_preview === undefined ? 0 : is_preview, is_published === undefined ? 1 : is_published,
        drip_days ?? null, unlock_date || null, id
      ).run();
    } else {
      await db.prepare(`
        UPDATE academy_lessons
        SET title = ?, content_type = ?, content_body = ?, video_url = ?, video_duration_minutes = ?, pdf_url = ?, sort_order = ?, is_preview = ?, is_published = ?, drip_days = ?, unlock_date = ?
        WHERE id = ?
      `).bind(
        title, content_type, content_body || null, video_url || null, video_duration_minutes || null,
        pdf_url || null, sort_order, is_preview === undefined ? 0 : is_preview, is_published === undefined ? 1 : is_published,
        drip_days ?? null, unlock_date || null, id
      ).run();
    }

    await logAdminAction(db, admin.email, 'academy.lesson.update', 'lesson', id, { title }, request);

    return corsResponse({ success: true });
  } catch (err: any) {
    return errorResponse('Failed to update lesson', 500);
  }
};

export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  const result = await verifyAdminRequest(request, env);
  if ('error' in result) return result.error;
  const { context } = result;

  if (!hasPermission(context.admin, 'academy')) {
    return errorResponse('Forbidden — insufficient permissions', 403);
  }

  const { db, admin } = context;
  const url = new URL(request.url);
  const id = url.searchParams.get('id');

  if (!id) return errorResponse('Missing lesson id', 400);

  try {
    // E4: the scripts of a deleted lesson are kept and marked, and the video block goes with the lesson, so nothing stays live with no lesson (N9)
    const archived = await archiveLessonVideos(db, id, admin.email).catch(() => 0);
    await db.prepare('DELETE FROM academy_lessons WHERE id = ?').bind(id).run();
    await logAdminAction(db, admin.email, 'academy.lesson.delete', 'lesson', id, { scriptsKept: archived }, request);

    return corsResponse({ success: true });
  } catch (err: any) {
    return errorResponse('Failed to delete lesson', 500);
  }
};

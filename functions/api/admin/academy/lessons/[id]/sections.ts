import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../../../middleware';
import { replaceSections } from '../../_lessonVersions';
import { validateExercise } from '../../../../academy/_exercises';

interface Env {
  DB?: D1Database;
  ADMIN_JWT_AUDIENCE?: string;
  ENV?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
}

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

// Replaces the entire set of sections for a lesson in one atomic batch —
// deletes the old rows and inserts the new list together, so re-saving a
// lesson's content can never duplicate sections (the previous save path
// only ever inserted, never cleared, so every save doubled the content).
export const onRequestPut: PagesFunction<Env> = async ({ request, env, params }) => {
  const result = await verifyAdminRequest(request, env);
  if ('error' in result) return result.error;
  const { context } = result;

  if (!hasPermission(context.admin, 'academy')) {
    return errorResponse('Forbidden — insufficient permissions', 403);
  }

  const { db, admin } = context;
  const lessonId = params.id as string;
  if (!lessonId) return errorResponse('Missing lesson id', 400);

  try {
    const data = await request.json() as { sections: Array<{ section_type: string; content: string; is_mandatory?: boolean }>; baseAt?: string; force?: boolean };
    const sections = (data.sections || []).map(s => ({ ...s }));

    // Exercises are checked here too, so a bad one cannot reach students however it was saved; the stored form is the cleaned one.
    for (const s of sections) {
      if (s.section_type !== 'exercise') continue;
      let raw: unknown = null;
      try { raw = JSON.parse(s.content); } catch { /* handled below */ }
      const v = validateExercise(raw);
      if (!v.ok) return errorResponse(`An exercise needs fixing: ${v.errors[0]}`, 400);
      s.content = JSON.stringify(v.exercise);
    }

    // R6: someone else saved this lesson after it was opened here. The save is refused (409) unless the editor chose to replace their version;
    // nothing is lost either way, because a save keeps what it replaced in the lesson's history.
    if (typeof data.baseAt === 'string' && !data.force) {
      const cur = await db.prepare('SELECT MAX(created_at) AS at FROM academy_lesson_sections WHERE lesson_id = ?').bind(lessonId).first() as any;
      if (cur?.at && cur.at > data.baseAt) {
        const last = await db.prepare('SELECT created_by FROM academy_lesson_versions WHERE lesson_id = ? AND created_at >= ? ORDER BY created_at DESC LIMIT 1').bind(lessonId, cur.at).first() as any;
        return corsResponse({ error: 'Someone else saved this lesson after you opened it.', conflict: true, savedAt: cur.at, savedBy: last?.created_by || null }, 409);
      }
    }

    // One place writes sections (and keeps the previous blocks as a version first).
    await replaceSections(db, lessonId, sections, admin.email, 'save');

    await logAdminAction(db, admin.email, 'academy.lesson.sections.replace', 'lesson', lessonId, { count: sections.length }, request);

    return corsResponse({ success: true, count: sections.length });
  } catch (err: any) {
    console.error('Failed to replace sections:', err);
    return errorResponse('Failed to save lesson content', 500);
  }
};

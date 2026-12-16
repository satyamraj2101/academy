import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission } from '../middleware';
import { collectPlanFacts } from './_planDb';
import { parseDoc } from './_planChangeDb';
import { buildBoard } from './_board';
import { orderCheck } from './_orderCheck';

interface Env { DB?: D1Database }
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;

// GET /lesson-board?discoveryId=   every lesson of the plan with its text, script and video state, what it waits on and what is out of date.
// Read only: a view of the plan and the real lessons (V5), nothing is copied or stored here.
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  if (!hasPermission(auth.context.admin, 'academy')) return errorResponse('Forbidden', 403);
  const { db } = auth.context;
  const discoveryId = new URL(request.url).searchParams.get('discoveryId') || '';
  if (!ID.test(discoveryId)) return errorResponse('discoveryId is required', 400);
  const d = await db.prepare('SELECT doc, version, course_id, title FROM academy_discovery WHERE id = ?').bind(discoveryId).first() as any;
  if (!d) return errorResponse('Discovery not found', 404);
  const doc = parseDoc(d.doc);
  if (!d.course_id) return corsResponse({ courseId: null, version: d.version, order: orderCheck(doc), board: buildBoard(doc, null, []) });
  const facts = await collectPlanFacts(db, d.course_id);
  if (!facts) return corsResponse({ courseId: d.course_id, version: d.version, board: buildBoard(doc, null, []), error: 'The course no longer exists.' });

  const stale = ((await db.prepare('SELECT lesson_id, kind, reason FROM academy_stale WHERE course_id = ? AND cleared_at IS NULL').bind(d.course_id).all()).results || []) as any[];
  // the start of each lesson's text, for the Text view (first text section only)
  const snip = ((await db.prepare(`
    SELECT s.lesson_id, SUBSTR(s.content, 1, 600) AS head FROM academy_lesson_sections s
    JOIN academy_lessons l ON l.id = s.lesson_id JOIN academy_modules m ON m.id = l.module_id
    WHERE m.course_id = ? AND s.section_type = 'markdown' ORDER BY s.sort_order`).bind(d.course_id).all()).results || []) as any[];
  const snippets: Record<string, string> = {};
  for (const r of snip) if (!snippets[r.lesson_id]) snippets[r.lesson_id] = String(r.head || '').replace(/\s+/g, ' ').trim();

  // the newest script a person approved for each lesson: the text can be drafted from it (ST-I)
  const drafts = ((await db.prepare("SELECT lesson_id, id FROM academy_video_drafts WHERE course_id = ? AND status IN ('approved', 'rendering', 'published') ORDER BY version").bind(d.course_id).all()).results || []) as any[];
  const scripts: Record<string, string> = {};
  for (const r of drafts) scripts[r.lesson_id] = r.id;
  // learner reports nobody has handled yet (wrong, unclear, typo, audio or picture): a rework item on the lesson (M7)
  const fb = ((await db.prepare("SELECT lesson_id, COUNT(*) AS n FROM academy_content_feedback WHERE course_id = ? AND status = 'new' AND category IN ('wrong', 'unclear', 'typo', 'audio_video') GROUP BY lesson_id").bind(d.course_id).all()).results || []) as any[];
  const feedback: Record<string, number> = {};
  for (const r of fb) feedback[r.lesson_id] = Number(r.n) || 0;
  return corsResponse({ courseId: d.course_id, version: d.version, order: orderCheck(doc), board: buildBoard(doc, facts, stale.map(s => ({ lessonId: s.lesson_id, kind: s.kind, reason: s.reason })), snippets, scripts, feedback) });
};

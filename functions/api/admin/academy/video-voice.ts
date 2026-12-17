// GET  /video-voice?courseId=   the course's narrator voice, visual style, lock and pronunciation list
// POST /video-voice { courseId, pronunciations?, voice?, style?, unlock?, reason? }
// X1, X2. The pronunciation list can change at any time and is used by the next voice-over. The voice and style are locked once the first
// script of the course is approved for a video; only a superadmin can unlock them, with a reason, because older videos will not match.
import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { DEFAULT_STYLE, DEFAULT_VOICE, STYLES, VOICES, cleanPronunciations, getCourseVoice, isStyle, isVoice } from './_videoVoice';
import { cleanReason, REASON_NEEDED } from './_overrides';

interface Env { DB?: D1Database }
const ID = /^[\w-]{1,80}$/;

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const view = async (db: D1Database, courseId: string) => {
  const v = await getCourseVoice(db, courseId);
  return { ...v, voice: v.voice || DEFAULT_VOICE, style: v.style || DEFAULT_STYLE, locked: !!v.lockedAt, voices: VOICES, styles: STYLES };
};

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  if (!hasPermission(auth.context.admin, 'academy')) return errorResponse('Forbidden', 403);
  const courseId = new URL(request.url).searchParams.get('courseId') || '';
  if (!ID.test(courseId)) return errorResponse('courseId is required', 400);
  return corsResponse(await view(auth.context.db, courseId));
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let b: any; try { b = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const courseId = typeof b?.courseId === 'string' && ID.test(b.courseId) ? b.courseId : '';
  if (!courseId) return errorResponse('courseId is required', 400);
  const course = await db.prepare('SELECT id FROM academy_courses WHERE id = ?').bind(courseId).first();
  if (!course) return errorResponse('Course not found', 404);
  const cur = await getCourseVoice(db, courseId);
  const now = new Date().toISOString();
  await db.prepare('INSERT OR IGNORE INTO academy_course_voice (course_id, updated_at) VALUES (?, ?)').bind(courseId, now).run();

  if (b?.unlock === true) {
    if (admin.role !== 'superadmin') return errorResponse('Only a superadmin can unlock the voice and style', 403);
    const reason = cleanReason(b?.reason);
    if (!reason) return errorResponse(REASON_NEEDED, 400);
    await db.prepare('UPDATE academy_course_voice SET locked_at = NULL, locked_by = NULL, locked_draft = NULL, updated_by = ?, updated_at = ? WHERE course_id = ?').bind(admin.email, now, courseId).run();
    await logAdminAction(db, admin.email, 'academy.course_voice.unlock', 'course', courseId, { reason, voice: cur.voice, style: cur.style }, request);
    return corsResponse(await view(db, courseId));
  }

  const sets: string[] = [], vals: unknown[] = [];
  if (b?.pronunciations !== undefined) {
    const c = cleanPronunciations(b.pronunciations);
    if ('error' in c) return errorResponse(c.error, 400);
    sets.push('pronunciations = ?'); vals.push(JSON.stringify(c.list));
  }
  for (const [field, ok] of [['voice', isVoice], ['style', isStyle]] as const) {
    if (b?.[field] === undefined) continue;
    if (!ok(b[field])) return errorResponse(`Unknown ${field}`, 400);
    const have = cur[field] || (field === 'voice' ? DEFAULT_VOICE : DEFAULT_STYLE);
    if (cur.lockedAt && b[field] !== have) return corsResponse({ error: `The ${field} is locked because this course already has an approved video script. Videos made with another ${field} would not match.`, locked: true }, 409);
    sets.push(`${field} = ?`); vals.push(b[field]);
  }
  if (!sets.length) return errorResponse('Nothing to change', 400);
  await db.prepare(`UPDATE academy_course_voice SET ${sets.join(', ')}, updated_by = ?, updated_at = ? WHERE course_id = ?`).bind(...vals, admin.email, now, courseId).run();
  await logAdminAction(db, admin.email, 'academy.course_voice.update', 'course', courseId, { fields: sets.map(s => s.split(' ')[0]) }, request);
  return corsResponse(await view(db, courseId));
};

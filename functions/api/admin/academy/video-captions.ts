import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { buildVideoContent, parseVideoContent } from '../../academy/_interactiveVideo';
import { captionsFromScript } from './_captionsFromScript';

interface Env { DB?: D1Database; ASSETS_BUCKET?: R2Bucket }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;

/**
 * POST { courseId, apply? }  Gives captions to every video of the course that has none (no timed captions, no caption file, no plain copy of a captioned picture) but has a saved script:
 * the captions are worked out from the script and the video's chapter times. Without `apply` it only says what it would do. Nothing is rendered and no model is used (Q9).
 */
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const courseId = String(body?.courseId || '');
  if (!ID.test(courseId)) return errorResponse('courseId is required', 400);
  const apply = body?.apply === true;
  const { results } = await db.prepare("SELECT s.id AS sid, s.content, l.id AS lid, l.title FROM academy_lesson_sections s JOIN academy_lessons l ON l.id = s.lesson_id JOIN academy_modules m ON m.id = l.module_id WHERE m.course_id = ? AND s.section_type = 'interactive_video' ORDER BY m.sort_order, l.sort_order").bind(courseId).all();
  const out: { lesson: string; status: 'fixed' | 'would_fix' | 'has_captions' | 'no_script' | 'unreadable' | 'partial'; cues?: number; note?: string }[] = [];
  for (const r of (results || []) as any[]) {
    const v = parseVideoContent(r.content);
    if (!v) { out.push({ lesson: r.title, status: 'unreadable' }); continue; }
    if ((v.captions && v.captions.length) || v.captionsSrc || v.srcPlain) { out.push({ lesson: r.title, status: 'has_captions' }); continue; }
    const key = v.scriptSrc && v.scriptSrc.startsWith('/api/assets/') ? decodeURIComponent(v.scriptSrc.slice('/api/assets/'.length).split('?')[0]) : '';
    if (!key || !env.ASSETS_BUCKET) { out.push({ lesson: r.title, status: 'no_script', note: 'This video has no saved script, so its words are not known. Make the video again to get captions.' }); continue; }
    let script: any = null;
    try { script = JSON.parse(await (await env.ASSETS_BUCKET.get(key))?.text() || 'null'); } catch { /* unreadable */ }
    const made = captionsFromScript(script, v.chapters, v.duration);
    if (!made.captions.length) { out.push({ lesson: r.title, status: 'unreadable', note: 'The saved script could not be read.' }); continue; }
    if (apply) {
      const built = buildVideoContent({ ...v, captions: made.captions }, v.videoId);
      if (!built.content) { out.push({ lesson: r.title, status: 'unreadable', note: built.error }); continue; }
      await db.prepare('UPDATE academy_lesson_sections SET content = ? WHERE id = ?').bind(JSON.stringify(built.content), r.sid).run();
      await logAdminAction(db, admin.email, 'academy.lesson_video.captions_from_script', 'lesson', r.lid, { cues: made.captions.length }, request);
    }
    out.push({ lesson: r.title, status: made.unmatched.length ? 'partial' : apply ? 'fixed' : 'would_fix', cues: made.captions.length, ...(made.unmatched.length ? { note: `${made.unmatched.length} scene(s) could not be matched to a chapter and have no captions.` } : {}) });
  }
  return corsResponse({ applied: apply, videos: out, fixed: out.filter(x => x.status === 'fixed' || x.status === 'partial').length, wouldFix: out.filter(x => x.status === 'would_fix').length, noScript: out.filter(x => x.status === 'no_script').length });
};

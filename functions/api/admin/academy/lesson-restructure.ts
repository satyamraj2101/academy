import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { replaceSections } from './_lessonVersions';
import { propose, isConnector } from './_planChangeDb';
import { parseDoc } from './_planChangeDb';
import { MAX_MERGE, MAX_PARTS, distribute, mergeDocLessons, partsOf, splitDocLesson, type Block } from './_restructure';

interface Env { DB?: D1Database }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;
const marks = (n: number) => Array(n).fill('?').join(', ');

const lessonsIn = async (db: D1Database, courseId: string, ids: string[]) => {
  const { results } = await db.prepare(`SELECT l.*, m.sort_order AS module_order FROM academy_lessons l JOIN academy_modules m ON m.id = l.module_id WHERE m.course_id = ? AND l.id IN (${marks(ids.length)}) ORDER BY m.sort_order, l.sort_order`).bind(courseId, ...ids).all();
  return (results || []) as any[];
};
const blocksOf = async (db: D1Database, lessonId: string) => {
  const { results } = await db.prepare('SELECT section_type, content, is_mandatory FROM academy_lesson_sections WHERE lesson_id = ? ORDER BY sort_order').bind(lessonId).all();
  return (results || []) as unknown as Block[];
};
/** A script being written or a video being made would land on a lesson that no longer holds what it was made from. */
const busy = async (db: D1Database, ids: string[]) => !!(
  await db.prepare(`SELECT id FROM academy_video_drafts WHERE lesson_id IN (${marks(ids.length)}) AND status IN ('writing', 'rendering') LIMIT 1`).bind(...ids).first()
  || await db.prepare(`SELECT id FROM academy_ai_jobs WHERE status IN ('queued', 'running') AND json_extract(payload, '$.lessonId') IN (${marks(ids.length)}) LIMIT 1`).bind(...ids).first()
);

/**
 * The plan (course discovery) of this course follows, so a later "send the plan to the course" does not bring the old lessons back. A person's merge or split changes the plan at once.
 * An outside AI's (T8) is kept as a proposal instead: the lessons in the course change now, and the plan change waits for a person to approve it.
 */
async function updatePlan(db: D1Database, courseId: string, by: string, change: (doc: any) => any, connector = false): Promise<boolean | { proposed: string | null }> {
  const d = await db.prepare('SELECT id, doc, version FROM academy_discovery WHERE course_id = ? LIMIT 1').bind(courseId).first() as any;
  if (!d) return false;
  let doc: any; try { doc = JSON.parse(d.doc); } catch { return false; }
  const next = change(doc);
  if (next === doc) return false;
  if (connector) {
    const p = await propose(db, { discoveryId: d.id, source: 'mcp', after: parseDoc(JSON.stringify(next)), actor: by, why: 'Lessons were merged or split in the course' });
    return { proposed: 'id' in p ? p.id : null };
  }
  await db.prepare('UPDATE academy_discovery SET doc = ?, version = ?, updated_by = ?, updated_at = ? WHERE id = ? AND version = ?').bind(JSON.stringify(next), d.version + 1, by, new Date().toISOString(), d.id, d.version).run();
  return true;
}
const planItem = (doc: any, lessonId: string) => doc.modules.flatMap((m: any) => m.lessons).find((l: any) => l.lessonId === lessonId);

// POST { action: 'merge', courseId, targetId, lessonIds, title?, confirm? }
// POST { action: 'split', courseId, lessonId, titles, assign }        assign[i]: which lesson part i of the lesson goes to (0 stays)
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const courseId = typeof body?.courseId === 'string' && ID.test(body.courseId) ? body.courseId : '';
  if (!courseId) return errorResponse('courseId is required', 400);

  if (body.action === 'merge') {
    const targetId = String(body.targetId || '');
    const others = [...new Set<string>((Array.isArray(body.lessonIds) ? body.lessonIds : []).filter((x: unknown) => typeof x === 'string' && ID.test(x) && x !== targetId))];
    if (!ID.test(targetId) || !others.length || others.length >= MAX_MERGE) return errorResponse(`Choose 2 to ${MAX_MERGE} lessons to merge.`, 400);
    const ids = [targetId, ...others];
    const lessons = await lessonsIn(db, courseId, ids);
    if (lessons.length !== ids.length) return errorResponse('A lesson was not found in this course. Reload the page.', 404);
    if (await busy(db, ids)) return errorResponse('A script or video is being made for one of these lessons. Wait for it to finish.', 409);

    const learners = await db.prepare(`SELECT COUNT(DISTINCT user_id) AS n FROM academy_lesson_progress WHERE lesson_id IN (${marks(others.length)})`).bind(...others).first() as any;
    if (learners?.n && body.confirm !== true) return corsResponse({ error: `${learners.n} learner${learners.n === 1 ? ' has' : 's have'} progress on the lessons that will be removed. It is lost if you merge.`, learners: learners.n }, 409);

    const blocks: Block[] = [];
    for (const l of lessons) {                                              // course order
      const own = await blocksOf(db, l.id);
      // an old lesson without blocks keeps its text and links
      const old = [l.content_body, l.video_url && `[Video](${l.video_url})`, l.pdf_url && `[PDF](${l.pdf_url})`].filter(Boolean).join('\n\n');
      blocks.push(...(own.length ? own : old ? [{ section_type: 'markdown', content: old, is_mandatory: 0 }] : []));
    }
    await replaceSections(db, targetId, blocks, admin.email, 'save');

    const target = lessons.find(l => l.id === targetId);
    const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 200) : target.title;
    const minutes = lessons.reduce((n, l) => n + (Number(l.video_duration_minutes) || 0), 0);
    const inOthers = marks(others.length);
    // the kept lesson's own scripts stay the newest, so the studio goes on showing them
    const top = await db.prepare(`SELECT MAX(version) AS v FROM academy_video_drafts WHERE lesson_id IN (${inOthers})`).bind(...others).first() as any;
    const move = (table: string, how = '') => db.prepare(`UPDATE ${how} ${table} SET lesson_id = ? WHERE lesson_id IN (${inOthers})`).bind(targetId, ...others);
    await db.batch([
      db.prepare('UPDATE academy_lessons SET title = ?, video_duration_minutes = ? WHERE id = ?').bind(title, minutes || null, targetId),
      db.prepare('UPDATE academy_video_drafts SET version = version + ? WHERE lesson_id = ?').bind((top?.v as number) || 0, targetId),
      move('academy_video_drafts'), move('academy_assignments'), move('academy_discussions'), move('academy_lesson_knowledge_checks'), move('academy_content_feedback'), move('academy_video_progress'),
      // one row per learner (or language) per lesson: where the kept lesson already has one, that one stays
      move('academy_lesson_notes', 'OR IGNORE'), move('academy_exercise_progress', 'OR IGNORE'), move('academy_video_locales', 'OR IGNORE'),
      db.prepare(`DELETE FROM academy_lesson_progress WHERE lesson_id IN (${inOthers})`).bind(...others),
      db.prepare(`DELETE FROM academy_lessons WHERE id IN (${inOthers})`).bind(...others),
    ]);
    const plan = await updatePlan(db, courseId, admin.email, doc => {
      const t = planItem(doc, targetId), o = others.map(id => planItem(doc, id)).filter(Boolean);
      return t && o.length ? mergeDocLessons(doc, t.id, o.map((x: any) => x.id), title) : doc;
    }, isConnector(request, admin));
    await logAdminAction(db, admin.email, 'academy.lesson.merge', 'lesson', targetId, { merged: others }, request);
    return corsResponse({ ok: true, lessonId: targetId, removed: others.length, plan });
  }

  if (body.action === 'split') {
    const lessonId = typeof body.lessonId === 'string' && ID.test(body.lessonId) ? body.lessonId : '';
    const titles: string[] = (Array.isArray(body.titles) ? body.titles : []).map((t: unknown) => String(t || '').trim().slice(0, 200));
    if (!lessonId || !titles.length || titles.length >= MAX_PARTS || titles.some(t => !t)) return errorResponse(`Give a title to each new lesson (at most ${MAX_PARTS - 1}).`, 400);
    const [lesson] = await lessonsIn(db, courseId, [lessonId]);
    if (!lesson) return errorResponse('Lesson not found in this course', 404);
    if (await busy(db, [lessonId])) return errorResponse('A script or video is being made for this lesson. Wait for it to finish.', 409);
    const blocks = await blocksOf(db, lessonId);
    const assign: number[] = Array.isArray(body.assign) ? body.assign.map(Number) : [];
    if (assign.length !== partsOf(blocks).length || assign.some(n => !Number.isInteger(n) || n < 0 || n > titles.length)) return errorResponse('The lesson changed since you opened it. Open the split again.', 409);
    const out = distribute(blocks, assign, titles.length + 1);
    if (out.some(x => !x.length)) return errorResponse('Every lesson needs at least one part. Move something into each, or remove the empty one.', 400);

    const newIds = titles.map(() => crypto.randomUUID());
    await db.batch([
      db.prepare('UPDATE academy_lessons SET sort_order = sort_order + ? WHERE module_id = ? AND sort_order > ?').bind(titles.length, lesson.module_id, lesson.sort_order),
      ...titles.map((t, k) => db.prepare('INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_preview, is_published, drip_days, unlock_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(newIds[k], lesson.module_id, t, lesson.content_type, lesson.sort_order + k + 1, 0, lesson.is_published, lesson.drip_days ?? null, lesson.unlock_date ?? null)),
    ]);
    for (let k = 0; k < titles.length; k++) await replaceSections(db, newIds[k], out[k + 1], admin.email, 'save');
    await replaceSections(db, lessonId, out[0], admin.email, 'save');       // keeps the whole lesson as it was in its history

    // a video that moved takes its script, languages and watch history with it
    for (let k = 0; k < titles.length; k++) for (const b of out[k + 1]) {
      if (b.section_type !== 'interactive_video') continue;
      let videoId = ''; try { videoId = String(JSON.parse(b.content)?.videoId || ''); } catch { /* unreadable */ }
      if (!videoId) continue;
      await db.batch(['academy_video_drafts', 'academy_video_locales', 'academy_video_progress'].map(t => db.prepare(`UPDATE ${t} SET lesson_id = ? WHERE lesson_id = ? AND video_id = ?`).bind(newIds[k], lessonId, videoId)));
    }
    const plan = await updatePlan(db, courseId, admin.email, doc => {
      const t = planItem(doc, lessonId);
      return t ? splitDocLesson(doc, t.id, titles, [], [], newIds) : doc;     // the plan's own lines stay with the first lesson
    }, isConnector(request, admin));
    await logAdminAction(db, admin.email, 'academy.lesson.split', 'lesson', lessonId, { created: newIds }, request);
    return corsResponse({ ok: true, lessonIds: [lessonId, ...newIds], plan });
  }

  return errorResponse('action must be merge or split', 400);
};

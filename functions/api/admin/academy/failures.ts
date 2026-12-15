import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { explain, failureItems, repeatedRenders, summarize, type JobRow } from './_failures';
import { ALLOW_PAID, PAUSE_ALL, addEvent, getSwitches, pauseCourseKey, setSwitch } from './_engineSwitches';
import { freeCreditUsd } from './_aiBudget';
import { RENDER_JOB } from './_videoWorkflow';

interface Env { DB?: D1Database }
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();
const ID = /^[\w-]{1,80}$/;
const J = <T,>(s: unknown, d: T): T => { try { return s ? JSON.parse(String(s)) as T : d; } catch { return d; } };

// GET  /failures?courseId=   what stopped (in plain words, with one next step), what waits for free quota, what is parked or stuck, lessons rendered too often,
//                            videos that could not be rebuilt, the pause switches, the last day in one summary, and what happened since this admin last looked
// POST /failures { action: 'pause', scope: 'all' | 'course', courseId?, reason? }     stops writing, review and rendering at once; nothing is lost
//                { action: 'resume', scope, courseId? }                               a person switches it back on
//                { action: 'seen' }                                                   this admin has read the feed
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { db, admin } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  const q = new URL(request.url).searchParams;
  const courseId = q.get('courseId') || '';
  if (courseId && !ID.test(courseId)) return errorResponse('Invalid courseId', 400);
  const now = new Date();
  const since = new Date(now.getTime() - 72 * 3600_000).toISOString();

  const rows = (((await db.prepare("SELECT id, type, status, error, attempts, run_after, locked_until, created_at, finished_at, payload FROM academy_ai_jobs WHERE created_at >= ? OR status IN ('queued', 'running') ORDER BY created_at DESC LIMIT 600").bind(since).all()).results) || []) as any[];
  const jobs: JobRow[] = rows.map(r => ({ ...r, payload: J<any>(r.payload, {}) }));
  const scoped = courseId ? jobs.filter(j => j.payload?.courseId === courseId) : jobs;

  const titles = new Map<string, string>();
  const lessonIds = [...new Set(failureItems(scoped, now).map(i => i.lessonId).filter(Boolean))];
  for (let i = 0; i < lessonIds.length; i += 50) {
    const part = lessonIds.slice(i, i + 50);
    for (const r of (((await db.prepare(`SELECT id, title FROM academy_lessons WHERE id IN (${part.map(() => '?').join(',')})`).bind(...part).all()).results) || []) as any[]) titles.set(r.id, r.title);
  }
  const items: (ReturnType<typeof failureItems>[number] & { lessonTitle: string })[] = failureItems(scoped, now).map(i => ({ ...i, lessonTitle: titles.get(i.lessonId) || '' }));
  // a draft that failed and has no newer draft is still a failure, however long ago (older than the job window)
  const failedDrafts = (((await db.prepare(`SELECT d.id, d.course_id, d.lesson_id, d.error, d.updated_at, l.title FROM academy_video_drafts d LEFT JOIN academy_lessons l ON l.id = d.lesson_id
    WHERE d.status = 'failed' ${courseId ? 'AND d.course_id = ?' : ''} AND d.version = (SELECT MAX(x.version) FROM academy_video_drafts x WHERE x.lesson_id = d.lesson_id AND x.status != 'superseded') ORDER BY d.updated_at DESC LIMIT 100`).bind(...(courseId ? [courseId] : [])).all()).results) || []) as any[];
  for (const d of failedDrafts) {
    if (items.some(i => i.lessonId === d.lesson_id && i.state !== 'waiting')) continue;
    items.push({ jobId: d.id, lessonId: d.lesson_id, courseId: d.course_id, type: 'draft', state: 'failed', at: d.updated_at, resumesAt: null, attempts: 1, lessonTitle: d.title || '', ...explain(d.error, '') });
  }

  // C4: renders per lesson
  const renderRows = (((await db.prepare("SELECT json_extract(payload, '$.lessonId') AS lesson_id, COUNT(*) AS n FROM academy_ai_jobs WHERE type = ? AND status IN ('done', 'failed') " + (courseId ? "AND json_extract(payload, '$.courseId') = ? " : '') + 'GROUP BY lesson_id HAVING n > 3').bind(RENDER_JOB, ...(courseId ? [courseId] : [])).all()).results) || []) as any[];
  const rt = new Map<string, string>();
  for (const r of renderRows) { const t = (await db.prepare('SELECT title FROM academy_lessons WHERE id = ?').bind(r.lesson_id).first()) as any; rt.set(r.lesson_id, t?.title || ''); }
  const repeats = repeatedRenders(renderRows.map(r => ({ lessonId: r.lesson_id, title: rt.get(r.lesson_id) || '', n: Number(r.n) })));

  // F8: a live video whose script was not kept cannot be rebuilt
  const unrebuildable: { lessonId: string; title: string }[] = [];
  if (courseId) {
    const vids = (((await db.prepare("SELECT l.id AS lesson_id, l.title, s.content FROM academy_lesson_sections s JOIN academy_lessons l ON l.id = s.lesson_id JOIN academy_modules m ON m.id = l.module_id WHERE m.course_id = ? AND s.section_type = 'interactive_video'").bind(courseId).all()).results) || []) as any[];
    for (const v of vids) {
      const c = J<any>(v.content, {});
      const has = c?.scriptSrc || c?.videoId ? await db.prepare("SELECT 1 AS x FROM academy_video_drafts WHERE lesson_id = ? AND script IS NOT NULL AND (video_id = ? OR status = 'published') LIMIT 1").bind(v.lesson_id, c?.videoId || '').first() : null;
      if (!has && !c?.scriptSrc) unrebuildable.push({ lessonId: v.lesson_id, title: v.title });
    }
  }

  const sw = await getSwitches(db);
  const paused = { all: sw.some(s => s.key === PAUSE_ALL), allReason: sw.find(s => s.key === PAUSE_ALL)?.reason || '', courses: sw.filter(s => s.key.startsWith('pause:course:')).map(s => s.key.slice('pause:course:'.length)) };
  const isPaused = paused.all || (!!courseId && paused.courses.includes(courseId));

  const seen = (await db.prepare('SELECT seen_at FROM academy_admin_seen WHERE admin_email = ?').bind(admin.email).first()) as any;
  const feedRows = (((await db.prepare(`SELECT id, at, kind, level, course_id, lesson_id, text FROM academy_engine_events ${courseId ? 'WHERE course_id = ?' : ''} ORDER BY at DESC LIMIT 40`).bind(...(courseId ? [courseId] : [])).all()).results) || []) as any[];
  const unseen = feedRows.filter(e => !seen?.seen_at || e.at > seen.seen_at);

  const allowPaid = sw.some(x => x.key === ALLOW_PAID) || (env as any)?.MODAL_ALLOW_PAID === '1';
  return corsResponse({
    spend: { allowPaid, freeCreditUsd: freeCreditUsd(env as any), by: sw.find(x => x.key === ALLOW_PAID)?.set_by || null, reason: sw.find(x => x.key === ALLOW_PAID)?.reason || '' },
    paused, isPaused, items, repeats, unrebuildable, summary: summarize(scoped, now, isPaused),
    feed: feedRows, unseen: unseen.length, unseenErrors: unseen.filter(e => e.level === 'error').length,
    backup: { note: 'The database keeps 30 days of point-in-time history (D1 Time Travel). Each draft keeps its script with the video made from it.', unrebuildableCount: unrebuildable.length },
  });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }

  if (body?.action === 'seen') {
    await db.prepare('INSERT INTO academy_admin_seen (admin_email, seen_at) VALUES (?, ?) ON CONFLICT(admin_email) DO UPDATE SET seen_at = excluded.seen_at').bind(admin.email, new Date().toISOString()).run();
    return corsResponse({ ok: true });
  }
  // C1, C2: spending is zero unless a person switches paid use on; the AI engine and a connector acting as a person never do
  if (body?.action === 'allow-paid') {
    if (admin.role === 'service' || request.headers.get('X-Acting-As')) return errorResponse('Paid use is switched on by a person in the admin panel.', 403);
    const on = body.on === true, why = typeof body.reason === 'string' ? body.reason.replace(/\s+/g, ' ').trim() : '';
    if (on && why.length < 5) return errorResponse('Say why paid use is needed. The reason is kept.', 400);
    await setSwitch(db, ALLOW_PAID, on, admin.email, why);
    await addEvent(db, { kind: on ? 'paid_on' : 'paid_off', level: on ? 'warn' : 'info', text: `Paid use was switched ${on ? 'ON' : 'off'} by ${admin.email}${why ? `: ${why}` : ''}. ${on ? 'Renders may now go past the free Modal credit.' : 'Spending is zero again.'}` });
    await logAdminAction(db, admin.email, `academy.engine.paid_${on ? 'on' : 'off'}`, 'engine', 'all', { reason: why }, request);
    return corsResponse({ ok: true, allowPaid: on });
  }
  if (body?.action !== 'pause' && body?.action !== 'resume') return errorResponse('Unknown action', 400);
  const courseId = typeof body.courseId === 'string' && ID.test(body.courseId) ? body.courseId : '';
  if (body.scope !== 'all' && !(body.scope === 'course' && courseId)) return errorResponse('Say what to pause: scope "all", or "course" with a courseId.', 400);
  // anyone may stop the engine in a hurry; only a person starts it again (N2)
  if (body.action === 'resume' && (admin.role === 'service' || request.headers.get('X-Acting-As'))) return errorResponse('The engine is switched back on by a person in the admin panel.', 403);
  const key = body.scope === 'all' ? PAUSE_ALL : pauseCourseKey(courseId);
  const reason = typeof body.reason === 'string' ? body.reason : '';
  await setSwitch(db, key, body.action === 'pause', admin.email, reason);
  await addEvent(db, { kind: body.action === 'pause' ? 'paused' : 'resumed', level: body.action === 'pause' ? 'warn' : 'info', courseId: courseId || null,
    text: `${body.scope === 'all' ? 'The whole engine' : 'This course'} was ${body.action === 'pause' ? 'paused' : 'switched back on'} by ${admin.email}${reason ? `: ${reason}` : ''}. ${body.action === 'pause' ? 'Waiting jobs stay queued and nothing is lost.' : 'Waiting jobs start again.'}` });
  await logAdminAction(db, admin.email, `academy.engine.${body.action}`, body.scope === 'all' ? 'engine' : 'course', courseId || 'all', { reason }, request);
  return corsResponse({ ok: true, paused: body.action === 'pause' });
};

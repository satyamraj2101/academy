import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { cleanAccount, kickAll, withAccount } from './_videoEdit';
import { withWorkspaces } from './_workspaceVault';
import { effectiveBudget, freeCreditMessage, overBudgetMessage, wouldExceed, estimateUsdByLength } from './_aiBudget';
import { renderUsdFor, scriptMinutes } from './_aiEngine';
import { ALLOW_PAID, isOn } from './_engineSwitches';
import { SCRIPT_JOB, RENDER_JOB, REVIEW_JOB, briefProgress, blockingOf, canMove, reviewPending, validateWrite, type BriefRow } from './_videoWorkflow';
import { applyScriptEdit, isStageScript } from './_scriptEdit';
import { TRANSLATE_JOB, VOICE_JOB } from './_locales';
import { scriptGate, textFromScript } from './_videoFirst';
import { realChars } from './_courseChecklist';
import { replaceSections } from './_lessonVersions';
import { parseDoc } from './_planChangeDb';
import { cleanTags } from './_memory';
import { cleanReason, recordOverride, REASON_NEEDED } from './_overrides';
import { legalFlags, scriptParts, withLegalFlags } from './_legalSafety';
import { forRunner, getCourseVoice, lockIfFirst } from './_videoVoice';

interface Env { DB?: D1Database; ASSETS_BUCKET?: R2Bucket; MODAL_JOBS_URL?: string; MODAL_JOBS_TOKEN?: string }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;
const MIN_TEXT = 120;                 // the script needs this much lesson text to work from, or a complete lesson record in the plan (ST-G)
const MAX_BATCH = 60;
const MAX_JSON = 450_000;             // one JSON column; D1 rows are limited to 1 MB
const J = (s: string | null | undefined) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

const LIST_COLS = 'id, course_id, lesson_id, version, status, error, note, brief_chars, based_on, created_by, created_at, updated_at, approved_by, approved_at, video_id, published_at, job_id, review';
const shape = (r: any) => (r ? { ...r, review: J(r.review) } : r);
const full = (r: any) => (r ? { ...r, script: J(r.script), parts: J(r.parts), plan: J(r.plan), review: J(r.review), feedback: J(r.feedback) } : r);

async function lessonInfo(db: D1Database, courseId: string, lessonId: string) {
  const l = await db.prepare('SELECT l.id, l.title FROM academy_lessons l JOIN academy_modules m ON m.id = l.module_id WHERE l.id = ? AND m.course_id = ?').bind(lessonId, courseId).first() as any;
  if (!l) return null;
  const { results } = await db.prepare("SELECT section_type, content FROM academy_lesson_sections WHERE lesson_id = ? AND section_type IN ('markdown', 'interactive_video') ORDER BY sort_order").bind(lessonId).all();
  let chars = 0, videoId = '';
  for (const s of (results || []) as any[]) {
    if (s.section_type === 'markdown') chars += realChars(String(s.content || ''));
    else { try { videoId = JSON.parse(s.content)?.videoId || videoId; } catch { /* not a video block we can read */ } }
  }
  return { id: l.id as string, title: l.title as string, chars, videoId };
}

/** The lesson's record in the course plan (summary, goals, key points), or null when the course has no plan or the plan does not know the lesson. */
async function planRecord(db: D1Database, courseId: string, lessonId: string) {
  const row = await db.prepare('SELECT doc FROM academy_discovery WHERE course_id = ? ORDER BY updated_at DESC LIMIT 1').bind(courseId).first() as any;
  if (!row) return null;
  for (const m of parseDoc(row.doc).modules) for (const l of m.lessons) if (l.lessonId === lessonId) return l;
  return null;
}

/** Everything the lesson material itself says (text, plan record), so a case or statute it names is allowed and one it never mentions is flagged (Q6). */
export async function groundText(db: D1Database, courseId: string, lessonId: string): Promise<string> {
  const parts: string[] = [];
  const { results } = await db.prepare("SELECT content FROM academy_lesson_sections WHERE lesson_id = ? AND section_type = 'markdown'").bind(lessonId).all();
  for (const r of (results || []) as any[]) parts.push(String(r.content || ''));
  const l = await planRecord(db, courseId, lessonId);
  if (l) parts.push(l.title, l.summary, ...l.objectives, ...l.keyPoints, l.mistake, l.example, l.include, l.notes);
  const d = await db.prepare('SELECT doc FROM academy_discovery WHERE course_id = ? ORDER BY updated_at DESC LIMIT 1').bind(courseId).first() as any;
  if (d) { const doc = parseDoc(d.doc); parts.push(...doc.glossary.map(g => `${g.term} ${g.definition}`), ...doc.requirements.facts, ...doc.requirements.must); }
  return parts.join('\n');
}

/** The video students watch now (the lesson's own video block, not the newest draft marked published). */
async function liveVideo(db: D1Database, lessonId: string, draftVideoId: string | null) {
  const { results } = await db.prepare("SELECT content FROM academy_lesson_sections WHERE lesson_id = ? AND section_type = 'interactive_video' ORDER BY sort_order").bind(lessonId).all();
  const videos = ((results || []) as any[]).map(s => J(s.content)).filter(v => typeof v?.src === 'string' && Array.isArray(v.chapters));
  // A lesson can hold more than one video: take the one made from this version, else the first.
  const mine = draftVideoId ? videos.find(v => v.videoId === draftVideoId) : undefined;
  const v = mine || videos[0];
  return v ? { src: v.src as string, chapters: v.chapters.map((c: any) => ({ id: c.id, start: c.start, end: c.end })), isThisVersion: !!mine } : null;
}

/** The creator must have answered the required questions before anything is written. */
async function briefGate(db: D1Database, courseId: string) {
  const { results } = await db.prepare('SELECT lesson_id, qkey, question, answer, skipped, required FROM academy_course_briefs WHERE course_id = ?').bind(courseId).all();
  const rows = (results || []) as unknown as BriefRow[];
  if (!rows.length) return { ok: false as const, missing: [{ qkey: 'audience', question: 'Open the course brief and answer the required questions first.' }], unanswered: 0 };
  const p = briefProgress(rows);
  return p.missingRequired.length ? { ok: false as const, missing: p.missingRequired, unanswered: p.unanswered } : { ok: true as const, unanswered: p.unanswered };
}

/** One draft and its job, created together. Returns the ids. */
async function startWrite(db: D1Database, admin: { email: string }, req: { courseId: string; lessonId: string; note: string; feedback: unknown[]; basedOn: string; feedbackIds: string[]; account?: string }) {
  const now = new Date().toISOString();
  const last = await db.prepare('SELECT MAX(version) AS v FROM academy_video_drafts WHERE lesson_id = ?').bind(req.lessonId).first() as any;
  const draftId = crypto.randomUUID(), jobId = crypto.randomUUID();
  const payload = JSON.stringify(withAccount({ courseId: req.courseId, lessonId: req.lessonId, draftId, note: req.note, feedback: req.feedback, basedOn: req.basedOn }, req.account || ''));
  await db.batch([
    db.prepare("INSERT INTO academy_video_drafts (id, course_id, lesson_id, version, status, note, feedback, based_on, job_id, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'writing', ?, ?, ?, ?, ?, ?, ?)")
      .bind(draftId, req.courseId, req.lessonId, ((last?.v as number) || 0) + 1, req.note || null, req.feedback.length ? JSON.stringify(req.feedback) : null, req.basedOn || null, jobId, admin.email, now, now),
    db.prepare("INSERT INTO academy_ai_jobs (id, type, status, payload, progress, created_by, created_at) VALUES (?, ?, 'queued', ?, '{\"step\":\"queued\",\"done\":0,\"total\":0}', ?, ?)")
      .bind(jobId, SCRIPT_JOB, payload, admin.email, now),
    ...req.feedbackIds.map(fid => db.prepare("UPDATE academy_content_feedback SET status = 'in_revision', draft_id = ?, handled_by = ?, handled_at = ? WHERE id = ? AND course_id = ?").bind(draftId, admin.email, now, fid, req.courseId)),
  ]);
  return { draftId, jobId };
}

const busyLesson = async (db: D1Database, lessonId: string) => {
  const d = await db.prepare("SELECT id FROM academy_video_drafts WHERE lesson_id = ? AND status IN ('writing', 'rendering')").bind(lessonId).first();
  if (d) return true;
  const j = await db.prepare(`SELECT id FROM academy_ai_jobs WHERE status IN ('queued', 'running') AND type IN ('lesson_video_edit', '${SCRIPT_JOB}', '${RENDER_JOB}', '${TRANSLATE_JOB}', '${VOICE_JOB}') AND json_extract(payload, '$.lessonId') = ?`).bind(lessonId).first();
  return !!j;
};

const wake = (env: Env, waitUntil: (p: Promise<unknown>) => void, account = '') => kickAll(env as any, waitUntil, account) > 0;

// GET /video-drafts?id=            one draft with its script, plan and review
// GET /video-drafts?lessonId=      the versions of a lesson's script, newest first
// GET /video-drafts?courseId=      the newest draft of every lesson of a course (the pipeline view)
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  if (!hasPermission(auth.context.admin, 'academy')) return errorResponse('Forbidden', 403);
  const { db } = auth.context;
  const p = new URL(request.url).searchParams;
  const id = p.get('id'), lessonId = p.get('lessonId'), courseId = p.get('courseId');
  if (id) {
    if (!ID.test(id)) return errorResponse('Bad id', 400);
    const row = await db.prepare('SELECT * FROM academy_video_drafts WHERE id = ?').bind(id).first() as any;
    // X1, X2: the course's voice, style and pronunciation list go with every draft, so the video engine speaks it the course's way
    return row ? corsResponse({ ...full(row), video: await liveVideo(db, row.lesson_id, row.video_id), courseVoice: forRunner(await getCourseVoice(db, row.course_id)) }) : errorResponse('Draft not found', 404);
  }
  if (lessonId) {
    if (!ID.test(lessonId)) return errorResponse('Bad lessonId', 400);
    const { results } = await db.prepare(`SELECT ${LIST_COLS} FROM academy_video_drafts WHERE lesson_id = ? ORDER BY version DESC LIMIT 12`).bind(lessonId).all();
    return corsResponse((results || []).map(shape));
  }
  if (courseId) {
    if (!ID.test(courseId)) return errorResponse('Bad courseId', 400);
    const { results } = await db.prepare(`
      SELECT ${LIST_COLS} FROM academy_video_drafts d
      WHERE course_id = ? AND status != 'superseded' AND version = (SELECT MAX(version) FROM academy_video_drafts x WHERE x.lesson_id = d.lesson_id AND x.status != 'superseded')
      ORDER BY created_at
    `).bind(courseId).all();
    return corsResponse((results || []).map(shape));
  }
  return errorResponse('Send id, lessonId or courseId', 400);
};

// POST /video-drafts { action: 'write' | 'write-all' | 'approve' | 'reject' | 'edit' | 'import' | 'dismiss', ... }
export const onRequestPost: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  env = await withWorkspaces(env as any, db) as any;   // workspaces stored on the AI Engine page
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  // Which Modal account should do the work of this request (empty = any). Only actions that start a job use it.
  const acct = cleanAccount(env as any, body?.account, [SCRIPT_JOB, RENDER_JOB]);   // write, write-all and approve can run in Colab
  if ('error' in acct) return errorResponse(acct.error, 400);
  const account = acct.account;

  if (body?.action === 'write') {
    const v = validateWrite(body);
    if ('error' in v) return errorResponse(v.error, 400);
    const { req } = v;
    const info = await lessonInfo(db, req.courseId, req.lessonId);
    if (!info) return errorResponse('Lesson not found in this course', 404);
    const gate = await briefGate(db, req.courseId);
    if (!gate.ok) return corsResponse({ error: 'Answer the required course questions first.', missing: gate.missing }, 409);
    if (!req.basedOn) {
      const g = scriptGate(info.chars, await planRecord(db, req.courseId, req.lessonId));
      if ('error' in g) return errorResponse(g.error, 409);
    }
    if (await busyLesson(db, req.lessonId)) return errorResponse('A script or video for this lesson is already being made. Wait for it to finish.', 409);
    if (req.basedOn) {
      const base = await db.prepare('SELECT id, lesson_id, status, parts FROM academy_video_drafts WHERE id = ?').bind(req.basedOn).first() as any;
      if (!base || base.lesson_id !== req.lessonId) return errorResponse('The draft to revise was not found for this lesson', 404);
      if (!base.parts && req.feedback.length) return errorResponse('That draft was written before scene-level changes were possible. Write a new script instead.', 409);
    }
    const { draftId, jobId } = await startWrite(db, admin, { ...req, account });
    await logAdminAction(db, admin.email, 'academy.video_draft.write', 'lesson', req.lessonId, { draftId, revise: !!req.basedOn, comments: req.feedback.length }, request);
    return corsResponse({ draftId, jobId, started: wake(env, waitUntil, account), unansweredQuestions: gate.unanswered }, 202);
  }

  if (body?.action === 'write-all') {
    const courseId = typeof body?.courseId === 'string' && ID.test(body.courseId) ? body.courseId : '';
    if (!courseId) return errorResponse('courseId is required', 400);
    const gate = await briefGate(db, courseId);
    if (!gate.ok) return corsResponse({ error: 'Answer the required course questions first.', missing: gate.missing }, 409);
    const asked = Array.isArray(body?.lessonIds) ? body.lessonIds.filter((x: unknown) => typeof x === 'string' && ID.test(x)) : null;
    const { results } = await db.prepare('SELECT l.id FROM academy_lessons l JOIN academy_modules m ON m.id = l.module_id WHERE m.course_id = ? ORDER BY m.sort_order, l.sort_order').bind(courseId).all();
    const ids = ((results || []) as any[]).map(r => r.id as string).filter(x => !asked || asked.includes(x)).slice(0, MAX_BATCH);
    const queued: string[] = [], skipped: { lessonId: string; why: string }[] = [];
    for (const lessonId of ids) {
      const info = await lessonInfo(db, courseId, lessonId);
      if (!info) continue;
      const g = scriptGate(info.chars, await planRecord(db, courseId, lessonId));
      if ('error' in g) { skipped.push({ lessonId, why: g.error }); continue; }
      if (await busyLesson(db, lessonId)) { skipped.push({ lessonId, why: 'already being made' }); continue; }
      const open = await db.prepare("SELECT status FROM academy_video_drafts WHERE lesson_id = ? AND status IN ('review', 'approved', 'published') LIMIT 1").bind(lessonId).first() as any;
      if (open && !body?.again) { skipped.push({ lessonId, why: open.status === 'published' ? 'already has a video made this way' : 'already has a script to review' }); continue; }
      if (info.videoId && !body?.includeExisting && !open) { skipped.push({ lessonId, why: 'already has a video' }); continue; }
      await startWrite(db, admin, { courseId, lessonId, note: '', feedback: [], basedOn: '', feedbackIds: [], account });
      queued.push(lessonId);
    }
    await logAdminAction(db, admin.email, 'academy.video_draft.write_all', 'course', courseId, { queued: queued.length }, request);
    return corsResponse({ queued: queued.length, skipped, started: queued.length ? wake(env, waitUntil, account) : false }, 202);
  }

  if (body?.action === 'approve') {
    const ids = (Array.isArray(body?.draftIds) ? body.draftIds : [body?.draftId]).filter((x: unknown) => typeof x === 'string' && ID.test(x)).slice(0, MAX_BATCH) as string[];
    if (!ids.length) return errorResponse('draftId is required', 400);
    const done: string[] = [], refused: { draftId: string; why: string }[] = [];
    // the monthly Modal budget (MODAL_BUDGET_USD): videos made this month, counted like the engine page does, plus the ones approved in this request
    const allowPaid = (env as any)?.MODAL_ALLOW_PAID === '1' || await isOn(db, ALLOW_PAID);
    const budget = effectiveBudget(env as any, allowPaid);
    let videosSoFar = 0, spentUsd = 0;
    if (budget.monthlyUsd) {
      // F4: this month's videos counted by their length (a longer video costs more), not as a flat price each
      const { results } = await db.prepare("SELECT script FROM academy_video_drafts WHERE status IN ('published', 'rendering') AND created_at >= ?").bind(`${new Date().toISOString().slice(0, 7)}-01`).all();
      const rows = (results || []) as any[];
      videosSoFar = rows.length;
      spentUsd = estimateUsdByLength(rows.map(r => scriptMinutes(J(r.script))));
    }
    const nextCost = new Map<string, number>();
    if (budget.monthlyUsd) for (const draftId of ids) {
      const r = await db.prepare('SELECT script FROM academy_video_drafts WHERE id = ?').bind(draftId).first() as any;
      nextCost.set(draftId, renderUsdFor(scriptMinutes(J(r?.script))));
    }
    let approvedUsd = 0;
    for (const draftId of ids) {
      if (budget.monthlyUsd && wouldExceed(videosSoFar, done.length + 1, budget, { spentUsd: spentUsd + approvedUsd, nextUsd: nextCost.get(draftId) ?? renderUsdFor(null) }) && !(body?.overBudgetOk === true && (admin.role === 'superadmin' || admin.role === 'service') && cleanReason(body?.reason))) {
        refused.push({ draftId, why: budget.freeOnly ? freeCreditMessage(videosSoFar + done.length, budget) : overBudgetMessage(videosSoFar + done.length, budget) }); continue;
      }
      const d = await db.prepare('SELECT id, course_id, lesson_id, status, script, review FROM academy_video_drafts WHERE id = ?').bind(draftId).first() as any;
      if (!d) { refused.push({ draftId, why: 'not found' }); continue; }
      if (!canMove(d.status, 'approved') || !d.script) { refused.push({ draftId, why: `it is "${d.status}", only a script in review can be approved` }); continue; }
      const rv = J(d.review);
      if (reviewPending(rv) && !(body?.acceptUnreviewed === true && (admin.role === 'superadmin' || admin.role === 'service') && cleanReason(body?.reason))) {
        const when = typeof rv?.retryAt === 'string' && !Number.isNaN(Date.parse(rv.retryAt)) ? ` (the free reviewers start again about ${new Date(rv.retryAt).toISOString().slice(0, 16).replace('T', ' ')} UTC)` : '';
        refused.push({ draftId, why: `this script is waiting for its review${when}. It is reviewed by itself and can be approved after that` }); continue;
      }
      if (reviewPending(rv) && cleanReason(body?.reason)) await recordOverride(db, { courseId: d.course_id, lessonId: d.lesson_id, gate: 'review_skipped', reason: cleanReason(body.reason), by: admin.email, detail: 'Approved before its review finished' });
      const open = blockingOf(rv);
      if (open.length) { refused.push({ draftId, why: `${open.length} problem${open.length === 1 ? '' : 's'} the writer could not fix ${open.length === 1 ? 'is' : 'are'} still open (${open[0].slice(0, 110)}). Rewrite ${open.length === 1 ? 'that scene' : 'those scenes'}, or dismiss the flag if it is acceptable` }); continue; }
      const jobBusy = await db.prepare(`SELECT id FROM academy_ai_jobs WHERE status IN ('queued', 'running') AND type IN ('lesson_video_edit', '${SCRIPT_JOB}', '${RENDER_JOB}', '${TRANSLATE_JOB}', '${VOICE_JOB}') AND json_extract(payload, '$.lessonId') = ?`).bind(d.lesson_id).first();
      if (jobBusy) { refused.push({ draftId, why: 'something else is already running for this lesson' }); continue; }
      const info = await lessonInfo(db, d.course_id, d.lesson_id);
      const now = new Date().toISOString(), jobId = crypto.randomUUID();
      await db.batch([
        db.prepare("UPDATE academy_video_drafts SET status = 'rendering', approved_by = ?, approved_at = ?, updated_at = ?, job_id = ?, error = NULL WHERE id = ? AND status = 'review'").bind(admin.email, now, now, jobId, draftId),
        db.prepare("INSERT INTO academy_ai_jobs (id, type, status, payload, progress, created_by, created_at) VALUES (?, ?, 'queued', ?, '{\"step\":\"queued\",\"done\":0,\"total\":0}', ?, ?)")
          .bind(jobId, RENDER_JOB, JSON.stringify(withAccount({ courseId: d.course_id, lessonId: d.lesson_id, draftId, videoId: info?.videoId || '' }, account)), admin.email, now),
      ]);
      await lockIfFirst(db, d.course_id, draftId, admin.email);   // X2: the first approved script fixes the course's voice and style
      done.push(draftId); approvedUsd += nextCost.get(draftId) ?? 0;
    }
    if (done.length) await logAdminAction(db, admin.email, 'academy.video_draft.approve', 'draft', done.join(','), { count: done.length }, request);
    return corsResponse({ approved: done.length, refused, ...(done.length ? {} : { error: refused[0]?.why || 'Nothing was approved' }), started: done.length ? wake(env, waitUntil, account) : false }, done.length ? 202 : 409);
  }

  // Make the script of a video that already exists editable: the published block keeps the address of its script (scriptSrc); this reads it
  // and keeps it as a draft, so it can be edited, translated and rendered again like any other script.
  if (body?.action === 'import') {
    const lessonId = typeof body?.lessonId === 'string' && ID.test(body.lessonId) ? body.lessonId : '';
    if (!lessonId) return errorResponse('lessonId is required', 400);
    const lesson = await db.prepare('SELECT l.id, m.course_id FROM academy_lessons l JOIN academy_modules m ON m.id = l.module_id WHERE l.id = ?').bind(lessonId).first() as any;
    if (!lesson) return errorResponse('Lesson not found', 404);
    const { results } = await db.prepare("SELECT content FROM academy_lesson_sections WHERE lesson_id = ? AND section_type = 'interactive_video' ORDER BY sort_order").bind(lessonId).all();
    let videoId = '', scriptSrc = '';
    for (const r of (results || []) as any[]) { const c = J(r.content); if (c?.videoId && c?.scriptSrc) { videoId = c.videoId; scriptSrc = c.scriptSrc; break; } }
    if (!videoId) return corsResponse({ error: 'This lesson has no video with a saved script. Make the video again once to get one.', code: 'no_script' }, 409);
    const have = await db.prepare('SELECT id FROM academy_video_drafts WHERE lesson_id = ? AND video_id = ?').bind(lessonId, videoId).first() as any;
    if (have) return corsResponse({ draftId: have.id, imported: false });
    let raw = '';
    try {
      const key = scriptSrc.startsWith('/api/assets/') ? decodeURIComponent(scriptSrc.slice('/api/assets/'.length).split('?')[0]) : '';
      if (key && env.ASSETS_BUCKET) raw = await (await env.ASSETS_BUCKET.get(key))?.text() || '';
      else if (/^https:\/\//.test(scriptSrc)) raw = await (await fetch(scriptSrc)).text();
    } catch { raw = ''; }
    const script = J(raw);
    if (!script) return corsResponse({ error: 'The saved script could not be read.', code: 'unreadable' }, 502);
    if (!isStageScript(script)) return corsResponse({ error: 'This video was made by the older video maker, whose scripts have a different shape. Make the video again once to get an editable script.', code: 'legacy' }, 409);
    if (JSON.stringify(script).length > MAX_JSON) return errorResponse('The script is too large to import', 413);
    const last = await db.prepare('SELECT MAX(version) AS v FROM academy_video_drafts WHERE lesson_id = ?').bind(lessonId).first() as any;
    const draftId = crypto.randomUUID(), now = new Date().toISOString();
    await db.prepare("INSERT INTO academy_video_drafts (id, course_id, lesson_id, version, status, script, note, video_id, created_by, created_at, updated_at, published_at) VALUES (?, ?, ?, ?, 'published', ?, 'Read from the published video', ?, ?, ?, ?, ?)")
      .bind(draftId, lesson.course_id, lessonId, ((last?.v as number) || 0) + 1, JSON.stringify(script), videoId, admin.email, now, now, now).run();
    await logAdminAction(db, admin.email, 'academy.video_draft.import', 'lesson', lessonId, { draftId, videoId }, request);
    return corsResponse({ draftId, imported: true }, 201);
  }

  // Edit the words of a script by hand. A script in review is changed in place. A published one becomes a new version in review, so the
  // video that students watch is untouched until the new version is approved and made.
  if (body?.action === 'edit') {
    const draftId = typeof body?.draftId === 'string' && ID.test(body.draftId) ? body.draftId : '';
    const d = draftId ? await db.prepare('SELECT * FROM academy_video_drafts WHERE id = ?').bind(draftId).first() as any : null;
    if (!d) return errorResponse('Draft not found', 404);
    if (d.status !== 'review' && d.status !== 'published') return errorResponse(`A script that is "${d.status}" cannot be edited. Only a script in review, or a published one, can.`, 409);
    const script = J(d.script);
    if (!isStageScript(script)) return corsResponse({ error: 'This script was made by the older video maker and cannot be edited here. Make the video again once.', code: 'legacy' }, 409);
    const r = applyScriptEdit(script, J(d.parts), { title: body.title, unit: body.unit, scenes: body.scenes && typeof body.scenes === 'object' ? body.scenes : {} });
    if (r.problems.length) return corsResponse({ error: 'The edit breaks a rule of the video.', problems: r.problems }, 422);
    if (!r.changed.length) return corsResponse({ ok: true, changed: 0, draftId });
    const sj = JSON.stringify(r.script), pj = r.parts ? JSON.stringify(r.parts) : null;
    if (sj.length > MAX_JSON || (pj && pj.length > MAX_JSON)) return errorResponse('The script is too large', 413);
    const now = new Date().toISOString();
    if (d.status === 'review') {
      const rvNow = await db.prepare('SELECT review, course_id, lesson_id FROM academy_video_drafts WHERE id = ?').bind(draftId).first() as any;
      const rv2 = withLegalFlags(J(rvNow?.review), legalFlags(scriptParts(J(sj)), await groundText(db, rvNow.course_id, rvNow.lesson_id)));
      await db.prepare("UPDATE academy_video_drafts SET script = ?, parts = ?, review = ?, updated_at = ?, note = COALESCE(note, ?) WHERE id = ? AND status = 'review'").bind(sj, pj, JSON.stringify(rv2), now, `Edited by ${admin.email}`, draftId).run();
      await logAdminAction(db, admin.email, 'academy.video_draft.edit', 'draft', draftId, { changed: r.changed.length }, request);
      return corsResponse({ ok: true, changed: r.changed.length, draftId });
    }
    if (await busyLesson(db, d.lesson_id)) return errorResponse('A script or video for this lesson is already being made. Wait for it to finish.', 409);
    const last = await db.prepare('SELECT MAX(version) AS v FROM academy_video_drafts WHERE lesson_id = ?').bind(d.lesson_id).first() as any;
    const nid = crypto.randomUUID();
    await db.batch([
      db.prepare("INSERT INTO academy_video_drafts (id, course_id, lesson_id, version, status, script, parts, plan, based_on, note, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'review', ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(nid, d.course_id, d.lesson_id, ((last?.v as number) || 0) + 1, sj, pj, d.plan, d.id, `Edited by ${admin.email}`, admin.email, now, now),
      db.prepare("UPDATE academy_video_drafts SET status = 'superseded', updated_at = ? WHERE id = ? AND status = 'published'").bind(now, d.id),
    ]);
    await logAdminAction(db, admin.email, 'academy.video_draft.edit', 'draft', nid, { changed: r.changed.length, basedOn: d.id }, request);
    return corsResponse({ ok: true, changed: r.changed.length, draftId: nid, newVersion: true }, 201);
  }

  if (body?.action === 'reject') {
    const draftId = typeof body?.draftId === 'string' && ID.test(body.draftId) ? body.draftId : '';
    const d = draftId ? await db.prepare('SELECT status, based_on, course_id, lesson_id FROM academy_video_drafts WHERE id = ?').bind(draftId).first() as any : null;
    if (!d) return errorResponse('Draft not found', 404);
    if (!canMove(d.status, 'rejected')) return errorResponse(`A draft that is "${d.status}" cannot be rejected.`, 409);
    const now = new Date().toISOString();
    const note = typeof body?.note === 'string' ? body.note.slice(0, 1500) : null;
    const tags = cleanTags(body?.tags);
    await db.prepare("UPDATE academy_video_drafts SET status = 'rejected', note = COALESCE(?, note), updated_at = ? WHERE id = ?").bind(note, now, draftId).run();
    // M2: the reason is kept as course memory, and the next script or review for this lesson is told about it (N6)
    if (tags.length || (note && note.trim())) await db.prepare('INSERT INTO academy_rejections (id, course_id, lesson_id, draft_id, tags, note, rejected_by, rejected_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), d.course_id, d.lesson_id, draftId, JSON.stringify(tags), note, admin.email, now).run();
    // a rejected revision leaves the video that is live as it was: its script becomes the current one again
    if (d.based_on) await db.prepare("UPDATE academy_video_drafts SET status = 'published', updated_at = ? WHERE id = ? AND status = 'superseded' AND video_id IS NOT NULL").bind(now, d.based_on).run();
    await logAdminAction(db, admin.email, 'academy.video_draft.reject', 'draft', draftId, {}, request);
    return corsResponse({ ok: true });
  }

  // A warning the creator has read and accepts (for example a recap that repeats on purpose). Kept with the review, keyed by its sentence.
  if (body?.action === 'dismiss') {
    const draftId = typeof body?.draftId === 'string' && ID.test(body.draftId) ? body.draftId : '';
    const d = draftId ? await db.prepare('SELECT review, course_id, lesson_id FROM academy_video_drafts WHERE id = ?').bind(draftId).first() as any : null;
    if (!d) return errorResponse('Draft not found', 404);
    const review = J(d.review);
    const text = typeof body?.text === 'string' ? body.text : '';
    if (!review?.flags?.some((f: any) => f?.text === text)) return errorResponse('That warning is not on this script', 404);
    const set = new Set<string>(review.dismissed || []);
    // Q10: going past a flag needs a reason, which is kept and shown on the lesson
    const why = cleanReason(body?.reason);
    if (body.dismissed !== false && !why) return errorResponse(REASON_NEEDED, 400);
    if (body.dismissed === false) set.delete(text); else { set.add(text); review.dismissals = [...(review.dismissals || []).filter((x: any) => x?.text !== text), { text, reason: why, by: admin.email, at: new Date().toISOString() }]; await recordOverride(db, { courseId: d.course_id, lessonId: d.lesson_id, gate: 'review_flag', reason: why, by: admin.email, detail: text }); }
    review.dismissed = [...set];
    await db.prepare('UPDATE academy_video_drafts SET review = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(review), new Date().toISOString(), draftId).run();
    await logAdminAction(db, admin.email, 'academy.video_draft.dismiss_warning', 'draft', draftId, { dismissed: body.dismissed !== false }, request);
    return corsResponse({ ok: true, dismissed: review.dismissed });
  }

  // ST-I: the lesson text of a video-first lesson is drafted from its approved script. A person's text is never overwritten without asking (N5).
  if (body?.action === 'text-from-script') {
    const draftId = typeof body?.draftId === 'string' && ID.test(body.draftId) ? body.draftId : '';
    const d = draftId ? await db.prepare('SELECT id, course_id, lesson_id, status, script FROM academy_video_drafts WHERE id = ?').bind(draftId).first() as any : null;
    if (!d) return errorResponse('Draft not found', 404);
    if (!['approved', 'rendering', 'published'].includes(d.status)) return errorResponse(`The text is written from an approved script. This script is "${d.status}".`, 409);
    const info = await lessonInfo(db, d.course_id, d.lesson_id);
    if (!info) return errorResponse('Lesson not found in this course', 404);
    if (info.chars >= MIN_TEXT && body?.replace !== true) return corsResponse({ error: 'This lesson already has text. Ask to replace it to write it again from the script; the current text is kept in the lesson history.', chars: info.chars, needsReplace: true }, 409);
    const text = textFromScript(J(d.script));
    if (!text) return errorResponse('This script has nothing to write text from.', 422);
    const { results } = await db.prepare('SELECT section_type, content, is_mandatory FROM academy_lesson_sections WHERE lesson_id = ? ORDER BY sort_order').bind(d.lesson_id).all();
    const rest = ((results || []) as any[]).filter(r => r.section_type !== 'markdown');
    const r = await replaceSections(db, d.lesson_id, [{ section_type: 'markdown', content: text, is_mandatory: 1 }, ...rest], admin.email, 'save');
    await logAdminAction(db, admin.email, 'academy.lesson.text_from_script', 'lesson', d.lesson_id, { draftId, chars: text.length, replaced: info.chars > 0, versionKept: r.kept }, request);
    return corsResponse({ ok: true, chars: text.length, versionKept: r.kept, needsReview: true });
  }

  return errorResponse('action must be write, write-all, approve, reject, edit, import, text-from-script or dismiss', 400);
};

// PATCH /video-drafts { id, status?, script?, parts?, plan?, review?, error?, videoId?, briefChars? }  — the cloud worker only
export const onRequestPatch: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  env = await withWorkspaces(env as any, db) as any;   // workspaces stored on the AI Engine page
  if (admin.role !== 'service' && admin.role !== 'superadmin') return errorResponse('Forbidden — runner only', 403);
  let b: any; try { b = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const id = typeof b?.id === 'string' && ID.test(b.id) ? b.id : '';
  const cur = id ? await db.prepare('SELECT id, course_id, lesson_id, status, based_on FROM academy_video_drafts WHERE id = ?').bind(id).first() as any : null;
  if (!cur) return errorResponse('Draft not found', 404);
  // Q6, N8: the accuracy and legal-safety pass reads every script that is saved, and its flags go to a person on the review screen
  if (b.script !== undefined || b.review !== undefined) {
    const stored = await db.prepare('SELECT script, review FROM academy_video_drafts WHERE id = ?').bind(id).first() as any;
    const script = b.script !== undefined ? b.script : J(stored?.script);
    if (script) b.review = withLegalFlags(b.review !== undefined ? b.review : J(stored?.review), legalFlags(scriptParts(script), await groundText(db, cur.course_id, cur.lesson_id)));
  }
  const sets: string[] = ['updated_at = ?'], vals: unknown[] = [new Date().toISOString()];
  for (const [field, col] of [['script', 'script'], ['parts', 'parts'], ['plan', 'plan'], ['review', 'review']] as const) {
    if (b[field] === undefined) continue;
    const s = JSON.stringify(b[field]);
    if (s.length > MAX_JSON) return errorResponse(`${field} is too large`, 413);
    sets.push(`${col} = ?`); vals.push(s);
  }
  if (typeof b.error === 'string' || b.error === null) { sets.push('error = ?'); vals.push(b.error ? b.error.slice(0, 1500) : null); }
  if (Number.isInteger(b.briefChars)) { sets.push('brief_chars = ?'); vals.push(b.briefChars); }
  const extra: D1PreparedStatement[] = [];
  if (b.status !== undefined) {
    if (!canMove(cur.status, b.status)) return errorResponse(`A draft cannot go from "${cur.status}" to "${b.status}"`, 409);
    sets.push('status = ?'); vals.push(b.status);
    if (b.status === 'review' && cur.based_on) extra.push(db.prepare("UPDATE academy_video_drafts SET status = 'superseded', updated_at = ? WHERE id = ? AND status IN ('review', 'approved', 'failed', 'rejected', 'published')").bind(new Date().toISOString(), cur.based_on));
    if (b.status === 'published') {
      sets.push('published_at = ?'); vals.push(new Date().toISOString());
      if (typeof b.videoId === 'string' && ID.test(b.videoId)) { sets.push('video_id = ?'); vals.push(b.videoId); }
      extra.push(db.prepare("UPDATE academy_content_feedback SET status = 'done', handled_at = ? WHERE draft_id = ? AND status = 'in_revision'").bind(new Date().toISOString(), id));
    }
  }
  await db.batch([db.prepare(`UPDATE academy_video_drafts SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id), ...extra]);
  // A script saved with its review still to do (the free reviewers were used up) gets a queued review job, once, to start when they start again.
  if (reviewPending(b.review) && (b.status === 'review' || cur.status === 'review')) {
    const dup = await db.prepare("SELECT id FROM academy_ai_jobs WHERE type = ? AND status IN ('queued', 'running') AND json_extract(payload, '$.draftId') = ?").bind(REVIEW_JOB, id).first();
    if (!dup) {
      const at = typeof b.review.retryAt === 'string' && !Number.isNaN(Date.parse(b.review.retryAt)) ? Date.parse(b.review.retryAt) : Date.now() + 10 * 60_000;      // no time given: try again in ten minutes
      await db.prepare("INSERT INTO academy_ai_jobs (id, type, status, payload, progress, created_by, created_at, run_after) VALUES (?, ?, 'queued', ?, '{\"step\":\"Waiting for the free reviewers\",\"done\":0,\"total\":0}', ?, ?, ?)")
        .bind(crypto.randomUUID(), REVIEW_JOB, JSON.stringify({ courseId: cur.course_id, lessonId: cur.lesson_id, draftId: id }), admin.email, new Date().toISOString(), new Date(at).toISOString()).run();
      if (at <= Date.now()) kickAll(env as any, waitUntil);
    }
  }
  return corsResponse({ ok: true });
};


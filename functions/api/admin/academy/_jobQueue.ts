// The admin queue manager: list, count and act on engine jobs (academy_ai_jobs) without SQL.
// Every read is bounded (a date window, at most 100 rows a page, counts that read an index only) and every write is ONE statement per
// chunk of ids with the status the job is expected to have, so two admins acting on the same jobs never clash: the loser's rows are
// simply not changed and the answer says how many changed and how many were skipped, and why.
// The handler (job-queue.ts) checks who is asking; this file holds the rules and the SQL so a test can run them on a real SQLite.

import { explain, jobState, MAX_ATTEMPTS, type JobState } from './_failures';
import { RENDER, renderUsdFor, scriptMinutes } from './_aiEngine';
import { effectiveBudget, freeCreditMessage, overBudgetMessage, wouldExceed, estimateUsdByLength } from './_aiBudget';
import { COURSE_JOB_TYPES, STUDY_AIDS_JOB, VIDEO_EDIT_JOB } from './_videoEdit';
import { REVIEW_JOB, RENDER_JOB, SCRIPT_JOB } from './_videoWorkflow';
import { TRANSLATE_JOB, VOICE_JOB } from './_locales';

export const PAGE_MAX = 100;            // rows in one answer, never more
export const SELECT_MAX = 200;          // "select all matching this filter" stops here
export const DELETE_MAX = 500;          // rows removed by one delete
export const WINDOW_DAYS = 30;          // the counts and the list look at this much unless "older" is on
export const OFFSET_MAX = 2000;         // paging deeper than this means the filter is too wide
const CHUNK = 80;                       // D1 allows 100 bound values in one statement: ids go in chunks with room to spare
export const ID = /^[\w-]{1,80}$/;

export const KNOWN_TYPES: string[] = [...COURSE_JOB_TYPES, VIDEO_EDIT_JOB, SCRIPT_JOB, RENDER_JOB, REVIEW_JOB, TRANSLATE_JOB, VOICE_JOB, 'discovery_draft', 'ai_engine_check', STUDY_AIDS_JOB];
/** Jobs whose waiting is about the free AI limit (the daily quota), so a time in run_after reads as "waiting for free AI quota". */
const QUOTA_TYPES = new Set<string>([SCRIPT_JOB, REVIEW_JOB, 'course_from_prompt', 'course_from_document', 'course_from_transcript', 'discovery_draft', STUDY_AIDS_JOB]);
/** Jobs that spend money: a render. Never touched by a connector, and a retry shows the cost first. */
export const isRender = (type: string) => type === RENDER_JOB;

export const TYPE_NAME: Record<string, string> = {
  lesson_script_write: 'Write a script', lesson_script_review: 'Review a script', lesson_video_render: 'Render a video', lesson_video_edit: 'Rebuild a video',
  course_from_prompt: 'Course from a prompt', course_from_document: 'Course from a document', course_from_transcript: 'Course from a transcript', discovery_draft: 'Draft a plan', ai_engine_check: 'Engine check',
  [TRANSLATE_JOB]: 'Translate a video', [VOICE_JOB]: 'Voice a video', [STUDY_AIDS_JOB]: 'Write study aids',
};

// ---------------------------------------------------------------- who may do what
export interface Actor { email: string; role: string; permissions: string[]; connector: boolean }
export const isSuper = (a: Actor) => a.role === 'superadmin' && !a.connector;
export const hasAcademy = (a: Actor) => a.role === 'superadmin' || a.permissions.includes('academy');
/** The permission a job type needs. Every engine job belongs to the academy; this is the one place to change that for a single type. */
export const permissionFor = (_type: string) => 'academy';
export const mayTouchType = (a: Actor, type: string) => KNOWN_TYPES.includes(type) && (a.role === 'superadmin' || a.permissions.includes(permissionFor(type)));

// ---------------------------------------------------------------- filters
export interface JobFilter { status: string[]; type: string[]; courseId: string; q: string; from: string; to: string; mine: boolean; older: boolean; sort: 'newest' | 'next' }
const STATUSES = ['queued', 'running', 'done', 'failed'];
const csv = (v: unknown) => (Array.isArray(v) ? v : String(v ?? '').split(',')).map(x => String(x).trim()).filter(Boolean);
const day = (v: unknown) => { const s = String(v ?? '').trim(); return /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : ''; };

export function cleanFilter(src: URLSearchParams | Record<string, unknown> | null | undefined): JobFilter {
  const get = (k: string) => (src instanceof URLSearchParams ? src.get(k) : (src as any)?.[k]);
  const truthy = (v: unknown) => v === true || v === '1' || v === 'true';
  return {
    status: csv(get('status')).filter(s => STATUSES.includes(s)),
    type: csv(get('type')).filter(t => KNOWN_TYPES.includes(t)),
    courseId: ID.test(String(get('courseId') ?? '')) ? String(get('courseId')) : '',
    q: String(get('q') ?? '').trim().slice(0, 80),
    from: day(get('from')), to: day(get('to')),
    mine: truthy(get('mine')), older: truthy(get('older')),
    sort: get('sort') === 'next' ? 'next' : 'newest',
  };
}

const iso = (ms: number) => new Date(ms).toISOString();
export const sinceFor = (now: Date, f: JobFilter) => (f.from ? (f.from.length === 10 ? `${f.from}T00:00:00.000Z` : f.from) : iso(now.getTime() - WINDOW_DAYS * 86_400_000));
const marks = (n: number) => Array(n).fill('?').join(',');
const rows = async (st: D1PreparedStatement) => ((await st.all()).results || []) as any[];

/** Lessons whose title contains the words typed (at most 90, so the id list fits one statement). */
export async function lessonIdsFor(db: D1Database, q: string): Promise<string[]> {
  if (!q) return [];
  const like = `%${q.replace(/[\\%_]/g, m => `\\${m}`)}%`;
  return (await rows(db.prepare("SELECT id FROM academy_lessons WHERE title LIKE ? ESCAPE '\\' LIMIT 90").bind(like))).map(r => r.id as string);
}

/** The WHERE for a filter. The date window always applies unless a start date is given or "older" is on with no start: that keeps every query on the created_at index. */
export function buildWhere(f: JobFilter, ctx: { now: Date; email: string; lessonIds: string[] }, opts: { window?: boolean } = {}): { sql: string; binds: unknown[] } {
  const w: string[] = [], b: unknown[] = [];
  if (opts.window !== false && (!f.older || f.from)) { w.push('created_at >= ?'); b.push(sinceFor(ctx.now, f)); }
  if (f.to) { w.push('created_at <= ?'); b.push(f.to.length === 10 ? `${f.to}T23:59:59.999Z` : f.to); }
  if (f.status.length) { w.push(`status IN (${marks(f.status.length)})`); b.push(...f.status); }
  if (f.type.length) { w.push(`type IN (${marks(f.type.length)})`); b.push(...f.type); }
  if (f.courseId) { w.push("json_extract(payload, '$.courseId') = ?"); b.push(f.courseId); }
  if (f.mine) { w.push('created_by = ?'); b.push(ctx.email); }
  if (f.q) {
    const parts: string[] = [];
    if (ctx.lessonIds.length) { parts.push(`json_extract(payload, '$.lessonId') IN (${marks(ctx.lessonIds.length)})`); b.push(...ctx.lessonIds); }
    if (ID.test(f.q) && f.q.length >= 8) { parts.push('id = ?'); b.push(f.q); }
    w.push(parts.length ? `(${parts.join(' OR ')})` : '0');
  }
  return { sql: w.length ? `WHERE ${w.join(' AND ')}` : '', binds: b };
}

// ---------------------------------------------------------------- why a job is where it is
export interface Why { kind: 'running' | 'ready' | 'quota' | 'delayed' | 'paused' | 'course_paused' | 'lease_held' | 'lease_lost' | 'no_tries' | 'failed' | 'stopped' | 'done' | 'cancelled'; text: string }
const at = (s: string | null | undefined) => (s ? `${new Date(s).toISOString().slice(0, 16).replace('T', ' ')} UTC` : '');

export interface WhyJob { type: string; status: string; error: string | null; attempts: number; run_after: string | null; locked_until: string | null; ranOn: string; account: string; courseId: string }
export function whyWaiting(j: WhyJob, ctx: { now: Date; pausedAll: boolean; pausedCourses: Set<string> }): Why {
  const row = { id: '', type: j.type, status: j.status, error: j.error, attempts: j.attempts, run_after: j.run_after, locked_until: j.locked_until, created_at: '', finished_at: null, payload: {} };
  const st: JobState = jobState(row, ctx.now);
  const where = j.ranOn ? `the "${j.ranOn}" workspace` : 'a worker';
  if (j.status === 'done') return { kind: 'done', text: 'Finished.' };
  if (j.status === 'queued') {
    if (ctx.pausedAll) return { kind: 'paused', text: 'Paused: the whole engine is switched off, so nothing is taken. It starts when a person switches it back on.' };
    if (j.courseId && ctx.pausedCourses.has(j.courseId)) return { kind: 'course_paused', text: 'Blocked because this course is paused. It starts when a person switches the course back on.' };
    if (st === 'waiting') return QUOTA_TYPES.has(j.type)
      ? { kind: 'quota', text: `Waiting for free AI quota until ${at(j.run_after)}. It starts by itself then.` }
      : { kind: 'delayed', text: `Held back until ${at(j.run_after)}.` };
    return { kind: 'ready', text: j.account ? `Ready. Only a worker in the "${j.account}" workspace takes it.` : 'Ready: the next free worker takes it.' };
  }
  if (j.status === 'running') {
    if (st === 'running') return { kind: 'lease_held', text: `Running on ${where}. Its lease is held until ${at(j.locked_until)}.` };
    if (st === 'parked') return { kind: 'no_tries', text: `Ran out of tries (${j.attempts} of ${MAX_ATTEMPTS}): ${where} stopped answering. The next worker call parks it.` };
    return { kind: 'lease_lost', text: `${where[0].toUpperCase()}${where.slice(1)} stopped answering (lease ended ${at(j.locked_until)}). Another worker takes it over by itself, or release the lock to queue it now.` };
  }
  if (j.status === 'failed') {
    if (/^Stopped by /i.test(j.error || '')) return { kind: 'stopped', text: j.error || 'Stopped by an admin.' };
    const e = explain(j.error, j.type);
    if (st === 'parked') return { kind: 'no_tries', text: `Ran out of tries (${j.attempts} of ${MAX_ATTEMPTS}). ${e.title}. ${e.next}` };
    return { kind: 'failed', text: `${e.title}. ${e.next}` };
  }
  return { kind: 'cancelled', text: 'Cancelled.' };
}

// ---------------------------------------------------------------- the list and the counts
const J = (s: unknown) => { try { return s ? JSON.parse(String(s)) : {}; } catch { return {}; } };
export interface Paused { all: boolean; allReason: string; courses: string[] }

export interface JobView {
  id: string; type: string; typeName: string; status: string; state: JobState; courseId: string; courseTitle: string; lessonId: string; lessonTitle: string; attempts: number;
  createdAt: string; startedAt: string | null; finishedAt: string | null; runAfter: string | null; lockedUntil: string | null; ranOn: string; account: string; createdBy: string;
  priority: number; step: string; error: string; errorPlain: string; errorNext: string; why: Why;
}

async function titles(db: D1Database, table: 'academy_courses' | 'academy_lessons', ids: string[]) {
  const m = new Map<string, string>();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    for (const r of await rows(db.prepare(`SELECT id, title FROM ${table} WHERE id IN (${marks(part.length)})`).bind(...part))) m.set(r.id, r.title);
  }
  return m;
}

export async function listJobs(db: D1Database, f: JobFilter, o: { now: Date; email: string; limit: number; offset: number; paused: Paused }) {
  const limit = Math.min(PAGE_MAX, Math.max(1, Math.floor(o.limit) || 50)), offset = Math.min(OFFSET_MAX, Math.max(0, Math.floor(o.offset) || 0));
  const lessonIds = await lessonIdsFor(db, f.q);
  const { sql, binds } = buildWhere(f, { now: o.now, email: o.email, lessonIds });
  const nowIso = o.now.toISOString();
  const order = f.sort === 'next'
    ? `ORDER BY CASE WHEN status = 'queued' AND (run_after IS NULL OR run_after <= ?) THEN 0 WHEN status = 'queued' THEN 1 WHEN status = 'running' THEN 2 ELSE 3 END, priority DESC, created_at ASC, id`
    : 'ORDER BY created_at DESC, id';
  const orderBinds = f.sort === 'next' ? [nowIso] : [];
  const found = await rows(db.prepare(`SELECT id, type, status, progress, error, attempts, created_by, created_at, started_at, finished_at, run_after, locked_until, priority,
      json_extract(payload, '$.courseId') AS course_id, json_extract(payload, '$.lessonId') AS lesson_id, json_extract(payload, '$.ranOn') AS ran_on, json_extract(payload, '$.account') AS account
    FROM academy_ai_jobs ${sql} ${order} LIMIT ? OFFSET ?`).bind(...binds, ...orderBinds, limit, offset));
  // how many match, counted only up to a cap, so a wide filter never reads the whole table
  const capped = await db.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM academy_ai_jobs ${sql} LIMIT ${SELECT_MAX * 5 + 1})`).bind(...binds).first() as any;
  const total = Math.min(Number(capped?.n || 0), SELECT_MAX * 5);
  const more = Number(capped?.n || 0) > SELECT_MAX * 5;

  const ct = await titles(db, 'academy_courses', [...new Set(found.map(r => r.course_id).filter(Boolean))] as string[]);
  const lt = await titles(db, 'academy_lessons', [...new Set(found.map(r => r.lesson_id).filter(Boolean))] as string[]);
  const pausedCourses = new Set(o.paused.courses);
  const jobs: JobView[] = found.map(r => {
    const e = r.status === 'failed' ? explain(r.error, r.type) : null;
    const base = { type: r.type, status: r.status, error: r.error || null, attempts: r.attempts, run_after: r.run_after, locked_until: r.locked_until, ranOn: r.ran_on || '', account: r.account || '', courseId: r.course_id || '' };
    return {
      id: r.id, type: r.type, typeName: TYPE_NAME[r.type] || r.type, status: r.status,
      state: jobState({ id: r.id, type: r.type, status: r.status, error: r.error, attempts: r.attempts, run_after: r.run_after, locked_until: r.locked_until, created_at: r.created_at, finished_at: r.finished_at, payload: {} }, o.now),
      courseId: r.course_id || '', courseTitle: ct.get(r.course_id) || '', lessonId: r.lesson_id || '', lessonTitle: lt.get(r.lesson_id) || '',
      attempts: r.attempts, createdAt: r.created_at, startedAt: r.started_at, finishedAt: r.finished_at, runAfter: r.run_after, lockedUntil: r.locked_until,
      ranOn: r.ran_on || '', account: r.account || '', createdBy: r.created_by || '', priority: r.priority || 0, step: String(J(r.progress)?.step || ''),
      error: r.error || '', errorPlain: e ? `${e.title}. ${e.why}` : '', errorNext: e ? e.next : '',
      why: whyWaiting(base, { now: o.now, pausedAll: o.paused.all, pausedCourses }),
    };
  });
  return { jobs, total, more, limit, offset };
}

/** Jobs per status and per type over the window. One covering index (created_at, status, type), so no table row is read. */
export async function jobCounts(db: D1Database, f: JobFilter, o: { now: Date; email: string }) {
  const since = sinceFor(o.now, { ...f, from: '' } as JobFilter);
  const window = f.older ? '' : 'WHERE created_at >= ?';
  const wb = f.older ? [] : [since];
  // INDEXED BY: the planner otherwise walks the status index and reads every row; the covering index reads no row at all. Falls back if the index is not there yet.
  const countSql = (idx: string) => `SELECT status, type, COUNT(*) AS n FROM academy_ai_jobs ${idx} ${window} GROUP BY status, type`;
  const by = await rows(db.prepare(countSql('INDEXED BY idx_ai_jobs_window')).bind(...wb)).catch(() => rows(db.prepare(countSql('')).bind(...wb)));
  const byStatus: Record<string, number> = {}, byType: Record<string, number> = {};
  for (const r of by) { byStatus[r.status] = (byStatus[r.status] || 0) + r.n; byType[r.type] = (byType[r.type] || 0) + r.n; }
  // a queued or running job older than the window would be invisible: say how many there are
  const old = f.older ? 0 : Number(((await db.prepare("SELECT COUNT(*) AS n FROM academy_ai_jobs WHERE status IN ('queued', 'running') AND created_at < ?").bind(since).first()) as any)?.n || 0);
  return { byStatus, byType, windowDays: f.older ? null : WINDOW_DAYS, olderActive: old };
}

// ---------------------------------------------------------------- actions
export type ActionName = 'retry' | 'stop' | 'delay' | 'next' | 'release' | 'delete';
export const ACTIONS: ActionName[] = ['retry', 'stop', 'delay', 'next', 'release', 'delete'];

export interface ActionBody {
  action: ActionName; ids?: string[]; all?: boolean; filter?: unknown; reason?: string; until?: string; olderThanDays?: number; confirm?: string;
  ackVersions?: boolean; ackRenders?: number; overBudgetOk?: boolean; preview?: boolean; proposalId?: string;
}
export interface Warning { kind: 'new_version' | 'render_cost'; jobId?: string; text: string }
export interface Skip { id: string; why: string }
export interface ActionResult {
  status: number; error?: string; action: ActionName; preview: boolean; requested: number; eligible: number; changed: number; skipped: number;
  skippedBy: Record<string, number>; skippedList: Skip[]; changedIds: string[]; warnings: Warning[];
  needs: { ackVersions?: boolean; ackRenders?: number; confirm?: string }; renders: { count: number; usd: number; each: number } | null; deleteCount?: number; filter?: JobFilter;
}
export interface ActionEnv { now: Date; allowPaid: boolean; budgetEnv: Record<string, unknown> }

const fail = (status: number, error: string, action: ActionName, extra: Partial<ActionResult> = {}): ActionResult => ({
  status, error, action, preview: false, requested: 0, eligible: 0, changed: 0, skipped: 0, skippedBy: {}, skippedList: [], changedIds: [], warnings: [], needs: {}, renders: null, ...extra,
});
const cleanReason = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 300) : '');
export const renderLine = (n: number, usd: number) => `This makes ${n} video render${n === 1 ? '' : 's'} on Modal: ${n} × about $${RENDER.usd.toFixed(2)} = about $${usd.toFixed(2)} of credit${usd !== Math.round(n * RENDER.usd * 100) / 100 ? ' (longer videos cost more)' : ''}.`;

/** The ids an action works on: the ticked ones, or everything matching the filter (stops at 200). */
async function pickIds(db: D1Database, body: ActionBody, a: Actor, env: ActionEnv): Promise<{ ids: string[]; filter?: JobFilter }> {
  if (!body.all) return { ids: [...new Set((body.ids || []).filter(x => typeof x === 'string' && ID.test(x)))].slice(0, SELECT_MAX) };
  const f = cleanFilter(body.filter as any);
  const { sql, binds } = buildWhere(f, { now: env.now, email: a.email, lessonIds: await lessonIdsFor(db, f.q) });
  const found = await rows(db.prepare(`SELECT id FROM academy_ai_jobs ${sql} ORDER BY created_at DESC, id LIMIT ${SELECT_MAX}`).bind(...binds));
  return { ids: found.map(r => r.id as string), filter: f };
}

const NEED: Record<Exclude<ActionName, 'delete'>, string> = {
  retry: 'only a failed job can be tried again', stop: 'only a waiting or failed job can be stopped', delay: 'only a waiting job can be delayed',
  next: 'only a waiting job can be moved ahead', release: 'only a running job whose lease has ended can be released',
};
const ok = (action: ActionName, s: string) => (action === 'retry' ? s === 'failed' : action === 'stop' ? s === 'queued' || s === 'failed' : action === 'delay' || action === 'next' ? s === 'queued' : s === 'running');

export async function runAction(db: D1Database, a: Actor, body: ActionBody, env: ActionEnv): Promise<ActionResult> {
  const action = body.action;
  if (!ACTIONS.includes(action)) return fail(400, `action must be one of ${ACTIONS.join(', ')}`, action);
  const preview = body.preview === true;
  if (!hasAcademy(a)) return fail(403, 'Forbidden', action);
  if (a.connector) return fail(403, 'An outside AI may only offer a retry or a stop; a person approves it in the AI engine panel.', action);
  if (action === 'delete') return runDelete(db, a, body, env);

  const picked = await pickIds(db, body, a, env);
  const ids = picked.ids;
  if (!ids.length) return fail(400, 'Pick at least one job.', action);
  if (ids.length > 1 && !isSuper(a)) return fail(403, 'Only a superadmin can act on several jobs at once. Pick one job, or ask a superadmin.', action);
  const reason = cleanReason(body.reason);
  if (action === 'stop' && reason.length < 5) return fail(400, 'Say why the job is stopped (at least a few words). The reason is kept in the log.', action);
  let runAfter = '';
  if (action === 'delay') {
    const t = Date.parse(String(body.until || ''));
    if (!Number.isFinite(t) || t < env.now.getTime() - 60_000 || t > env.now.getTime() + 30 * 86_400_000) return fail(400, 'Choose a time between now and 30 days from now.', action);
    runAfter = new Date(t).toISOString();
  }

  // what each job is now
  const have = new Map<string, any>();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    for (const r of await rows(db.prepare(`SELECT id, type, status, attempts, locked_until, run_after, payload FROM academy_ai_jobs WHERE id IN (${marks(part.length)})`).bind(...part))) have.set(r.id, { ...r, p: J(r.payload) });
  }
  const nowIso = env.now.toISOString();
  const skippedList: Skip[] = [], skippedBy: Record<string, number> = {};
  const skip = (id: string, why: string) => { skippedList.push({ id, why }); skippedBy[why] = (skippedBy[why] || 0) + 1; };
  const eligible: any[] = [];
  for (const id of ids) {
    const r = have.get(id);
    if (!r) { skip(id, 'it no longer exists'); continue; }
    if (!mayTouchType(a, r.type)) { skip(id, 'you have no right to this kind of job'); continue; }
    if (action === 'release') {
      if (r.status !== 'running') { skip(id, `it is "${r.status}", ${NEED.release}`); continue; }
      if (r.locked_until && r.locked_until >= nowIso) { skip(id, `its lease is still held until ${at(r.locked_until)}`); continue; }
    } else if (!ok(action, r.status)) { skip(id, `it is "${r.status}", ${NEED[action]}`); continue; }
    eligible.push(r);
  }

  // what a retry would create or cost
  const warnings: Warning[] = [];
  let renders: ActionResult['renders'] = null;
  const needs: ActionResult['needs'] = {};
  const budgetRefused = new Set<string>();
  if (action === 'retry' || action === 'release') {
    const rend = eligible.filter(r => isRender(r.type));
    if (rend.length && action === 'retry') {
      const budget = effectiveBudget(env.budgetEnv, env.allowPaid);
      const month = `${nowIso.slice(0, 7)}-01`;
      const drafts = await rows(db.prepare("SELECT script FROM academy_video_drafts WHERE status IN ('published', 'rendering') AND created_at >= ? LIMIT 2000").bind(month));
      const videosSoFar = drafts.length;
      const spent = estimateUsdByLength(drafts.map(d => scriptMinutes(J(d.script))));
      const drafted = await draftScripts(db, rend.map(r => r.p?.draftId).filter(Boolean));
      let usd = 0, n = 0;
      for (const r of rend) {
        const next = renderUsdFor(scriptMinutes(drafted.get(r.p?.draftId)));
        if (budget.monthlyUsd && wouldExceed(videosSoFar, n + 1, budget, { spentUsd: spent + usd, nextUsd: next }) && !(body.overBudgetOk === true && isSuper(a) && reason.length >= 5)) {
          budgetRefused.add(r.id); skip(r.id, budget.freeOnly ? freeCreditMessage(videosSoFar + n, budget) : overBudgetMessage(videosSoFar + n, budget)); continue;
        }
        usd += next; n++;
      }
      renders = { count: n, usd: Math.round(usd * 100) / 100, each: RENDER.usd };
      if (n) { warnings.push({ kind: 'render_cost', text: renderLine(n, renders.usd) }); needs.ackRenders = n; }
    }
    if (action === 'retry') {
      const scripts = eligible.filter(r => r.type === SCRIPT_JOB && r.p?.lessonId);
      const lessons = [...new Set(scripts.map(r => r.p.lessonId as string))];
      const review = new Map<string, number>();
      for (let i = 0; i < lessons.length; i += CHUNK) {
        const part = lessons.slice(i, i + CHUNK);
        for (const r of await rows(db.prepare(`SELECT lesson_id, MAX(version) AS v FROM academy_video_drafts WHERE lesson_id IN (${marks(part.length)}) AND status = 'review' GROUP BY lesson_id`).bind(...part))) review.set(r.lesson_id, Number(r.v));
      }
      for (const r of scripts) { const v = review.get(r.p.lessonId); if (v) warnings.push({ kind: 'new_version', jobId: r.id, text: `This lesson already has a script waiting for review (version ${v}). Retrying makes version ${v + 1}.` }); }
      if (warnings.some(w => w.kind === 'new_version')) needs.ackVersions = true;
    }
  }
  const go = eligible.filter(r => !budgetRefused.has(r.id));
  const base: ActionResult = {
    status: 200, action, preview, requested: ids.length, eligible: go.length, changed: 0, skipped: skippedList.length, skippedBy, skippedList: skippedList.slice(0, 25), changedIds: [], warnings, needs, renders, filter: picked.filter,
  };
  if (preview) return base;
  if (!go.length) return { ...base, status: 409, error: skippedList[0]?.why ? `Nothing was changed: ${skippedList[0].why}.` : 'Nothing was changed.' };
  if (needs.ackVersions && body.ackVersions !== true) return { ...base, status: 409, error: 'Tick the box to confirm that this makes a newer version of a script that is waiting for review.' };
  if (needs.ackRenders && Number(body.ackRenders) !== needs.ackRenders) return { ...base, status: 409, error: `A render costs money. Confirm the cost of ${needs.ackRenders} render${needs.ackRenders === 1 ? '' : 's'} to go on.` };

  // the change: one statement per chunk, each naming the status the job must still have
  const progress = (t: string) => JSON.stringify({ step: t, done: 0, total: 0 });
  const stmts: D1PreparedStatement[] = [];
  const idsOf = (list: any[]) => list.map(r => r.id as string);
  const chunks = (list: string[]) => { const o: string[][] = []; for (let i = 0; i < list.length; i += CHUNK) o.push(list.slice(i, i + CHUNK)); return o; };
  const who = a.email;
  for (const part of chunks(idsOf(go))) {
    const m = marks(part.length);
    if (action === 'retry') stmts.push(db.prepare(`UPDATE academy_ai_jobs SET status = 'queued', attempts = 0, run_after = ?, error = NULL, progress = ?, result = NULL, started_at = NULL, finished_at = NULL, locked_until = NULL, priority = 0,
        payload = CASE WHEN json_valid(payload) THEN json_remove(payload, '$.lostRunner') ELSE payload END WHERE id IN (${m}) AND status = 'failed' RETURNING id, type, payload`).bind(nowIso, progress(`Queued again by ${who}`), ...part));
    else if (action === 'release') stmts.push(db.prepare(`UPDATE academy_ai_jobs SET status = 'queued', locked_until = NULL, run_after = ?, progress = ? WHERE id IN (${m}) AND status = 'running' AND (locked_until IS NULL OR locked_until < ?) RETURNING id, type, payload`).bind(nowIso, progress(`Released by ${who}`), ...part, nowIso));
    else if (action === 'delay') stmts.push(db.prepare(`UPDATE academy_ai_jobs SET run_after = ? WHERE id IN (${m}) AND status = 'queued' RETURNING id, type, payload`).bind(runAfter, ...part));
    else if (action === 'next') stmts.push(db.prepare(`UPDATE academy_ai_jobs SET priority = (SELECT COALESCE(MAX(priority), 0) + 1 FROM academy_ai_jobs WHERE status = 'queued'), run_after = NULL WHERE id IN (${m}) AND status = 'queued' RETURNING id, type, payload`).bind(...part));
    else {   // stop: a waiting job and a failed job are each expected to still be what they were
      for (const st of ['queued', 'failed'] as const) {
        const sub = part.filter(id => have.get(id)?.status === st);
        if (sub.length) stmts.push(db.prepare(`UPDATE academy_ai_jobs SET status = 'failed', error = ?, finished_at = ?, locked_until = NULL, run_after = NULL WHERE id IN (${marks(sub.length)}) AND status = '${st}' RETURNING id, type, payload`).bind(`Stopped by ${who}: ${reason}`, nowIso, ...sub));
      }
    }
  }
  const out = await db.batch(stmts);
  const changedRows = out.flatMap(r => ((r.results || []) as any[]));
  const changedIds = changedRows.map(r => r.id as string);

  // the draft behind a script or render job moves with it, so the lesson is not left "busy" or stuck on a failed draft
  const draftsOf = (type: string) => [...new Set(changedRows.filter(r => r.type === type).map(r => J(r.payload)?.draftId).filter((x): x is string => typeof x === 'string' && ID.test(x)))];
  const upd = nowIso;
  const after: D1PreparedStatement[] = [];
  for (const part of chunks(draftsOf(SCRIPT_JOB))) {
    const m = marks(part.length);
    if (action === 'retry') after.push(db.prepare(`UPDATE academy_video_drafts SET status = 'writing', error = NULL, updated_at = ?,
        version = CASE WHEN (SELECT MAX(x.version) FROM academy_video_drafts x WHERE x.lesson_id = academy_video_drafts.lesson_id) > version THEN (SELECT MAX(x.version) FROM academy_video_drafts x WHERE x.lesson_id = academy_video_drafts.lesson_id) + 1 ELSE version END
        WHERE id IN (${m}) AND status = 'failed'`).bind(upd, ...part));
    if (action === 'stop') after.push(db.prepare(`UPDATE academy_video_drafts SET status = 'failed', error = ?, updated_at = ? WHERE id IN (${m}) AND status = 'writing'`).bind(`Stopped by ${who}: ${reason}`.slice(0, 1500), upd, ...part));
  }
  for (const part of chunks(draftsOf(RENDER_JOB))) {
    const m = marks(part.length);
    if (action === 'retry') after.push(db.prepare(`UPDATE academy_video_drafts SET status = 'rendering', error = NULL, updated_at = ? WHERE id IN (${m}) AND status = 'failed'`).bind(upd, ...part));
    if (action === 'stop') after.push(db.prepare(`UPDATE academy_video_drafts SET status = 'failed', error = ?, updated_at = ? WHERE id IN (${m}) AND status = 'rendering'`).bind(`Stopped by ${who}: ${reason}`.slice(0, 1500), upd, ...part));
  }
  if (after.length) await db.batch(after);

  // the ones that did not change were taken by someone else in the meantime
  const won = new Set(changedIds);
  const lost = go.filter(r => !won.has(r.id));
  if (lost.length) {
    const now2 = new Map<string, string>();
    for (const part of chunks(idsOf(lost))) for (const r of await rows(db.prepare(`SELECT id, status FROM academy_ai_jobs WHERE id IN (${marks(part.length)})`).bind(...part))) now2.set(r.id, r.status);
    for (const r of lost) skip(r.id, now2.has(r.id) ? `it changed while you were acting: it is now "${now2.get(r.id)}"` : 'it was deleted while you were acting');
  }
  return { ...base, changed: changedIds.length, changedIds, skipped: skippedList.length, skippedBy, skippedList: skippedList.slice(0, 25) };
}

async function draftScripts(db: D1Database, draftIds: string[]) {
  const m = new Map<string, any>();
  for (let i = 0; i < draftIds.length; i += CHUNK) {
    const part = draftIds.slice(i, i + CHUNK);
    for (const r of await rows(db.prepare(`SELECT id, script FROM academy_video_drafts WHERE id IN (${marks(part.length)})`).bind(...part))) m.set(r.id, J(r.script));
  }
  return m;
}

/** Delete finished and failed rows older than an age. Never a waiting or running job. Counted first, then confirmed by typing the count. */
async function runDelete(db: D1Database, a: Actor, body: ActionBody, env: ActionEnv): Promise<ActionResult> {
  const action: ActionName = 'delete';
  if (!isSuper(a)) return fail(403, 'Only a superadmin can delete jobs.', action);
  const days = Math.floor(Number(body.olderThanDays));
  if (!Number.isFinite(days) || days < 1 || days > 365) return fail(400, 'Choose an age between 1 and 365 days.', action);
  const f = cleanFilter(body.filter as any);
  const cutoff = iso(env.now.getTime() - days * 86_400_000);
  const w = ["status IN ('done', 'failed')", 'created_at < ?'], b: unknown[] = [cutoff];
  const st = f.status.filter(s => s === 'done' || s === 'failed');
  if (st.length) { w.push(`status IN (${marks(st.length)})`); b.push(...st); }
  if (f.type.length) { w.push(`type IN (${marks(f.type.length)})`); b.push(...f.type); }
  if (f.courseId) { w.push("json_extract(payload, '$.courseId') = ?"); b.push(f.courseId); }
  const where = w.join(' AND ');
  const total = Number(((await db.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM academy_ai_jobs WHERE ${where} LIMIT ${DELETE_MAX + 1})`).bind(...b).first()) as any)?.n || 0);
  const count = Math.min(total, DELETE_MAX);
  const typed = `delete ${count}`;
  const base: ActionResult = { status: 200, action, preview: body.preview === true, requested: count, eligible: count, changed: 0, skipped: 0, skippedBy: {}, skippedList: [], changedIds: [], warnings: [], needs: { confirm: typed }, renders: null, deleteCount: count, filter: f };
  if (body.preview === true) return base;
  if (!count) return { ...base, status: 409, error: 'No finished or failed job is older than that.' };
  const reason = cleanReason(body.reason);
  if (reason.length < 5) return { ...base, status: 400, error: 'Say why they are deleted. The reason is kept in the log.' };
  if (String(body.confirm || '').trim().toLowerCase() !== typed) return { ...base, status: 409, error: `Type "${typed}" to confirm.` };
  const res = await db.prepare(`DELETE FROM academy_ai_jobs WHERE id IN (SELECT id FROM academy_ai_jobs WHERE ${where} ORDER BY created_at LIMIT ${DELETE_MAX}) AND status IN ('done', 'failed') RETURNING id`).bind(...b).all();
  const gone = ((res.results || []) as any[]).map(r => r.id as string);
  return { ...base, changed: gone.length, changedIds: gone.slice(0, 50), eligible: count };
}

// ---------------------------------------------------------------- proposals from an outside AI
export const PROPOSE_MAX = 50;
export interface Proposal { id: string; action: 'retry' | 'stop'; jobIds: string[]; reason: string; proposedBy: string; proposedAt: string }

/** An outside AI may only offer. Renders (they cost money) are never offered. */
export async function propose(db: D1Database, a: Actor, body: { action?: unknown; ids?: unknown; reason?: unknown }, now: Date): Promise<{ status: number; error?: string; proposalId?: string; ids?: string[]; refused?: Skip[]; already?: boolean }> {
  if (!hasAcademy(a)) return { status: 403, error: 'Forbidden' };
  const action = body.action === 'retry' || body.action === 'stop' ? body.action : null;
  if (!action) return { status: 400, error: 'action must be "retry" or "stop"' };
  const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).filter((x): x is string => typeof x === 'string' && ID.test(x)))].slice(0, PROPOSE_MAX);
  if (!ids.length) return { status: 400, error: 'ids is required (up to 50 job ids)' };
  const reason = cleanReason(body.reason);
  if (reason.length < 5) return { status: 400, error: 'Say why, in a sentence: the person who approves it reads this.' };
  const have = await rows(db.prepare(`SELECT id, type, status FROM academy_ai_jobs WHERE id IN (${marks(ids.length)})`).bind(...ids));
  const refused: Skip[] = [], good: string[] = [];
  for (const id of ids) {
    const r = have.find(x => x.id === id);
    if (!r) refused.push({ id, why: 'no such job' });
    else if (isRender(r.type)) refused.push({ id, why: 'a render costs money: a person retries or stops it in the panel' });
    else if (!mayTouchType(a, r.type)) refused.push({ id, why: 'you have no right to this kind of job' });
    else if (!ok(action, r.status)) refused.push({ id, why: `it is "${r.status}", ${NEED[action]}` });
    else good.push(id);
  }
  if (!good.length) return { status: 409, error: `Nothing to offer: ${refused[0]?.why}.`, refused };
  const key = JSON.stringify([...good].sort());
  const dup = (await rows(db.prepare("SELECT id, job_ids FROM academy_job_proposals WHERE status = 'pending' AND action = ? ORDER BY proposed_at DESC LIMIT 50").bind(action))).find(r => JSON.stringify([...(J(r.job_ids) as string[])].sort()) === key);
  if (dup) return { status: 200, proposalId: dup.id, ids: good, refused, already: true };
  const id = crypto.randomUUID();
  await db.prepare("INSERT INTO academy_job_proposals (id, action, job_ids, reason, status, proposed_by, proposed_at) VALUES (?, ?, ?, ?, 'pending', ?, ?)").bind(id, action, JSON.stringify(good), reason, a.email, now.toISOString()).run();
  return { status: 201, proposalId: id, ids: good, refused };
}

export async function pendingProposals(db: D1Database): Promise<Proposal[]> {
  return (await rows(db.prepare("SELECT id, action, job_ids, reason, proposed_by, proposed_at FROM academy_job_proposals WHERE status = 'pending' ORDER BY proposed_at DESC LIMIT 30")))
    .map(r => ({ id: r.id, action: r.action, jobIds: J(r.job_ids) as string[], reason: r.reason, proposedBy: r.proposed_by || '', proposedAt: r.proposed_at }));
}

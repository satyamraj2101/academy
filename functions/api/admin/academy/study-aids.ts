import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { KINDS, STATUSES, APPROVED, cleanBody, type AidKind } from '../../academy/_studyAids';

interface Env { DB?: D1Database; [more: string]: unknown }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const j = (s: string | null) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const MAX_BULK = 500;
const MAX_SAVE = 200;

// GET /study-aids?courseId=...[&status=draft|approved|rejected][&lessonId=...]  -> what the review screen lists
//   Each item carries the lesson it belongs to and the part of the lesson it was written from, so an author can check it.
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  if (!hasPermission(auth.context.admin, 'academy')) return errorResponse('Forbidden', 403);
  const { db } = auth.context;
  const q = new URL(request.url).searchParams;
  const courseId = q.get('courseId'), lessonId = q.get('lessonId'), status = q.get('status');
  if (!courseId && !lessonId) return errorResponse('courseId or lessonId is required', 400);
  if (status && !(STATUSES as readonly string[]).includes(status)) return errorResponse('Unknown status', 400);

  const where: string[] = [], binds: unknown[] = [];
  if (courseId) { where.push('a.course_id = ?'); binds.push(courseId); }
  if (lessonId) { where.push('a.lesson_id = ?'); binds.push(lessonId); }
  if (status) { where.push('a.status = ?'); binds.push(status); }
  try {
    const { results } = await db.prepare(`
      SELECT a.id, a.course_id, a.lesson_id, a.kind, a.ref_id, a.body, a.source_excerpt, a.status, a.edited, a.model, a.created_at, a.reviewed_by, a.reviewed_at, l.title AS lesson_title, m.sort_order AS m_sort, l.sort_order AS l_sort
      FROM academy_study_aids a LEFT JOIN academy_lessons l ON l.id = a.lesson_id LEFT JOIN academy_modules m ON m.id = l.module_id
      WHERE ${where.join(' AND ')} ORDER BY m.sort_order, l.sort_order, a.kind, a.ref_id LIMIT 2000`).bind(...binds).all();
    const items = ((results || []) as any[]).map(({ m_sort, l_sort, ...r }) => ({ ...r, body: j(r.body), edited: !!r.edited }));
    const counts = { draft: 0, approved: 0, rejected: 0 } as Record<string, number>;
    for (const i of items) counts[i.status] = (counts[i.status] || 0) + 1;
    return corsResponse({ items, counts });
  } catch {
    return corsResponse({ items: [], counts: { draft: 0, approved: 0, rejected: 0 }, missingTable: true });
  }
};

// PATCH /study-aids { id, body?, status? }  -> edit the words and/or approve or reject one item.
//   Changing the words of an approved item puts it back to a draft unless the same request approves it, so an edit is always looked at again.
export const onRequestPatch: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let b: any; try { b = await request.json(); } catch { return errorResponse('Invalid JSON', 400); }
  if (!b?.id || typeof b.id !== 'string') return errorResponse('id is required', 400);
  if (b.status !== undefined && !(STATUSES as readonly string[]).includes(b.status)) return errorResponse('Unknown status', 400);
  const row = await db.prepare('SELECT * FROM academy_study_aids WHERE id = ?').bind(b.id).first() as any;
  if (!row) return errorResponse('Not found', 404);

  let body = row.body as string, edited = row.edited as number, status = row.status as string;
  if (b.body !== undefined) {
    const c = cleanBody(row.kind as AidKind, b.body, { answerText: row.answer_text });
    if (!c.ok) return errorResponse(c.error, 422);
    body = JSON.stringify(c.body); edited = 1;
    if (status === APPROVED) status = 'draft';
  }
  if (b.status !== undefined) status = b.status;
  // Whatever is being approved is checked again, edited or not: a hint that gives the answer away never goes live.
  if (status === APPROVED) {
    const c = cleanBody(row.kind as AidKind, j(body), { answerText: row.answer_text });
    if (!c.ok) return errorResponse(`Not approved: ${c.error}`, 422);
  }
  await db.prepare('UPDATE academy_study_aids SET body = ?, edited = ?, status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?')
    .bind(body, edited, status, admin.email, new Date().toISOString(), b.id).run();
  await logAdminAction(db, admin.email, `academy.study_aid.${status}`, 'study_aid', b.id, { kind: row.kind, edited: !!edited }, request);
  return corsResponse({ id: b.id, status, edited: !!edited });
};

// POST /study-aids
//   { action: 'approve' | 'reject', ids: [...] }                    -> bulk (an item that fails its checks is skipped and counted)
//   { action: 'approve_all', courseId, lessonId? }                  -> approve every draft of a course or lesson
//   { action: 'save', items: [...] }                                -> the runner only: store generated drafts
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let b: any; try { b = await request.json(); } catch { return errorResponse('Invalid JSON', 400); }
  const now = new Date().toISOString();

  if (b?.action === 'save') {
    if (admin.role !== 'service' && admin.role !== 'superadmin') return errorResponse('Forbidden — the AI job saves these', 403);
    const items = Array.isArray(b.items) ? b.items.slice(0, MAX_SAVE) : [];
    let saved = 0, skipped = 0; const problems: string[] = [];
    for (const it of items) {
      const kind = it?.kind as AidKind;
      if (!(KINDS as readonly string[]).includes(kind) || !it.courseId || !it.lessonId) { skipped++; continue; }
      const c = cleanBody(kind, it.body, { answerText: String(it.answerText || '') });
      if (!c.ok) { skipped++; problems.push(`${kind} ${it.refId || ''}: ${c.error}`); continue; }
      // A draft or a rejected item is replaced by a new draft. An approved one is never overwritten: reject it first to have it written again.
      const r = await db.prepare(`
        INSERT INTO academy_study_aids (id, course_id, lesson_id, kind, ref_id, body, source_excerpt, source_hash, answer_text, status, edited, model, job_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 0, ?, ?, ?)
        ON CONFLICT (lesson_id, kind, ref_id) DO UPDATE SET body = excluded.body, source_excerpt = excluded.source_excerpt, source_hash = excluded.source_hash, answer_text = excluded.answer_text,
          status = 'draft', edited = 0, model = excluded.model, job_id = excluded.job_id, created_at = excluded.created_at, reviewed_by = NULL, reviewed_at = NULL
        WHERE academy_study_aids.status <> 'approved'`)
        .bind(crypto.randomUUID(), String(it.courseId), String(it.lessonId), kind, String(it.refId || ''), JSON.stringify(c.body), String(it.sourceExcerpt || '').slice(0, 4000), String(it.sourceHash || '').slice(0, 40), String(it.answerText || '').slice(0, 400), String(it.model || '').slice(0, 80), it.jobId ? String(it.jobId) : null, now).run();
      if ((r.meta?.changes ?? 1) > 0) saved++; else skipped++;
    }
    return corsResponse({ saved, skipped, problems: problems.slice(0, 20) });
  }

  if (b?.action === 'approve' || b?.action === 'reject' || b?.action === 'approve_all') {
    let rows: any[];
    if (b.action === 'approve_all') {
      if (!b.courseId) return errorResponse('courseId is required', 400);
      const { results } = await db.prepare(`SELECT * FROM academy_study_aids WHERE course_id = ? AND status = 'draft'${b.lessonId ? ' AND lesson_id = ?' : ''} LIMIT ${MAX_BULK}`).bind(...(b.lessonId ? [b.courseId, b.lessonId] : [b.courseId])).all();
      rows = (results || []) as any[];
    } else {
      const ids = (Array.isArray(b.ids) ? b.ids : []).filter((x: unknown) => typeof x === 'string').slice(0, MAX_BULK);
      if (!ids.length) return errorResponse('ids are required', 400);
      const { results } = await db.prepare(`SELECT * FROM academy_study_aids WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all();
      rows = (results || []) as any[];
    }
    const status = b.action === 'reject' ? 'rejected' : APPROVED;
    const stmts: D1PreparedStatement[] = []; let skipped = 0;
    for (const r of rows) {
      if (status === APPROVED && !cleanBody(r.kind, j(r.body), { answerText: r.answer_text }).ok) { skipped++; continue; }
      stmts.push(db.prepare('UPDATE academy_study_aids SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?').bind(status, admin.email, now, r.id));
    }
    if (stmts.length) await db.batch(stmts);
    await logAdminAction(db, admin.email, `academy.study_aid.bulk_${status}`, 'study_aid', String(b.courseId || ''), { count: stmts.length, skipped }, request);
    return corsResponse({ changed: stmts.length, skipped });
  }
  return errorResponse('Unknown action', 400);
};

// Q15, Q16, X6: sources, screenshots and logos of a lesson, and the vendor screen versions the courses should show.
// GET  ?lessonId=          the lesson's records, its pictures, the vendor versions and the lesson's state
// GET  ?courseId=          every lesson's state and the findings the publish check shows
// POST { action: 'save', lessonId, id?, record }   add or change a record (a change to a screenshot or logo needs a new check)
//      { action: 'check', id }                     a person checked this screenshot or logo
//      { action: 'delete', id }
//      { action: 'vendor', name, currentVersion }  set a vendor's current screen version
//      { action: 'vendor_delete', vendor }
import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { cleanRecord, lessonStates, picturesOf, sourceFindings, vendorKey } from './_lessonSources';
import { courseSourceFacts, toRecord, vendorVersions } from './_lessonSourcesDb';

interface Env { DB?: D1Database }
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;
const today = () => new Date().toISOString().slice(0, 10);

async function courseOf(db: D1Database, lessonId: string): Promise<string | null> {
  const r = await db.prepare('SELECT m.course_id FROM academy_lessons l JOIN academy_modules m ON m.id = l.module_id WHERE l.id = ?').bind(lessonId).first() as any;
  return r?.course_id || null;
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  const q = new URL(request.url).searchParams;
  const lessonId = q.get('lessonId') || '', courseId = q.get('courseId') || '';
  if (ID.test(courseId)) {
    const f = await courseSourceFacts(db, courseId);
    return corsResponse({ states: lessonStates(f.lessons, f.records, f.vendors, today()), findings: sourceFindings(f.lessons, f.records, f.vendors, today()), vendors: f.vendors });
  }
  if (!ID.test(lessonId)) return errorResponse('lessonId or courseId is required', 400);
  const lesson = await db.prepare('SELECT id, title FROM academy_lessons WHERE id = ?').bind(lessonId).first() as any;
  if (!lesson) return errorResponse('Lesson not found', 404);
  const blocks = (((await db.prepare('SELECT section_type, content FROM academy_lesson_sections WHERE lesson_id = ?').bind(lessonId).all()).results) || []) as any[];
  const records = (((await db.prepare('SELECT * FROM academy_lesson_sources WHERE lesson_id = ? ORDER BY created_at').bind(lessonId).all()).results) || []).map(toRecord);
  const vendors = await vendorVersions(db);
  const pictures = picturesOf(blocks);
  return corsResponse({ records, pictures, vendors, state: lessonStates([{ id: lessonId, title: lesson.title, pictures }], records, vendors, today())[0] });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const now = new Date().toISOString();
  const action = String(body?.action || '');

  if (action === 'vendor') {
    const name = String(body?.name || '').replace(/\s+/g, ' ').trim().slice(0, 60), version = String(body?.currentVersion || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name || !version) return errorResponse('Give the vendor and its current screen version', 400);
    await db.prepare('INSERT INTO academy_vendor_versions (vendor, name, current_version, updated_by, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(vendor) DO UPDATE SET name = excluded.name, current_version = excluded.current_version, updated_by = excluded.updated_by, updated_at = excluded.updated_at')
      .bind(vendorKey(name), name, version, admin.email, now).run();
    await logAdminAction(db, admin.email, 'academy.vendor.version', 'vendor', vendorKey(name), { version }, request);
    return corsResponse({ ok: true, vendors: await vendorVersions(db) });
  }
  if (action === 'vendor_delete') {
    await db.prepare('DELETE FROM academy_vendor_versions WHERE vendor = ?').bind(vendorKey(String(body?.vendor || ''))).run();
    return corsResponse({ ok: true, vendors: await vendorVersions(db) });
  }

  if (action === 'check' || action === 'delete') {
    const id = String(body?.id || '');
    if (!ID.test(id)) return errorResponse('id is required', 400);
    const row = await db.prepare('SELECT * FROM academy_lesson_sources WHERE id = ?').bind(id).first() as any;
    if (!row) return errorResponse('Record not found', 404);
    if (action === 'delete') {
      await db.prepare('DELETE FROM academy_lesson_sources WHERE id = ?').bind(id).run();
      await logAdminAction(db, admin.email, 'academy.source.delete', 'lesson', row.lesson_id, { kind: row.kind, title: row.title }, request);
      return corsResponse({ ok: true });
    }
    if (row.kind !== 'screenshot' && row.kind !== 'logo') return errorResponse('Only screenshots and logos are checked', 400);
    await db.prepare('UPDATE academy_lesson_sources SET checked_by = ?, checked_at = ?, updated_at = ? WHERE id = ?').bind(admin.email, now, now, id).run();
    await logAdminAction(db, admin.email, 'academy.source.check', 'lesson', row.lesson_id, { kind: row.kind, ref: row.ref }, request);
    return corsResponse({ ok: true, record: toRecord({ ...row, checked_by: admin.email, checked_at: now }) });
  }

  if (action !== 'save') return errorResponse('Unknown action', 400);
  const lessonId = String(body?.lessonId || '');
  if (!ID.test(lessonId)) return errorResponse('lessonId is required', 400);
  const courseId = await courseOf(db, lessonId);
  if (!courseId) return errorResponse('Lesson not found', 404);
  const c = cleanRecord(body?.record);
  if ('problems' in c) return corsResponse({ error: c.problems[0], problems: c.problems }, 400);
  const r = c.record;
  const id = body?.id ? String(body.id) : '';
  if (id) {
    if (!ID.test(id)) return errorResponse('Bad id', 400);
    const old = await db.prepare('SELECT * FROM academy_lesson_sources WHERE id = ? AND lesson_id = ?').bind(id, lessonId).first() as any;
    if (!old) return errorResponse('Record not found in this lesson', 404);
    // the check was of the record as it stood: a changed picture, vendor or version needs a new one
    const keepCheck = old.kind === r.kind && old.ref === r.ref && old.vendor === r.vendor && old.screen_version === r.screenVersion && old.permission === r.permission;
    await db.prepare('UPDATE academy_lesson_sources SET kind = ?, ref = ?, title = ?, origin = ?, permission = ?, vendor = ?, screen_version = ?, refresh_by = ?, note = ?, checked_by = ?, checked_at = ?, updated_at = ? WHERE id = ?')
      .bind(r.kind, r.ref, r.title, r.origin, r.permission, r.vendor, r.screenVersion, r.refreshBy, r.note, keepCheck ? old.checked_by : null, keepCheck ? old.checked_at : null, now, id).run();
  } else {
    const n = await db.prepare('SELECT COUNT(*) AS n FROM academy_lesson_sources WHERE lesson_id = ?').bind(lessonId).first() as any;
    if ((n?.n || 0) >= 200) return errorResponse('A lesson keeps at most 200 records', 400);
    await db.prepare('INSERT INTO academy_lesson_sources (id, course_id, lesson_id, kind, ref, title, origin, permission, vendor, screen_version, refresh_by, note, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), courseId, lessonId, r.kind, r.ref, r.title, r.origin, r.permission, r.vendor, r.screenVersion, r.refreshBy, r.note, admin.email, now, now).run();
  }
  await logAdminAction(db, admin.email, 'academy.source.save', 'lesson', lessonId, { kind: r.kind, title: r.title }, request);
  return corsResponse({ ok: true });
};

import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { batched, seed } from './_briefStore';
import { RES_META } from './_discoveryDb';
import { cleanDoc, emptyDoc, linkResources, stampLonger, readiness, lessonsOf, briefAnswersFrom, lessonBody, type DiscoveryDoc } from './_discovery';
import { comparePlan, planToCourse, courseToPlan, type SyncOp } from './_plan';
import { collectPlanFacts } from './_planDb';
import { propose, logEdit, isConnector } from './_planChangeDb';

interface Env { DB?: D1Database; ASSETS_BUCKET?: R2Bucket }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;
const idOf = (v: unknown) => (typeof v === 'string' && ID.test(v) ? v : '');

async function resourcesOf(db: D1Database, id: string) {
  const { results } = await db.prepare(`SELECT ${RES_META} FROM academy_discovery_resources WHERE discovery_id = ? ORDER BY created_at, id`).bind(id).all();
  return ((results || []) as any[]).map(r => ({ ...r, url: r.url || '', mime: r.mime || '', note: r.note || '', extracted: r.extracted || '' }));
}
/** For the cloud worker only: every resource with its full text and its saved analysis. */
async function resourcesFull(db: D1Database, id: string) {
  const { results } = await db.prepare('SELECT id, kind, name, url, mime, size, note, extracted, text, analysis, analysis_hash FROM academy_discovery_resources WHERE discovery_id = ? ORDER BY created_at, id').bind(id).all();
  return ((results || []) as any[]).map(r => ({ ...r, url: r.url || '', mime: r.mime || '', note: r.note || '', text: r.text || '', analysis: (() => { try { return r.analysis ? JSON.parse(r.analysis) : null; } catch { return null; } })() }));
}

/** Keeps the links from the outline to the real course (lessonId, moduleId) when a save did not send them. */
function keepLinks(old: DiscoveryDoc, next: DiscoveryDoc): DiscoveryDoc {
  const oldL = new Map(lessonsOf(old).map(x => [x.lesson.id, x.lesson.lessonId])), oldM = new Map(old.modules.map(m => [m.id, m.moduleId]));
  return { ...next, modules: next.modules.map(m => ({ ...m, ...(!m.moduleId && oldM.get(m.id) ? { moduleId: oldM.get(m.id) } : {}), lessons: m.lessons.map(l => ({ ...l, ...(!l.lessonId && oldL.get(l.id) ? { lessonId: oldL.get(l.id) } : {}) })) })) };
}

const parseDoc = (raw: string): DiscoveryDoc => { try { return cleanDoc(JSON.parse(raw)).doc; } catch { return emptyDoc(); } };

// GET    /discovery            the sessions, newest first
// GET    /discovery?id=        one session with its document, resources (without their text) and readiness
// GET    /discovery?id=&compare=1   the plan against the real course: status per item, drift, what exists only in the course
// POST   /discovery            { title?, doc? } start a session  |  { action: 'create-course', id, version } make the course from it
//                              { action: 'sync-course', id, version, direction?: 'push'|'pull', dryRun? } bring course and plan in line
//                              { action: 'adopt-course', courseId } make a plan for a course that has none
// PUT    /discovery            { id, version, title?, doc } save; refused (409) if someone saved a newer version
// DELETE /discovery?id=        remove a session and its files (a course made from it stays)
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  if (!hasPermission(auth.context.admin, 'academy')) return errorResponse('Forbidden', 403);
  const { db } = auth.context;
  const id = new URL(request.url).searchParams.get('id');
  if (id) {
    if (!ID.test(id)) return errorResponse('Invalid id', 400);
    const row = await db.prepare('SELECT id, title, status, doc, version, course_id, created_by, created_at, updated_by, updated_at FROM academy_discovery WHERE id = ?').bind(id).first() as any;
    if (!row) return errorResponse('Discovery not found', 404);
    const doc = parseDoc(row.doc);
    // ?compare=1: the plan against the real course (status per item, what drifted, what exists only in the course)
    if (new URL(request.url).searchParams.get('compare') === '1') {
      if (!row.course_id) return corsResponse({ id, courseId: null, version: row.version, plan: null });
      const facts = await collectPlanFacts(db, row.course_id);
      if (!facts) return corsResponse({ id, courseId: row.course_id, version: row.version, plan: null, error: 'The course no longer exists.' });
      return corsResponse({ id, courseId: row.course_id, version: row.version, plan: comparePlan(doc, facts) });
    }
    // the worker (service key) asks for ?full=1 to read the documents; a person never needs the text in this call
    if (new URL(request.url).searchParams.get('full') === '1') {
      if (auth.context.admin.role !== 'service' && auth.context.admin.role !== 'superadmin') return errorResponse('Forbidden', 403);
      return corsResponse({ ...row, doc, resources: await resourcesFull(db, id) });
    }
    return corsResponse({ ...row, doc, resources: await resourcesOf(db, id), readiness: readiness(doc) });
  }
  const { results } = await db.prepare('SELECT id, title, status, doc, version, course_id, created_by, created_at, updated_at FROM academy_discovery ORDER BY COALESCE(updated_at, created_at) DESC LIMIT 100').all();
  const sessions = ((results || []) as any[]).map(r => {
    const doc = parseDoc(r.doc), rd = readiness(doc);
    return { id: r.id, title: r.title, status: r.status, course_id: r.course_id, version: r.version, created_by: r.created_by, created_at: r.created_at, updated_at: r.updated_at, modules: doc.modules.length, lessons: lessonsOf(doc).length, score: rd.score, ready: rd.ready };
  });
  return corsResponse({ sessions });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const now = new Date().toISOString();

  if (body?.action === 'create-course') {
    const id = idOf(body?.id);
    if (!id) return errorResponse('id is required', 400);
    const row = await db.prepare('SELECT id, title, status, doc, version, course_id FROM academy_discovery WHERE id = ?').bind(id).first() as any;
    if (!row) return errorResponse('Discovery not found', 404);
    if (row.status === 'converted' || row.course_id) return corsResponse({ error: 'A course was already created from this discovery.', courseId: row.course_id }, 409);
    if (Number.isInteger(body?.version) && body.version !== row.version) return corsResponse({ error: 'This discovery changed since you opened it. Reload it first.', version: row.version }, 409);
    const doc = parseDoc(row.doc), rd = readiness(doc);
    if (!rd.ready) return corsResponse({ error: 'The discovery is not ready yet.', blocking: rd.blocking }, 409);

    // claim it first so a double click cannot create two courses
    // (a claim older than five minutes is a crashed attempt and may be taken over)
    const stale = new Date(Date.now() - 5 * 60_000).toISOString();
    const claim = await db.prepare("UPDATE academy_discovery SET status = 'converting', updated_at = ? WHERE id = ? AND (status = 'draft' OR (status = 'converting' AND updated_at < ?))").bind(now, id, stale).run();
    if (!claim.meta?.changes) return errorResponse('This discovery is already being turned into a course.', 409);

    const courseId = crypto.randomUUID();
    const moduleIds: string[] = [], lessonIds: string[] = [];
    try {
      const stmts: D1PreparedStatement[] = [
        db.prepare(`INSERT INTO academy_courses (id, title, description, level, duration, price_usd, price_inr, category, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, 0, '', 'draft', ?, ?)`)
          .bind(courseId, doc.brief.topic.slice(0, 200), doc.brief.goal.slice(0, 600), doc.brief.level || 'Beginner', doc.brief.duration, now, now),
      ];
      const lessonMap: Record<string, string> = {};
      const next: DiscoveryDoc = JSON.parse(JSON.stringify(doc));
      next.modules.forEach((m, mi) => {
        const mid = crypto.randomUUID(); m.moduleId = mid; moduleIds.push(mid);
        stmts.push(db.prepare('INSERT INTO academy_modules (id, course_id, title, description, sort_order, is_published) VALUES (?, ?, ?, ?, ?, 1)').bind(mid, courseId, m.title, m.description, mi + 1));
        m.lessons.forEach((l, li) => {
          const lid = crypto.randomUUID(); l.lessonId = lid; lessonMap[l.id] = lid; lessonIds.push(lid);
          stmts.push(db.prepare(`INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_published) VALUES (?, ?, ?, 'blocks', ?, 1)`).bind(lid, mid, l.title, li + 1));
          stmts.push(db.prepare(`INSERT INTO academy_lesson_sections (id, lesson_id, section_type, sort_order, content, is_mandatory, created_at) VALUES (?, ?, 'markdown', 1, ?, 1, ?)`).bind(crypto.randomUUID(), lid, lessonBody(l, m), now));
        });
      });
      await batched(db, stmts);
      // the questions the video studio asks are answered from the discovery, so the creator is not asked twice
      await seed(db, courseId, lessonIds);
      const answers = briefAnswersFrom(doc, lessonMap);
      await batched(db, answers.map(a => db.prepare('UPDATE academy_course_briefs SET answer = ?, skipped = 0, updated_by = ?, updated_at = ? WHERE course_id = ? AND lesson_id = ? AND qkey = ?').bind(a.answer.slice(0, 20_000), `discovery:${admin.email}`, now, courseId, a.lessonId, a.qkey)));
      await db.prepare("UPDATE academy_discovery SET status = 'converted', course_id = ?, doc = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ?").bind(courseId, JSON.stringify(next), admin.email, now, id).run();
    } catch (e: any) {
      // undo, so a half-made course is not left behind and the discovery can be tried again
      try {
        const chunks: D1PreparedStatement[] = [
          ...lessonIds.flatMap(l => [db.prepare('DELETE FROM academy_lesson_sections WHERE lesson_id = ?').bind(l), db.prepare('DELETE FROM academy_lessons WHERE id = ?').bind(l)]),
          ...moduleIds.map(m => db.prepare('DELETE FROM academy_modules WHERE id = ?').bind(m)),
          db.prepare('DELETE FROM academy_course_briefs WHERE course_id = ?').bind(courseId), db.prepare('DELETE FROM academy_courses WHERE id = ?').bind(courseId),
          db.prepare("UPDATE academy_discovery SET status = 'draft' WHERE id = ?").bind(id),
        ];
        await batched(db, chunks);
      } catch { await db.prepare("UPDATE academy_discovery SET status = 'draft' WHERE id = ?").bind(id).run().catch(() => {}); }
      return errorResponse(`The course could not be created: ${String(e?.message || e).slice(0, 120)}. Nothing was kept; try again.`, 500);
    }
    await logAdminAction(db, admin.email, 'academy.discovery.create_course', 'discovery', id, { courseId, modules: moduleIds.length, lessons: lessonIds.length }, request);
    return corsResponse({ courseId, modules: moduleIds.length, lessons: lessonIds.length }, 201);
  }

  // keep the course and its plan in line. direction 'push' (default): the plan decides, 'pull': the course decides. dryRun shows what would change.
  if (body?.action === 'sync-course') {
    const id = idOf(body?.id);
    if (!id) return errorResponse('id is required', 400);
    const row = await db.prepare('SELECT id, doc, version, course_id FROM academy_discovery WHERE id = ?').bind(id).first() as any;
    if (!row) return errorResponse('Discovery not found', 404);
    if (!row.course_id) return errorResponse('No course has been created from this discovery yet.', 409);
    if (Number.isInteger(body?.version) && body.version !== row.version) return corsResponse({ error: 'This discovery changed since you opened it. Reload it first.', version: row.version }, 409);
    const facts = await collectPlanFacts(db, row.course_id);
    if (!facts) return errorResponse('The course no longer exists.', 404);
    const doc = parseDoc(row.doc), dryRun = body?.dryRun === true, courseId = row.course_id as string;

    if (body?.direction === 'pull') {
      const res = courseToPlan(doc, facts);
      if (dryRun) return corsResponse({ dryRun: true, direction: 'pull', added: res.added, updated: res.updated, notes: res.notes });
      // T8: the course never writes to the plan by itself. The difference waits for an admin's approval (Changes tab).
      const p = await propose(db, { discoveryId: id, source: 'sync-pull', after: res.doc, actor: admin.email, why: 'Bring the plan in line with the course builder' });
      if ('error' in p) return errorResponse(p.error, p.status);
      if ('nothing' in p) return corsResponse({ direction: 'pull', proposed: null, notes: res.notes, version: row.version });
      await logAdminAction(db, admin.email, 'academy.discovery.sync_pull', 'discovery', id, { proposal: p.id, summary: p.summary }, request);
      return corsResponse({ direction: 'pull', proposed: p.id, summary: p.summary, affects: p.affects.totals, notes: res.notes, version: row.version });
    }

    const res = planToCourse(doc, facts);
    if (dryRun) return corsResponse({ dryRun: true, direction: 'push', created: res.created, updated: res.updated, notes: res.notes });
    const inserted: SyncOp[] = res.ops.filter(o => o.t === 'module.insert' || o.t === 'lesson.insert');
    const stmts: D1PreparedStatement[] = res.ops.map(o => {
      switch (o.t) {
        case 'module.insert': return db.prepare('INSERT INTO academy_modules (id, course_id, title, description, sort_order, is_published) VALUES (?, ?, ?, ?, ?, 1)').bind(o.id, courseId, o.title, o.description, o.sort);
        case 'module.update': return db.prepare('UPDATE academy_modules SET title = ?, description = ?, sort_order = ? WHERE id = ? AND course_id = ?').bind(o.title, o.description, o.sort, o.id, courseId);
        case 'lesson.insert': return db.prepare("INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_published) VALUES (?, ?, ?, 'blocks', ?, 1)").bind(o.id, o.moduleId, o.title, o.sort);
        case 'lesson.update': return db.prepare('UPDATE academy_lessons SET title = ?, sort_order = ?, module_id = ? WHERE id = ?').bind(o.title, o.sort, o.moduleId, o.id);
      }
    });
    for (const o of res.ops) if (o.t === 'lesson.insert') stmts.push(db.prepare(`INSERT INTO academy_lesson_sections (id, lesson_id, section_type, sort_order, content, is_mandatory, created_at) VALUES (?, ?, 'markdown', 1, ?, 1, ?)`).bind(crypto.randomUUID(), o.id, o.body, now));
    try {
      await batched(db, stmts);
      const newLessons = inserted.filter(o => o.t === 'lesson.insert').map(o => o.id);
      if (newLessons.length) {
        await seed(db, courseId, newLessons);
        const map: Record<string, string> = {};
        for (const m of res.doc.modules) for (const l of m.lessons) if (l.lessonId && newLessons.includes(l.lessonId)) map[l.id] = l.lessonId;
        const answers = briefAnswersFrom(res.doc, map);
        await batched(db, answers.map(a => db.prepare('UPDATE academy_course_briefs SET answer = ?, skipped = 0, updated_by = ?, updated_at = ? WHERE course_id = ? AND lesson_id = ? AND qkey = ?').bind(a.answer.slice(0, 20_000), `discovery:${admin.email}`, now, courseId, a.lessonId, a.qkey)));
      }
      const done = await db.prepare('UPDATE academy_discovery SET doc = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ? AND version = ?')
        .bind(JSON.stringify(res.doc), admin.email, now, id, row.version).run();
      if (!done.meta?.changes) throw new Error('Someone saved a newer version while the course was being updated.');
    } catch (e: any) {
      // take back only what this call created; the updates are repeatable
      try {
        const undo = [
          ...inserted.filter(o => o.t === 'lesson.insert').flatMap(o => [db.prepare('DELETE FROM academy_lesson_sections WHERE lesson_id = ?').bind(o.id), db.prepare('DELETE FROM academy_course_briefs WHERE lesson_id = ?').bind(o.id), db.prepare('DELETE FROM academy_lessons WHERE id = ?').bind(o.id)]),
          ...inserted.filter(o => o.t === 'module.insert').map(o => db.prepare('DELETE FROM academy_modules WHERE id = ?').bind(o.id)),
        ];
        await batched(db, undo);
      } catch { /* nothing more can be done */ }
      return errorResponse(`The course could not be updated: ${String(e?.message || e).slice(0, 120)}. Nothing new was kept; try again.`, 500);
    }
    await logAdminAction(db, admin.email, 'academy.discovery.sync_push', 'discovery', id, { created: res.created, updated: res.updated }, request);
    return corsResponse({ direction: 'push', created: res.created, updated: res.updated, notes: res.notes, version: row.version + 1 });
  }

  // give a course that was made without a discovery its plan (modules and lessons become the outline)
  if (body?.action === 'adopt-course') {
    const courseId = idOf(body?.courseId);
    if (!courseId) return errorResponse('courseId is required', 400);
    const have = await db.prepare('SELECT id FROM academy_discovery WHERE course_id = ?').bind(courseId).first() as any;
    if (have) return corsResponse({ error: 'This course already has a plan.', id: have.id }, 409);
    const facts = await collectPlanFacts(db, courseId);
    if (!facts) return errorResponse('Course not found', 404);
    const res = courseToPlan(emptyDoc(), facts);
    const id = crypto.randomUUID();
    const title = (facts.course.title || 'Course plan').slice(0, 200);
    await db.prepare("INSERT INTO academy_discovery (id, title, status, doc, version, course_id, created_by, created_at, updated_by, updated_at) VALUES (?, ?, 'converted', ?, 1, ?, ?, ?, ?, ?)")
      .bind(id, title, JSON.stringify(res.doc), courseId, admin.email, now, admin.email, now).run();
    await logAdminAction(db, admin.email, 'academy.discovery.adopt_course', 'discovery', id, { courseId, modules: res.added.modules, lessons: res.added.lessons }, request);
    return corsResponse({ id, version: 1, added: res.added }, 201);
  }

  // start a session
  const clean = cleanDoc(body?.doc);
  const title = typeof body?.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 200) : (clean.doc.brief.topic || 'Untitled discovery');
  const id = crypto.randomUUID();
  await db.prepare('INSERT INTO academy_discovery (id, title, status, doc, version, created_by, created_at, updated_by, updated_at) VALUES (?, ?, \'draft\', ?, 1, ?, ?, ?, ?)')
    .bind(id, title, JSON.stringify(clean.doc), admin.email, now, admin.email, now).run();
  await logAdminAction(db, admin.email, 'academy.discovery.create', 'discovery', id, { title }, request);
  return corsResponse({ id, version: 1, problems: clean.problems }, 201);
};

export const onRequestPut: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const id = idOf(body?.id);
  if (!id || !Number.isInteger(body?.version)) return errorResponse('id and version are required', 400);
  const row = await db.prepare('SELECT doc, title, version FROM academy_discovery WHERE id = ?').bind(id).first() as any;
  if (!row) return errorResponse('Discovery not found', 404);
  if (row.version !== body.version) return corsResponse({ error: 'Someone saved a newer version. Reload to see it.', version: row.version }, 409);

  const resIds = ((await db.prepare('SELECT id FROM academy_discovery_resources WHERE discovery_id = ?').bind(id).all()).results || []).map((r: any) => r.id as string);
  const clean = cleanDoc(body?.doc);
  const old = parseDoc(row.doc);
  // Q11: a new or changed longer-lesson mark is approved by the admin who saves it; a connector's edit only asks for it (propose strips the approval)
  const doc = stampLonger(old, linkResources(keepLinks(old, clean.doc), resIds), isConnector(request, admin) ? null : admin.email, new Date().toISOString());
  const title = typeof body?.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 200) : row.title;
  // T8: an outside AI never changes the plan by itself. Its edit is checked and cleaned the same way, then kept as a proposal for a person to approve; the plan, its version and
  // its title stay as they are until then (the title is part of the plan, so a new title is not applied here either).
  if (isConnector(request, admin)) {
    const why = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 600) : '';
    const p = await propose(db, { discoveryId: id, source: 'mcp', after: doc, actor: admin.email, why });
    if ('error' in p) return errorResponse(p.error, p.status);
    const retitled = title !== row.title;
    const none = 'nothing' in p;
    const note = none ? 'This changes nothing in the plan.' : p.existing ? 'The same change was already waiting for approval.' : 'The change is waiting for a person to approve it in the plan\'s Changes tab. The plan itself has not changed.';
    const cur = parseDoc(row.doc);
    return corsResponse({ proposed: none ? null : p.id, nothing: none, summary: none ? '' : p.summary, affects: none ? null : p.affects.totals, rejectedBefore: none ? null : p.rejectedBefore, titleNotApplied: retitled, note: retitled ? `${note} A new title is not applied through the connector; change the title in the app.` : note, version: row.version, doc: cur, readiness: readiness(cur), problems: clean.problems }, 202);
  }
  const now = new Date().toISOString();
  const done = await db.prepare('UPDATE academy_discovery SET doc = ?, title = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ? AND version = ?')
    .bind(JSON.stringify(doc), title, admin.email, now, id, body.version).run();
  if (!done.meta?.changes) return corsResponse({ error: 'Someone saved a newer version. Reload to see it.' }, 409);
  await logEdit(db, id, admin.email, parseDoc(row.doc), doc, body.version + 1);
  return corsResponse({ version: body.version + 1, doc, readiness: readiness(doc), problems: clean.problems, updated_at: now });
};

export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!ID.test(id)) return errorResponse('id is required', 400);
  const row = await db.prepare('SELECT id, title FROM academy_discovery WHERE id = ?').bind(id).first() as any;
  if (!row) return errorResponse('Discovery not found', 404);
  const files = ((await db.prepare("SELECT r2_key FROM academy_discovery_resources WHERE discovery_id = ? AND r2_key IS NOT NULL").bind(id).all()).results || []) as any[];
  for (const f of files) await env.ASSETS_BUCKET?.delete(f.r2_key).catch(() => {});
  await db.batch([db.prepare('DELETE FROM academy_discovery_resources WHERE discovery_id = ?').bind(id), db.prepare('DELETE FROM academy_discovery WHERE id = ?').bind(id)]);
  await logAdminAction(db, admin.email, 'academy.discovery.delete', 'discovery', id, { title: row.title }, request);
  return corsResponse({ ok: true });
};

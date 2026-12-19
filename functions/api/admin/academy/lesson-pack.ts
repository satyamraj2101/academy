import JSZip from 'jszip';
import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { replaceSections } from './_lessonVersions';
import { courseRulesText } from './script-pack';
import {
  LESSON_PACK_INSTRUCTIONS, LESSON_PACK_README, LESSON_PACK_ROOT, LESSON_PACK_SCHEMA, MAX_TITLE,
  buildLessonPackFile, planLessonImport, type LessonPlan, type PackLessonFile, type StoredSection,
} from './_lessonPack';

// Lesson packs: export the lessons of one module or a whole course (title and content blocks) as JSON files, and read them back after a person or
// another AI edited them. An import first shows every change and saves nothing; applying saves the lessons the person picked. Every lesson it
// changes keeps its old blocks in the lesson's history, and the apply answer carries what is needed to undo the whole import.
// Nothing here deletes a lesson, publishes anything or changes a lesson video.
interface Env { DB?: D1Database }
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;
const MAX_UPLOAD = 25 * 1024 * 1024, MAX_ENTRIES = 600, MAX_FILE_TEXT = 4_000_000, MAX_APPLY = 30;
const slug = (s: string) => (s || 'course').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'course';
const pad = (n: number) => String(n).padStart(2, '0');

interface LessonRow { id: string; title: string; module: string; moduleId: string; number: string; published: boolean; sections: StoredSection[] }
interface ModuleRow { id: string; title: string; index: number }

async function courseLessons(db: D1Database, courseId: string): Promise<{ modules: ModuleRow[]; lessons: LessonRow[] }> {
  const [mods, ls, secs] = await db.batch([
    db.prepare('SELECT id, title FROM academy_modules WHERE course_id = ? ORDER BY sort_order, rowid').bind(courseId),
    db.prepare('SELECT l.id, l.title, l.module_id, l.is_published FROM academy_lessons l JOIN academy_modules m ON m.id = l.module_id WHERE m.course_id = ? ORDER BY m.sort_order, l.sort_order, l.rowid').bind(courseId),
    db.prepare('SELECT s.lesson_id, s.section_type, s.content, s.is_mandatory FROM academy_lesson_sections s JOIN academy_lessons l ON l.id = s.lesson_id JOIN academy_modules m ON m.id = l.module_id WHERE m.course_id = ? ORDER BY s.lesson_id, s.sort_order').bind(courseId),
  ]);
  const modules: ModuleRow[] = ((mods.results || []) as any[]).map((m, i) => ({ id: m.id, title: m.title, index: i + 1 }));
  const byMod = new Map(modules.map(m => [m.id, m]));
  const sections = new Map<string, StoredSection[]>();
  for (const s of (secs.results || []) as any[]) { const a = sections.get(s.lesson_id) || []; a.push({ section_type: s.section_type, content: s.content ?? '', is_mandatory: s.is_mandatory }); sections.set(s.lesson_id, a); }
  const perModule = new Map<string, number>();
  const lessons = ((ls.results || []) as any[]).map(r => {
    const n = (perModule.get(r.module_id) || 0) + 1; perModule.set(r.module_id, n);
    const m = byMod.get(r.module_id);
    return { id: r.id, title: r.title, module: m?.title || '', moduleId: r.module_id, number: `${m?.index ?? 0}.${n}`, published: r.is_published !== 0, sections: sections.get(r.id) || [] };
  });
  return { modules, lessons };
}

const fileName = (l: { number: string; title: string }) => `lessons/${l.number.split('.').map(x => pad(+x)).join('-')}-${slug(l.title)}.json`;

// GET /lesson-pack?courseId=&moduleId=|lessonId=   a zip of the lessons (one lesson, one module or the whole course)
//     &format=json (with lessonId)                 the one lesson's file, as plain JSON
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  const p = new URL(request.url).searchParams;
  const courseId = p.get('courseId') || '', lessonId = p.get('lessonId') || '', moduleId = p.get('moduleId') || '';
  if (!ID.test(courseId) || (lessonId && !ID.test(lessonId)) || (moduleId && !ID.test(moduleId))) return errorResponse('courseId is required', 400);
  const course = await db.prepare('SELECT id, title FROM academy_courses WHERE id = ?').bind(courseId).first() as any;
  if (!course) return errorResponse('Course not found', 404);

  const { modules, lessons: all } = await courseLessons(db, courseId);
  const lessons = all.filter(l => (!lessonId || l.id === lessonId) && (!moduleId || l.moduleId === moduleId));
  if (!lessons.length) return errorResponse('No lessons match.', 404);
  const files = lessons.map(l => ({ path: fileName(l), lesson: buildLessonPackFile({ courseId, lessonId: l.id, number: l.number, moduleId: l.moduleId, module: l.module, title: l.title, published: l.published, sections: l.sections }) }));

  if (p.get('format') === 'json' && lessonId) {
    return new Response(JSON.stringify(files[0].lesson, null, 2), { headers: { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="${files[0].path.split('/').pop()}"`, 'Cache-Control': 'private, no-store' } });
  }

  const zip = new JSZip();
  const plan = await db.prepare('SELECT doc FROM academy_discovery WHERE course_id = ? ORDER BY updated_at DESC LIMIT 1').bind(courseId).first().catch(() => null) as any;
  zip.file(`${LESSON_PACK_ROOT}/README.md`, LESSON_PACK_README);
  zip.file(`${LESSON_PACK_ROOT}/AI-INSTRUCTIONS.md`, LESSON_PACK_INSTRUCTIONS);
  if (plan?.doc) zip.file(`${LESSON_PACK_ROOT}/course-rules.md`, courseRulesText(course.title, plan.doc));
  zip.file(`${LESSON_PACK_ROOT}/manifest.json`, JSON.stringify({
    schema: LESSON_PACK_SCHEMA, courseId, title: course.title, exportedAt: new Date().toISOString(), exportedBy: admin.email,
    scope: lessonId ? 'lesson' : moduleId ? 'module' : 'course',
    modules: modules.filter(m => !moduleId || m.id === moduleId).map(m => ({ moduleId: m.id, number: m.index, title: m.title })),
    lessons: files.map(f => ({ number: f.lesson.number, lessonId: f.lesson.lessonId, title: f.lesson.title, file: f.path, blocks: f.lesson.blocks.length })),
  }, null, 2));
  for (const f of files) zip.file(`${LESSON_PACK_ROOT}/${f.path}`, JSON.stringify(f.lesson, null, 2));
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  await logAdminAction(db, admin.email, 'academy.lesson_pack.export', 'course', courseId, { lessons: files.length, scope: lessonId ? 'lesson' : moduleId ? 'module' : 'course' }, request);
  return new Response(bytes, { headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${slug(course.title)}-lesson-pack.zip"`, 'Cache-Control': 'private, no-store', 'X-Pack-Lessons': String(files.length) } });
};

async function readUpload(file: File): Promise<{ files: any[]; issues: string[] } | { error: string; status: number }> {
  if (file.size > MAX_UPLOAD) return { error: `The upload can be at most ${MAX_UPLOAD / 1024 / 1024} MB.`, status: 413 };
  const buf = await file.arrayBuffer(); const files: any[] = []; const issues: string[] = [];
  const first = new Uint8Array(buf.slice(0, 2));
  if (first[0] === 0x50 && first[1] === 0x4b) {                     // "PK": a zip
    let zip: JSZip; try { zip = await JSZip.loadAsync(buf); } catch { return { error: 'This is not a readable zip file.', status: 400 }; }
    const entries = Object.values(zip.files).filter(f => !f.dir && /(^|\/)lessons\/[^/]+\.json$/i.test(f.name) && !/(^|\/)(__MACOSX|\.DS_Store)/.test(f.name) && !/(^|\/)_[^/]*$/.test(f.name));
    if (entries.length > MAX_ENTRIES) return { error: `The zip has more than ${MAX_ENTRIES} lesson files.`, status: 413 };
    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const e of entries) {
      const t = await e.async('string');
      if (t.length > MAX_FILE_TEXT) { issues.push(`${e.name}: is too large to read, so it was skipped`); continue; }
      try { files.push({ ...JSON.parse(t), _name: e.name }); } catch { issues.push(`${e.name}: is not valid JSON, so it was skipped`); }
    }
  } else {
    const t = new TextDecoder().decode(buf);
    if (t.length > MAX_FILE_TEXT) return { error: 'That file is too large to read.', status: 413 };
    try { files.push({ ...JSON.parse(t), _name: file.name }); } catch { return { error: 'This is not valid JSON.', status: 400 }; }
  }
  if (!files.length) return { error: 'No lesson files were found. A pack has them under lessons/.', status: 422 };
  return { files, issues };
}

/** The key of a row in the preview and in lessonIds: the lesson's id, or "new:<file name>" for a lesson the file adds. */
const rowKey = (f: any) => (f.lessonId ? String(f.lessonId) : `new:${String(f._name || '')}`);

interface UndoItem { lessonId: string; created: boolean; before?: { title: string; sections: StoredSection[] } | null; afterTitle: string; afterAt: string | null }

const sectionsAt = async (db: D1Database, lessonId: string) => ((await db.prepare('SELECT MAX(created_at) AS at FROM academy_lesson_sections WHERE lesson_id = ?').bind(lessonId).first()) as any)?.at ?? null;

// POST /lesson-pack  multipart { courseId, file, mode: 'preview' | 'apply', lessonIds?: JSON array }   the upload is read; apply saves the lessons asked for
// POST /lesson-pack  JSON { mode: 'undo', courseId, items, createdModules }                             puts back what an apply changed
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  const type = request.headers.get('content-type') || '';

  if (type.includes('application/json')) {
    let b: any; try { b = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
    if (b?.mode !== 'undo' || !ID.test(String(b.courseId || '')) || !Array.isArray(b.items)) return errorResponse('mode, courseId and items are required', 400);
    const courseId = String(b.courseId);
    const undone: string[] = [], refused: { lessonId: string; why: string }[] = [];
    for (const it of b.items as UndoItem[]) {
      const lessonId = String(it?.lessonId || '');
      if (!ID.test(lessonId)) continue;
      const l = await db.prepare('SELECT l.id, l.title FROM academy_lessons l JOIN academy_modules m ON m.id = l.module_id WHERE l.id = ? AND m.course_id = ?').bind(lessonId, courseId).first() as any;
      if (!l) { refused.push({ lessonId, why: 'the lesson is no longer in this course' }); continue; }
      const at = await sectionsAt(db, lessonId);
      if (at !== (it.afterAt ?? null) || l.title !== it.afterTitle) { refused.push({ lessonId, why: 'the lesson was edited again after the import, so it was left as it is' }); continue; }
      if (it.created) {
        await db.prepare('DELETE FROM academy_lessons WHERE id = ?').bind(lessonId).run();
        undone.push(lessonId); continue;
      }
      const before = it.before;
      if (!before || typeof before.title !== 'string' || !Array.isArray(before.sections)) { refused.push({ lessonId, why: 'nothing to put back' }); continue; }
      if (before.title !== l.title) await db.prepare('UPDATE academy_lessons SET title = ? WHERE id = ?').bind(before.title.slice(0, MAX_TITLE), lessonId).run();
      await replaceSections(db, lessonId, before.sections.map(s => ({ section_type: String(s.section_type), content: String(s.content ?? ''), is_mandatory: s.is_mandatory ? 1 : 0 })), admin.email, 'restore');
      undone.push(lessonId);
    }
    // modules the import created go too, but only when they are empty now
    let modulesRemoved = 0;
    for (const mid of (Array.isArray(b.createdModules) ? b.createdModules : []).map(String).filter((x: string) => ID.test(x))) {
      const r = await db.prepare('DELETE FROM academy_modules WHERE id = ? AND course_id = ? AND NOT EXISTS (SELECT 1 FROM academy_lessons WHERE module_id = ?)').bind(mid, courseId, mid).run();
      modulesRemoved += r.meta?.changes || 0;
    }
    if (undone.length || modulesRemoved) await logAdminAction(db, admin.email, 'academy.lesson_pack.undo', 'course', courseId, { lessons: undone.length, modules: modulesRemoved }, request);
    return corsResponse({ undone: undone.length, modulesRemoved, refused });
  }

  let form: FormData; try { form = await request.formData(); } catch { return errorResponse('Send the file as a form upload.', 400); }
  const courseId = String(form.get('courseId') || ''), file = form.get('file') as File | null, mode = String(form.get('mode') || 'preview');
  if (!ID.test(courseId) || !file || typeof file === 'string') return errorResponse('courseId and file are required', 400);
  if (mode !== 'preview' && mode !== 'apply') return errorResponse('mode must be preview or apply', 400);
  const course = await db.prepare('SELECT id FROM academy_courses WHERE id = ?').bind(courseId).first();
  if (!course) return errorResponse('Course not found', 404);
  const up = await readUpload(file);
  if ('error' in up) return errorResponse(up.error, up.status);

  const { modules, lessons } = await courseLessons(db, courseId);
  const byLesson = new Map(lessons.map(l => [l.id, l]));
  const modById = new Map(modules.map(m => [m.id, m]));
  const modByTitle = new Map(modules.map(m => [m.title.trim().toLowerCase(), m]));
  const { results: quizRows } = await db.prepare('SELECT id FROM academy_quizzes WHERE course_id = ?').bind(courseId).all();
  const quizIds = new Set(((quizRows || []) as any[]).map(q => String(q.id)));
  const asked = mode === 'apply' ? (() => { try { const a = JSON.parse(String(form.get('lessonIds') || 'null')); return Array.isArray(a) ? new Set<string>(a.map(String)) : null; } catch { return null; } })() : null;
  if (mode === 'apply' && (!asked || !asked.size)) return errorResponse('lessonIds is required to apply', 400);
  if (mode === 'apply' && asked!.size > MAX_APPLY) return errorResponse(`Apply at most ${MAX_APPLY} lessons at a time.`, 400);

  const rows: any[] = []; const seen = new Set<string>();
  const plans = new Map<string, { plan: LessonPlan; target: { moduleId?: string; newModule?: string } }>();
  for (const f of up.files) {
    const key = rowKey(f);
    const lessonId = f.lessonId ? String(f.lessonId) : '';
    const base = { key, name: f._name, lessonId, number: '', title: typeof f.title === 'string' ? f.title : '', module: '' };
    if (f.courseId && f.courseId !== courseId) { rows.push({ ...base, state: 'invalid', reason: 'This file was exported from another course.', problems: [], changes: [] }); continue; }
    if (seen.has(key)) { rows.push({ ...base, state: 'invalid', reason: 'Two files in the upload are for this lesson. Remove one.', problems: [], changes: [] }); continue; }
    seen.add(key);
    let plan: LessonPlan; let target: { moduleId?: string; newModule?: string } = {};
    if (lessonId) {
      const l = byLesson.get(lessonId);
      if (!l) { rows.push({ ...base, state: 'invalid', reason: 'This lesson is not in this course (it may have been deleted). To add it as a new lesson, empty its "lessonId" and "baselineHash".', problems: [], changes: [] }); continue; }
      base.number = l.number; base.module = l.module; if (!base.title) base.title = l.title;
      plan = planLessonImport(f, { lessonId, title: l.title, sections: l.sections }, { quizIds });
    } else {
      const mid = String(f.moduleId || ''), mtitle = String(f.module || '').trim();
      const m = (mid && modById.get(mid)) || (mtitle ? modByTitle.get(mtitle.toLowerCase()) : undefined);
      if (mid && !modById.get(mid) && !mtitle) { rows.push({ ...base, state: 'invalid', reason: 'The module of this new lesson is not in this course.', problems: [], changes: [] }); continue; }
      if (!m && !mtitle) { rows.push({ ...base, state: 'invalid', reason: 'A new lesson needs a "moduleId" or a "module" title.', problems: [], changes: [] }); continue; }
      if (mtitle.length > MAX_TITLE) { rows.push({ ...base, state: 'invalid', reason: 'The module title is too long.', problems: [], changes: [] }); continue; }
      target = m ? { moduleId: m.id } : { newModule: mtitle };
      base.number = 'new'; base.module = m ? m.title : `${mtitle} (new module)`;
      plan = planLessonImport(f, null, { quizIds });
    }
    plans.set(key, { plan, target });
    rows.push({ ...base, state: plan.state, create: !!plan.create, reason: plan.reason, problems: plan.problems, changes: plan.changes, changeRequests: plan.changeRequests });
  }
  rows.sort((a, b) => (a.number === 'new' ? 1 : 0) - (b.number === 'new' ? 1 : 0) || a.number.localeCompare(b.number, undefined, { numeric: true }) || String(a.name).localeCompare(String(b.name)));
  const counts = { ok: rows.filter(r => r.state === 'ok').length, none: rows.filter(r => r.state === 'none').length, held: rows.filter(r => r.state === 'held').length, invalid: rows.filter(r => r.state === 'invalid').length };
  if (mode === 'preview') return corsResponse({ issues: up.issues, lessons: rows, counts });

  // apply: only the lessons asked for, only those that are "ok" against the lessons as they are now
  const results: { key: string; number: string; title: string; state: 'applied' | 'skipped' | 'failed'; why?: string; created?: boolean }[] = [];
  const undo: UndoItem[] = []; const createdModules: string[] = [];
  for (const key of asked!) {
    const row = rows.find(r => r.key === key); const pl = plans.get(key);
    if (!row || !pl) { results.push({ key, number: row?.number || '', title: row?.title || '', state: 'skipped', why: row?.reason || 'not in the upload' }); continue; }
    const { plan, target } = pl;
    if (plan.state !== 'ok') { results.push({ key, number: row.number, title: row.title, state: 'skipped', why: plan.reason || (plan.state === 'none' ? 'nothing changed' : plan.problems[0] || plan.state) }); continue; }
    try {
      if (plan.create) {
        let moduleId = target.moduleId;
        if (!moduleId && target.newModule) {
          // the same new module title in several files (or in a later chunk of the same import) makes one module
          const again = await db.prepare('SELECT id FROM academy_modules WHERE course_id = ? AND lower(trim(title)) = ?').bind(courseId, target.newModule.toLowerCase()).first() as any;
          if (again) moduleId = again.id;
          else {
            moduleId = crypto.randomUUID();
            const max = await db.prepare('SELECT MAX(sort_order) AS m FROM academy_modules WHERE course_id = ?').bind(courseId).first() as any;
            await db.prepare('INSERT INTO academy_modules (id, course_id, title, description, sort_order, is_published) VALUES (?, ?, ?, ?, ?, 0)').bind(moduleId, courseId, target.newModule, '', ((max?.m as number) ?? 0) + 1).run();
            createdModules.push(moduleId);
          }
        }
        const id = crypto.randomUUID();
        const max = await db.prepare('SELECT MAX(sort_order) AS m FROM academy_lessons WHERE module_id = ?').bind(moduleId).first() as any;
        await db.prepare("INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order, is_preview, is_published) VALUES (?, ?, ?, 'blocks', ?, 0, 0)").bind(id, moduleId, plan.title, ((max?.m as number) ?? 0) + 1).run();
        await replaceSections(db, id, plan.sections!, admin.email, 'save');
        undo.push({ lessonId: id, created: true, afterTitle: plan.title!, afterAt: await sectionsAt(db, id) });
        results.push({ key, number: 'new', title: plan.title!, state: 'applied', created: true });
        continue;
      }
      const l = byLesson.get(key)!;
      const before = { title: l.title, sections: l.sections.map(s => ({ section_type: s.section_type, content: s.content, is_mandatory: s.is_mandatory ? 1 : 0 })) };
      if (plan.titleChanged) await db.prepare('UPDATE academy_lessons SET title = ? WHERE id = ? AND title = ?').bind(plan.title, l.id, l.title).run();
      if (plan.sections) await replaceSections(db, l.id, plan.sections, admin.email, 'save');
      undo.push({ lessonId: l.id, created: false, before, afterTitle: plan.title!, afterAt: await sectionsAt(db, l.id) });
      results.push({ key, number: row.number, title: plan.title!, state: 'applied' });
    } catch (e) { results.push({ key, number: row.number, title: row.title, state: 'failed', why: e instanceof Error ? e.message.slice(0, 200) : 'could not save' }); }
  }
  const applied = results.filter(r => r.state === 'applied').length;
  if (applied) await logAdminAction(db, admin.email, 'academy.lesson_pack.apply', 'course', courseId, { lessons: applied, created: results.filter(r => r.created).length, modulesCreated: createdModules.length, source: String(file.name || '').slice(0, 200) }, request);
  return corsResponse({ applied, results, undo, createdModules });
};

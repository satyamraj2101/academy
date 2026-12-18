import JSZip from 'jszip';
import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { parseDoc } from './_planChangeDb';
import { legalFlags, scriptParts, withLegalFlags } from './_legalSafety';
import { isStageScript } from './_scriptEdit';
import { AI_INSTRUCTIONS, PACK_README, PACK_ROOT, buildLessonFile, planImport, type ImportPlan, type PackLesson } from './_scriptPack';
import { groundText } from './video-drafts';

// Script packs: export the scripts of one lesson, one module or a whole course as JSON files, and read them back after a person or another AI edited
// the words. An import first shows every change and saves nothing; applying saves the lessons the person picked, with the old script kept so the
// import can be undone. Nothing here approves a script, starts a job or starts a render.
interface Env { DB?: D1Database }
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;
const MAX_UPLOAD = 20 * 1024 * 1024, MAX_ENTRIES = 600, MAX_FILE_TEXT = 700_000, MAX_APPLY = 30, MAX_JSON = 450_000;
const J = (s: string | null | undefined) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const slug = (s: string) => (s || 'course').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'course';
const pad = (n: number) => String(n).padStart(2, '0');

interface LessonRow { id: string; title: string; module: string; moduleId: string; number: string }
async function lessonsOf(db: D1Database, courseId: string): Promise<LessonRow[]> {
  const { results } = await db.prepare('SELECT l.id, l.title, m.id AS mid, m.title AS mtitle FROM academy_lessons l JOIN academy_modules m ON m.id = l.module_id WHERE m.course_id = ? ORDER BY m.sort_order, l.sort_order').bind(courseId).all();
  const perModule = new Map<string, number>(); const modIndex = new Map<string, number>();
  return ((results || []) as any[]).map(r => {
    if (!modIndex.has(r.mid)) modIndex.set(r.mid, modIndex.size + 1);
    const n = (perModule.get(r.mid) || 0) + 1; perModule.set(r.mid, n);
    return { id: r.id, title: r.title, module: r.mtitle, moduleId: r.mid, number: `${modIndex.get(r.mid)}.${n}` };
  });
}

/** The newest script of each lesson that is not superseded. */
async function currentDrafts(db: D1Database, courseId: string, lessonId?: string) {
  const { results } = await db.prepare(`
    SELECT id, course_id, lesson_id, version, status, script, parts, plan, review, updated_at FROM academy_video_drafts d
    WHERE course_id = ? AND status != 'superseded' ${lessonId ? 'AND lesson_id = ?' : ''}
      AND version = (SELECT MAX(version) FROM academy_video_drafts x WHERE x.lesson_id = d.lesson_id AND x.status != 'superseded')
  `).bind(...(lessonId ? [courseId, lessonId] : [courseId])).all();
  return new Map(((results || []) as any[]).map(r => [r.lesson_id as string, r]));
}

export function courseRulesText(title: string, docJson: string | null): string {
  const out = [`# Rules of the course: ${title}`, '', 'Taken from the course plan. The video engine enforces them too; a lesson that breaks them is refused or flagged.', ''];
  if (docJson) {
    const doc = parseDoc(docJson);
    const b = doc.brief;
    out.push('## Brief', '', `- Audience: ${b.audience}`, `- Level: ${b.level}`, `- Tone: ${b.tone}`, `- Goal: ${b.goal}`, '');
    const sec = (h: string, xs: string[]) => { if (xs.length) out.push(`## ${h}`, '', ...xs.map(x => `- ${x}`), ''); };
    sec('Must cover', doc.requirements.must); sec('Must avoid', doc.requirements.avoid); sec('Real examples', doc.requirements.examples); sec('Facts to rely on', doc.requirements.facts);
    const w = doc.world;
    if (w) {
      sec('Made-up companies (use only these)', w.companies.map(c => `${c.name}: ${c.about}`));
      sec('Recurring people', w.people.map(p => `${p.name}, ${p.role}`));
      sec('Never use', w.blocklist);
    }
    if (doc.glossary.length) out.push('## Glossary', '', ...doc.glossary.slice(0, 600).map(g => `- ${g.term}: ${g.definition}`), '');
  } else out.push('This course has no plan, so there are no course rules beyond the limits in AI-INSTRUCTIONS.md.', '');
  return out.join('\n');
}

// GET /script-pack?courseId=&lessonId=|moduleId=   a zip of the scripts that are in review (one lesson, one module or the whole course)
//     &format=json (with lessonId)                  the one lesson's file, as plain JSON
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  const p = new URL(request.url).searchParams;
  const courseId = p.get('courseId') || '', lessonId = p.get('lessonId') || '', moduleId = p.get('moduleId') || '', onlyOpen = p.get('onlyOpen') === '1', withVideo = p.get('includeVideo') === '1';
  if (!ID.test(courseId) || (lessonId && !ID.test(lessonId)) || (moduleId && !ID.test(moduleId))) return errorResponse('courseId is required', 400);
  const course = await db.prepare('SELECT id, title FROM academy_courses WHERE id = ?').bind(courseId).first() as any;
  if (!course) return errorResponse('Course not found', 404);

  const lessons = (await lessonsOf(db, courseId)).filter(l => (!lessonId || l.id === lessonId) && (!moduleId || l.moduleId === moduleId));
  if (!lessons.length) return errorResponse('No lessons match.', 404);
  const drafts = await currentDrafts(db, courseId, lessonId || undefined);
  const files: { path: string; lesson: PackLesson }[] = []; const left: { number: string; title: string; why: string }[] = [];
  for (const l of lessons) {
    const d = drafts.get(l.id);
    const script = d ? J(d.script) : null;
    if (!d) { left.push({ number: l.number, title: l.title, why: 'no script yet' }); continue; }
    if (d.status !== 'review' && !(withVideo && d.status === 'published')) { left.push({ number: l.number, title: l.title, why: d.status === 'published' ? 'it has a video; tick "include lessons that already have a video" to export it' : `the script is "${d.status}"; only a script in review can be edited from a pack` }); continue; }
    if (!isStageScript(script)) { left.push({ number: l.number, title: l.title, why: 'written by the older video maker, so it cannot be edited here' }); continue; }
    const lesson = buildLessonFile({ lessonId: l.id, number: l.number, lessonTitle: l.title, module: l.module, draftId: d.id, version: d.version, status: d.status, script, review: J(d.review) });
    if (onlyOpen && !lesson.context.openFlags.length) { left.push({ number: l.number, title: l.title, why: 'no open review flags (only lessons with open flags were asked for)' }); continue; }
    files.push({ path: `lessons/${l.number.split('.').map((x, i) => (i === 0 ? pad(+x) : pad(+x))).join('-')}-${slug(l.title)}.json`, lesson });
  }
  if (p.get('format') === 'json' && lessonId) {
    if (!files.length) return errorResponse(left[0]?.why || 'Nothing to export', 409);
    return new Response(JSON.stringify(files[0].lesson, null, 2), { headers: { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="${files[0].path.split('/').pop()}"`, 'Cache-Control': 'private, no-store' } });
  }
  if (!files.length) return corsResponse({ error: 'None of these lessons has a script in review to export.', left }, 409);

  const zip = new JSZip();
  const plan = await db.prepare('SELECT doc FROM academy_discovery WHERE course_id = ? ORDER BY updated_at DESC LIMIT 1').bind(courseId).first() as any;
  zip.file(`${PACK_ROOT}/README.md`, PACK_README);
  zip.file(`${PACK_ROOT}/AI-INSTRUCTIONS.md`, AI_INSTRUCTIONS);
  zip.file(`${PACK_ROOT}/course-rules.md`, courseRulesText(course.title, plan?.doc || null));
  zip.file(`${PACK_ROOT}/manifest.json`, JSON.stringify({ schema: 1, courseId, title: course.title, exportedAt: new Date().toISOString(), exportedBy: admin.email, scope: lessonId ? 'lesson' : moduleId ? 'module' : 'course', lessons: files.map(f => ({ number: f.lesson.number, lessonId: f.lesson.lessonId, draftId: f.lesson.draftId, version: f.lesson.version, baselineHash: f.lesson.baselineHash })), left }, null, 2));
  for (const f of files) {
    zip.file(`${PACK_ROOT}/${f.path}`, JSON.stringify(f.lesson, null, 2));
    if (f.lesson.context.openFlags.length) zip.file(`${PACK_ROOT}/${f.path.replace(/\.json$/, '.notes.md')}`, `# ${f.lesson.number} ${f.lesson.lessonTitle}\n\nOpen review flags (for reading; not read back):\n\n${f.lesson.context.openFlags.map(x => `- ${x}`).join('\n')}\n`);
  }
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  await logAdminAction(db, admin.email, 'academy.script_pack.export', 'course', courseId, { lessons: files.length, left: left.length, scope: lessonId ? 'lesson' : moduleId ? 'module' : 'course' }, request);
  return new Response(bytes, { headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${slug(course.title)}-script-pack.zip"`, 'Cache-Control': 'private, no-store', 'X-Pack-Lessons': String(files.length), 'X-Pack-Left': String(left.length) } });
};

async function readUpload(file: File): Promise<{ files: any[]; issues: string[] } | { error: string; status: number }> {
  if (file.size > MAX_UPLOAD) return { error: `The upload can be at most ${MAX_UPLOAD / 1024 / 1024} MB.`, status: 413 };
  const buf = await file.arrayBuffer(); const files: any[] = []; const issues: string[] = [];
  const first = new Uint8Array(buf.slice(0, 2));
  if (first[0] === 0x50 && first[1] === 0x4b) {                     // "PK": a zip
    let zip: JSZip; try { zip = await JSZip.loadAsync(buf); } catch { return { error: 'This is not a readable zip file.', status: 400 }; }
    const entries = Object.values(zip.files).filter(f => !f.dir && /(^|\/)lessons\/[^/]+\.json$/i.test(f.name) && !/(^|\/)(__MACOSX|\.DS_Store)/.test(f.name));
    if (entries.length > MAX_ENTRIES) return { error: `The zip holds ${entries.length} lesson files; at most ${MAX_ENTRIES} are accepted.`, status: 413 };
    for (const e of entries) {
      const t = await e.async('string');
      if (t.length > MAX_FILE_TEXT) { issues.push(`${e.name}: too large to read`); continue; }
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

const brief = (v: unknown) => { const s = typeof v === 'string' ? v : JSON.stringify(v ?? null); return s.length > 700 ? `${s.slice(0, 700)}…` : s; };

// POST /script-pack  multipart { courseId, file, mode: 'preview' | 'apply', lessonIds?: JSON array, batchId? }   the upload is read; apply saves the lessons asked for
// POST /script-pack  JSON { mode: 'undo', courseId, batchId, lessonIds? }                                         puts back the scripts an apply replaced
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  const type = request.headers.get('content-type') || '';

  if (type.includes('application/json')) {
    let b: any; try { b = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
    if (b?.mode !== 'undo' || !ID.test(String(b.batchId || '')) || !ID.test(String(b.courseId || ''))) return errorResponse('mode, courseId and batchId are required', 400);
    const asked = Array.isArray(b.lessonIds) ? new Set(b.lessonIds.map(String)) : null;
    const { results } = await db.prepare("SELECT i.id, i.lesson_id, i.draft_id, i.before_script, i.before_parts, i.after_updated_at FROM academy_script_batch_items i JOIN academy_script_batches bt ON bt.id = i.batch_id WHERE i.batch_id = ? AND bt.course_id = ? AND i.status = 'applied'").bind(b.batchId, b.courseId).all();
    const undone: string[] = [], refused: { lessonId: string; why: string }[] = [];
    for (const it of ((results || []) as any[])) {
      if (asked && !asked.has(it.lesson_id)) continue;
      const sum = J((await db.prepare('SELECT summary FROM academy_script_batch_items WHERE id = ?').bind(it.id).first() as any)?.summary);
      if (sum?.newDraftId) {          // the lesson has a video: the import made a new version; undo drops it and brings the published one back
        const nd = await db.prepare('SELECT status, updated_at FROM academy_video_drafts WHERE id = ?').bind(sum.newDraftId).first() as any;
        if (!nd || nd.status !== 'review' || nd.updated_at !== it.after_updated_at) { refused.push({ lessonId: it.lesson_id, why: 'the new version was edited or approved after the import, so it was left as it is' }); continue; }
        const now = new Date().toISOString();
        await db.batch([
          db.prepare("UPDATE academy_video_drafts SET status = 'superseded', updated_at = ? WHERE id = ? AND status = 'review' AND updated_at = ?").bind(now, sum.newDraftId, it.after_updated_at),
          db.prepare("UPDATE academy_video_drafts SET status = 'published', updated_at = ? WHERE id = ? AND status = 'superseded'").bind(now, it.draft_id),
          db.prepare("UPDATE academy_script_batch_items SET status = 'undone' WHERE id = ?").bind(it.id),
        ]);
        undone.push(it.lesson_id); continue;
      }
      const d = await db.prepare('SELECT status, updated_at FROM academy_video_drafts WHERE id = ?').bind(it.draft_id).first() as any;
      if (!d || d.status !== 'review') { refused.push({ lessonId: it.lesson_id, why: `the script is now "${d?.status || 'missing'}"` }); continue; }
      if (d.updated_at !== it.after_updated_at) { refused.push({ lessonId: it.lesson_id, why: 'the script was edited again after the import, so putting the old one back would lose that work' }); continue; }
      const now = new Date().toISOString();
      const rv = await db.prepare('SELECT review, course_id, lesson_id FROM academy_video_drafts WHERE id = ?').bind(it.draft_id).first() as any;
      const rv2 = withLegalFlags(J(rv?.review), legalFlags(scriptParts(J(it.before_script)), await groundText(db, rv.course_id, rv.lesson_id)));
      await db.batch([
        db.prepare("UPDATE academy_video_drafts SET script = ?, parts = ?, review = ?, updated_at = ?, note = ? WHERE id = ? AND status = 'review' AND updated_at = ?").bind(it.before_script, it.before_parts, JSON.stringify(rv2), now, `Script pack import undone by ${admin.email}`, it.draft_id, it.after_updated_at),
        db.prepare("UPDATE academy_script_batch_items SET status = 'undone' WHERE id = ?").bind(it.id),
      ]);
      undone.push(it.lesson_id);
    }
    if (undone.length) await logAdminAction(db, admin.email, 'academy.script_pack.undo', 'course', b.courseId, { batchId: b.batchId, lessons: undone.length }, request);
    return corsResponse({ undone: undone.length, refused });
  }

  let form: FormData; try { form = await request.formData(); } catch { return errorResponse('Send the file as a form upload.', 400); }
  const courseId = String(form.get('courseId') || ''), file = form.get('file') as File | null, mode = String(form.get('mode') || 'preview');
  if (!ID.test(courseId) || !file || typeof file === 'string') return errorResponse('courseId and file are required', 400);
  if (mode !== 'preview' && mode !== 'apply') return errorResponse('mode must be preview or apply', 400);
  const up = await readUpload(file);
  if ('error' in up) return errorResponse(up.error, up.status);

  const lessons = await lessonsOf(db, courseId); const byLesson = new Map(lessons.map(l => [l.id, l]));
  const drafts = await currentDrafts(db, courseId);
  const asked = mode === 'apply' ? (() => { try { const a = JSON.parse(String(form.get('lessonIds') || 'null')); return Array.isArray(a) ? new Set<string>(a.map(String)) : null; } catch { return null; } })() : null;
  if (mode === 'apply' && (!asked || !asked.size)) return errorResponse('lessonIds is required to apply', 400);
  if (mode === 'apply' && asked!.size > MAX_APPLY) return errorResponse(`Apply at most ${MAX_APPLY} lessons at a time.`, 400);

  const rows: any[] = []; const seen = new Set<string>();
  const plans = new Map<string, { plan: ImportPlan; draft: any }>();
  for (const f of up.files) {
    const lessonId = String(f.lessonId || '');
    const l = byLesson.get(lessonId);
    const base = { name: f._name, lessonId, number: l?.number || f.number || '', title: l?.title || f.lessonTitle || '' };
    if (!l) { rows.push({ ...base, state: 'invalid', reason: 'This lesson is not in this course.', problems: [], repairs: [], changes: [] }); continue; }
    if (seen.has(lessonId)) { rows.push({ ...base, state: 'invalid', reason: 'Two files in the upload are for this lesson. Remove one.', problems: [], repairs: [], changes: [] }); continue; }
    seen.add(lessonId);
    const d = drafts.get(lessonId);
    if (!d) { rows.push({ ...base, state: 'held', reason: 'This lesson has no script in the studio.', problems: [], repairs: [], changes: [] }); continue; }
    const plan = planImport(f, { draftId: d.id, version: d.version, status: d.status, script: J(d.script), parts: J(d.parts) });
    plans.set(lessonId, { plan, draft: d });
    rows.push({ ...base, draftId: d.id, newVersion: !!plan.newVersion, state: plan.state, reason: plan.reason, problems: plan.problems, repairs: plan.repairs, changeRequests: plan.changeRequests, changes: plan.changes.map(c => ({ sceneId: c.id, fields: c.fields, before: Object.fromEntries(Object.entries(c.before).map(([k, v]) => [k, brief(v)])), after: Object.fromEntries(Object.entries(c.after).map(([k, v]) => [k, brief(v)])) })) });
  }
  rows.sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
  if (mode === 'preview') return corsResponse({ issues: up.issues, lessons: rows, counts: { ok: rows.filter(r => r.state === 'ok').length, none: rows.filter(r => r.state === 'none').length, held: rows.filter(r => r.state === 'held').length, invalid: rows.filter(r => r.state === 'invalid').length } });

  // apply: only the lessons asked for, only those that are still "ok" against the script as it is now
  const now = new Date().toISOString();
  let batchId = String(form.get('batchId') || '');
  if (batchId) { if (!ID.test(batchId) || !(await db.prepare('SELECT id FROM academy_script_batches WHERE id = ? AND course_id = ?').bind(batchId, courseId).first())) return errorResponse('That import was not found.', 404); }
  else { batchId = crypto.randomUUID(); await db.prepare('INSERT INTO academy_script_batches (id, course_id, source, created_by, created_at) VALUES (?, ?, ?, ?, ?)').bind(batchId, courseId, String(file.name || '').slice(0, 200), admin.email, now).run(); }
  const results: { lessonId: string; number: string; state: 'applied' | 'skipped' | 'failed'; why?: string; changed?: number; newVersion?: boolean }[] = [];
  for (const lessonId of asked!) {
    const row = rows.find(r => r.lessonId === lessonId); const pl = plans.get(lessonId);
    if (!row || !pl) { results.push({ lessonId, number: row?.number || '', state: 'skipped', why: 'not in the upload' }); continue; }
    if (pl.plan.state !== 'ok') { results.push({ lessonId, number: row.number, state: 'skipped', why: pl.plan.reason || (pl.plan.state === 'none' ? 'nothing changed' : pl.plan.problems[0] || pl.plan.state) }); continue; }
    const sj = JSON.stringify(pl.plan.script), pj = pl.plan.parts ? JSON.stringify(pl.plan.parts) : null;
    if (sj.length > MAX_JSON || (pj && pj.length > MAX_JSON)) { results.push({ lessonId, number: row.number, state: 'failed', why: 'The script would be too large to save.' }); continue; }
    try {
      if (pl.plan.newVersion) {
        const busy = await db.prepare("SELECT id FROM academy_ai_jobs WHERE status IN ('queued', 'running') AND type IN ('lesson_video_edit', 'lesson_script_write', 'lesson_video_render', 'lesson_script_translate', 'lesson_voice_render') AND json_extract(payload, '$.lessonId') = ?").bind(lessonId).first();
        if (busy) { results.push({ lessonId, number: row.number, state: 'skipped', why: 'a script or video for this lesson is being made; try again when it finishes' }); continue; }
        const last = await db.prepare('SELECT MAX(version) AS v FROM academy_video_drafts WHERE lesson_id = ?').bind(lessonId).first() as any;
        const nid = crypto.randomUUID();
        const ins = await db.batch([
          db.prepare("UPDATE academy_video_drafts SET status = 'superseded', updated_at = ? WHERE id = ? AND status = 'published' AND updated_at = ?").bind(now, pl.draft.id, pl.draft.updated_at),
          db.prepare("INSERT INTO academy_video_drafts (id, course_id, lesson_id, version, status, script, parts, plan, based_on, note, created_by, created_at, updated_at) SELECT ?, ?, ?, ?, 'review', ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM academy_video_drafts WHERE id = ? AND status = 'superseded' AND updated_at = ?)")
            .bind(nid, courseId, lessonId, ((last?.v as number) || 0) + 1, sj, pj, pl.draft.plan, pl.draft.id, `Edited by ${admin.email} from a script pack`, admin.email, now, now, pl.draft.id, now),
        ]);
        if (!ins[0].meta?.changes || !ins[1].meta?.changes) { results.push({ lessonId, number: row.number, state: 'skipped', why: 'the script changed while you were importing; preview again' }); continue; }
        await db.prepare('INSERT INTO academy_script_batch_items (id, batch_id, lesson_id, draft_id, status, changed, summary, before_script, before_parts, after_updated_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(crypto.randomUUID(), batchId, lessonId, pl.draft.id, 'applied', pl.plan.changed?.length || 0, JSON.stringify({ scenes: pl.plan.changed, repairs: pl.plan.repairs, newDraftId: nid }), null, null, now, now).run();
        results.push({ lessonId, number: row.number, state: 'applied', changed: pl.plan.changed?.length || 0, newVersion: true });
        continue;
      }
      const rv2 = withLegalFlags(J((await db.prepare('SELECT review FROM academy_video_drafts WHERE id = ?').bind(pl.draft.id).first() as any)?.review), legalFlags(scriptParts(pl.plan.script), await groundText(db, courseId, lessonId)));
      const upd = await db.prepare("UPDATE academy_video_drafts SET script = ?, parts = ?, review = ?, updated_at = ?, note = COALESCE(note, ?) WHERE id = ? AND status = 'review' AND updated_at = ?")
        .bind(sj, pj, JSON.stringify(rv2), now, `Edited by ${admin.email} from a script pack`, pl.draft.id, pl.draft.updated_at).run();
      if (!upd.meta?.changes) { results.push({ lessonId, number: row.number, state: 'skipped', why: 'the script changed while you were importing; preview again' }); continue; }
      await db.prepare('INSERT INTO academy_script_batch_items (id, batch_id, lesson_id, draft_id, status, changed, summary, before_script, before_parts, after_updated_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), batchId, lessonId, pl.draft.id, 'applied', pl.plan.changed?.length || 0, JSON.stringify({ scenes: pl.plan.changed, repairs: pl.plan.repairs }), pl.draft.script, pl.draft.parts, now, now).run();
      results.push({ lessonId, number: row.number, state: 'applied', changed: pl.plan.changed?.length || 0 });
    } catch (e) { results.push({ lessonId, number: row.number, state: 'failed', why: e instanceof Error ? e.message.slice(0, 200) : 'could not save' }); }
  }
  const applied = results.filter(r => r.state === 'applied').length;
  if (applied) await logAdminAction(db, admin.email, 'academy.script_pack.apply', 'course', courseId, { batchId, lessons: applied, scenes: results.reduce((n, r) => n + (r.changed || 0), 0) }, request);
  return corsResponse({ batchId, applied, results });
};

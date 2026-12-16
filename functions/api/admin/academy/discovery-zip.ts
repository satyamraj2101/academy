import JSZip from 'jszip';
import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { ROOT, LIMITS, cleanDoc, emptyDoc, exportFiles, mergeImport, newId, parseFiles, readiness, resourceFilePath, slug, type DResource } from './_discovery';
import { propose } from './_planChangeDb';
import { clipText } from './_extract';

interface Env { DB?: D1Database; ASSETS_BUCKET?: R2Bucket }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;
const MAX_ZIP = 30 * 1024 * 1024, MAX_ENTRIES = 600, MAX_TEXT_TOTAL = 8 * 1024 * 1024, MAX_PACK_FILES = 40 * 1024 * 1024;
const TEXT_FILE = /\.(md|markdown|txt|json)$/i;

async function load(db: D1Database, id: string) {
  const row = await db.prepare('SELECT id, title, doc, version FROM academy_discovery WHERE id = ?').bind(id).first() as any;
  if (!row) return null;
  const { results } = await db.prepare('SELECT id, kind, name, url, r2_key, mime, size, text, note, extracted FROM academy_discovery_resources WHERE discovery_id = ? ORDER BY created_at, id').bind(id).all();
  const raw = ((results || []) as any[]);
  const resources = raw.map(r => ({ id: r.id, kind: r.kind, name: r.name, url: r.url || '', mime: r.mime || '', size: r.size || 0, text: r.text || '', note: r.note || '', extracted: r.extracted || '' })) as DResource[];
  let doc; try { doc = cleanDoc(JSON.parse(row.doc)).doc; } catch { doc = emptyDoc(); }
  return { row, doc, resources, keys: new Map(raw.filter(r => r.r2_key).map(r => [r.id as string, r.r2_key as string])) };
}

// GET  /discovery-zip?id=        the whole discovery as a zip: readable files, the attached files and instructions for another AI
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!ID.test(id)) return errorResponse('id is required', 400);
  const d = await load(db, id);
  if (!d) return errorResponse('Discovery not found', 404);

  const zip = new JSZip();
  const files = exportFiles(d.doc, d.resources, { discoveryId: id, title: d.row.title, exportedAt: new Date().toISOString(), version: d.row.version });
  for (const [p, t] of Object.entries(files)) zip.file(`${ROOT}/${p}`, t);
  let packed = 0; const left: string[] = [];
  for (const r of d.resources) {
    const key = d.keys.get(r.id);
    if (!key || !env.ASSETS_BUCKET) continue;
    if (packed + r.size > MAX_PACK_FILES) { left.push(r.name); continue; }
    const obj = await env.ASSETS_BUCKET.get(key);
    if (!obj) { left.push(r.name); continue; }
    zip.file(`${ROOT}/${resourceFilePath(r)}`, await obj.arrayBuffer());
    packed += r.size;
  }
  if (left.length) zip.file(`${ROOT}/resources/NOT-INCLUDED.txt`, `These files were too large or missing, so they are not in this zip. Their text, if any, is next to index.md.\n\n${left.join('\n')}\n`);
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  await logAdminAction(db, admin.email, 'academy.discovery.export', 'discovery', id, { bytes: bytes.length, files: Object.keys(files).length }, request);
  const name = `${slug(d.row.title, 'course')}-discovery-v${d.row.version}.zip`;
  return new Response(bytes, { headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'private, no-store', 'Access-Control-Allow-Origin': '*', 'X-Discovery-Version': String(d.row.version) } });
};

// POST /discovery-zip  multipart { id, file, apply?: '1', version?, applyRemovals?: '1' }
//   without apply: reads the zip and answers with every change it would make, changing nothing
//   with apply:    saves it (refused with 409 if the discovery changed since `version`)
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let form: FormData; try { form = await request.formData(); } catch { return errorResponse('Send the zip as a form upload.', 400); }
  const id = String(form.get('id') || ''), file = form.get('file') as File | null;
  if (!ID.test(id) || !file || typeof file === 'string') return errorResponse('id and file are required', 400);
  if (file.size > MAX_ZIP) return errorResponse(`The zip can be at most ${MAX_ZIP / 1024 / 1024} MB.`, 413);
  const d = await load(db, id);
  if (!d) return errorResponse('Discovery not found', 404);

  let zip: JSZip;
  try { zip = await JSZip.loadAsync(await file.arrayBuffer()); } catch { return errorResponse('This is not a readable zip file.', 400); }
  const entries = Object.values(zip.files).filter(f => !f.dir && !/(^|\/)(__MACOSX|\.DS_Store)/.test(f.name));
  if (entries.length > MAX_ENTRIES) return errorResponse(`The zip holds ${entries.length} files; at most ${MAX_ENTRIES} are accepted.`, 413);
  const texts: Record<string, string> = {};
  let total = 0;
  for (const e of entries) {
    if (!TEXT_FILE.test(e.name)) continue;
    const t = await e.async('string');
    total += t.length;
    if (total > MAX_TEXT_TOTAL) return errorResponse('The text in the zip is larger than the limit. Remove very large files first.', 413);
    texts[e.name] = t;
  }

  const parsed = parseFiles(texts);
  if (parsed.manifest?.discoveryId && parsed.manifest.discoveryId !== id) parsed.issues.push('This zip was exported from a different discovery. Its content is read as changes to this one.');
  if (!parsed.brief && !parsed.modules.length && !parsed.lessons.length) return corsResponse({ error: parsed.issues[0] || 'Nothing in this zip could be read.', issues: parsed.issues }, 422);

  const removals = form.get('applyRemovals') === '1';
  const merged = mergeImport(d.doc, parsed, { applyRemovals: removals, resourceIds: d.resources.map(r => r.id) }, d.resources);
  const rd = readiness(merged.doc);
  const base = { changes: merged.changes, issues: [...parsed.issues, ...merged.problems], readiness: { score: rd.score, ready: rd.ready }, baseVersion: d.row.version, fromVersion: parsed.manifest?.version ?? null, newResources: merged.newResources.length };
  if (form.get('apply') !== '1') return corsResponse({ ...base, applied: false });

  const version = Number(form.get('version'));
  if (!Number.isInteger(version) || version !== d.row.version) return corsResponse({ error: 'The discovery changed since you previewed this zip. Preview it again.', version: d.row.version }, 409);
  if (!merged.changes.length) return corsResponse({ ...base, applied: false, nothing: true });

  const now = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  const room = LIMITS.resources - d.resources.length;
  let chars = d.resources.reduce((n, r) => n + r.text.length, 0);
  for (const u of merged.resourceTextUpdates) { stmts.push(db.prepare('UPDATE academy_discovery_resources SET text = ?, extracted = CASE WHEN extracted = \'\' THEN \'\' ELSE \'ok\' END WHERE id = ? AND discovery_id = ?').bind(clipText(u.text), u.id, id)); chars += u.text.length; }
  for (const u of merged.resourceNoteUpdates) stmts.push(db.prepare('UPDATE academy_discovery_resources SET note = ? WHERE id = ? AND discovery_id = ?').bind(u.note.slice(0, LIMITS.line), u.id, id));
  let added = 0, skipped = 0;
  for (const nr of merged.newResources) {
    if (added >= room || chars + nr.text.length > LIMITS.resourceTotal || nr.text.length < 20) { skipped++; continue; }
    chars += nr.text.length; added++;
    stmts.push(db.prepare('INSERT INTO academy_discovery_resources (id, discovery_id, kind, name, url, r2_key, mime, size, text, extracted, note, created_by, created_at) VALUES (?, ?, \'text\', ?, NULL, NULL, \'text/plain\', ?, ?, \'\', \'imported from a zip\', ?, ?)').bind(newId('res'), id, nr.name.slice(0, 200), nr.text.length, clipText(nr.text), admin.email, now));
  }
  // D6: the plan itself is not written. Sources (the text of documents) are added now; the plan changes wait for an admin's approval.
  if (stmts.length) await db.batch(stmts);
  const p = await propose(db, { discoveryId: id, source: 'import', after: merged.doc, actor: admin.email, why: 'Import of a discovery zip' });
  if ('error' in p) return corsResponse({ error: p.error }, p.status);
  await logAdminAction(db, admin.email, 'academy.discovery.import', 'discovery', id, { changes: merged.changes.length, removals, proposal: 'id' in p ? p.id : null }, request);
  return corsResponse({ ...base, applied: false, proposed: 'id' in p ? p.id : null, nothing: 'nothing' in p, skippedResources: skipped });
};

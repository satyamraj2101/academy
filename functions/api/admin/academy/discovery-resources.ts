import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { LIMITS, cleanLine, cleanText, newId } from './_discovery';
import { extractText, clipText, extOf, ACCEPT } from './_extract';
import { RES_META } from './_discoveryDb';

interface Env { DB?: D1Database; ASSETS_BUCKET?: R2Bucket; AI?: any }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;

async function room(db: D1Database, discoveryId: string, extra: number) {
  const t = await db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(COALESCE(text, \'\'))), 0) AS chars FROM academy_discovery_resources WHERE discovery_id = ?').bind(discoveryId).first() as any;
  if (t.n >= LIMITS.resources) return `A discovery holds at most ${LIMITS.resources} resources.`;
  if (t.chars + extra > LIMITS.resourceTotal) return `The resources of one discovery hold at most ${LIMITS.resourceTotal.toLocaleString('en-US')} characters of text, so the AI can read them. Remove something first.`;
  return '';
}

// GET    /discovery-resources?discoveryId=          the list (without text)
// GET    /discovery-resources?id=&text=1            one resource with its text
// GET    /discovery-resources?id=&download=1        the stored file
// POST   /discovery-resources  multipart { discoveryId, file, note? }   attach a file; its text is read for the AI
// POST   /discovery-resources  json { discoveryId, kind: 'text' | 'link', name, text?, url?, note? }
// PATCH  /discovery-resources  { id, name?, note?, text? }
// DELETE /discovery-resources?id=
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  if (!hasPermission(auth.context.admin, 'academy')) return errorResponse('Forbidden', 403);
  const { db } = auth.context;
  const p = new URL(request.url).searchParams;
  const id = p.get('id');
  if (id) {
    if (!ID.test(id)) return errorResponse('Invalid id', 400);
    const r = await db.prepare('SELECT id, discovery_id, kind, name, url, r2_key, mime, size, text, extracted, note, created_at, analysis, analyzed_at FROM academy_discovery_resources WHERE id = ?').bind(id).first() as any;
    if (!r) return errorResponse('Resource not found', 404);
    if (p.get('download') === '1') {
      if (!r.r2_key || !env.ASSETS_BUCKET) return errorResponse('This resource has no stored file', 404);
      const obj = await env.ASSETS_BUCKET.get(r.r2_key);
      if (!obj) return errorResponse('The stored file is missing', 404);
      return new Response(obj.body, { headers: { 'Content-Type': r.mime || 'application/octet-stream', 'Content-Disposition': `attachment; filename="${String(r.name).replace(/[^\w. -]/g, '_')}"`, 'Cache-Control': 'private, no-store' } });
    }
    const { r2_key: _k, analysis, ...rest } = r;
    let parsed: unknown = null; try { parsed = analysis ? JSON.parse(analysis) : null; } catch { /* damaged analysis: shown as none */ }
    if (p.get('analysis') === '1') return corsResponse({ id: r.id, name: r.name, analyzed_at: r.analyzed_at, analysis: parsed });
    return corsResponse(p.get('text') === '1' ? rest : { ...rest, text: undefined });
  }
  const discoveryId = p.get('discoveryId') || '';
  if (!ID.test(discoveryId)) return errorResponse('discoveryId is required', 400);
  const { results } = await db.prepare(`SELECT ${RES_META} FROM academy_discovery_resources WHERE discovery_id = ? ORDER BY created_at, id`).bind(discoveryId).all();
  return corsResponse({ resources: results || [] });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  const now = new Date().toISOString();
  const isForm = (request.headers.get('Content-Type') || '').includes('multipart/form-data');

  if (isForm) {
    const form = await request.formData();
    const discoveryId = String(form.get('discoveryId') || ''), file = form.get('file') as File | null;
    if (!ID.test(discoveryId) || !file || typeof file === 'string') return errorResponse('discoveryId and file are required', 400);
    if (!(await db.prepare('SELECT id FROM academy_discovery WHERE id = ?').bind(discoveryId).first())) return errorResponse('Discovery not found', 404);
    if (!env.ASSETS_BUCKET) return errorResponse('File storage is not configured on the server.', 500);
    if (file.size > LIMITS.resourceFile) return errorResponse(`A file can be at most ${Math.round(LIMITS.resourceFile / 1024 / 1024)} MB.`, 413);
    const ext = extOf(file.name);
    if (ext && !ACCEPT.includes(ext) && !['xlsx', 'png', 'jpg', 'jpeg', 'zip'].includes(ext)) return errorResponse('This kind of file is not supported. Use PDF, Word, PowerPoint, text, subtitles or HTML, or paste the text.', 415);
    const bytes = await file.arrayBuffer();
    const x = await extractText(file.name, file.type || '', bytes, env.AI);
    const full = await room(db, discoveryId, x.text.length);
    if (full) return errorResponse(full, 409);
    const id = newId('res'), key = `discovery/${discoveryId}/${crypto.randomUUID()}.${ext || 'bin'}`;
    await env.ASSETS_BUCKET.put(key, bytes, { httpMetadata: { contentType: file.type || 'application/octet-stream' }, customMetadata: { uploadedBy: admin.email, originalName: file.name } });
    const note = cleanLine(form.get('note'), LIMITS.line);
    await db.prepare('INSERT INTO academy_discovery_resources (id, discovery_id, kind, name, url, r2_key, mime, size, text, extracted, note, created_by, created_at) VALUES (?, ?, \'file\', ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, discoveryId, cleanLine(file.name, 200) || 'file', key, file.type || '', file.size, x.text, x.status, note, admin.email, now).run();
    await logAdminAction(db, admin.email, 'academy.discovery.resource.add', 'discovery', discoveryId, { name: file.name, extracted: x.status }, request);
    return corsResponse({ id, name: file.name, kind: 'file', size: file.size, chars: x.text.length, extracted: x.status }, 201);
  }

  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const discoveryId = typeof body?.discoveryId === 'string' ? body.discoveryId : '';
  if (!ID.test(discoveryId)) return errorResponse('discoveryId is required', 400);
  if (!(await db.prepare('SELECT id FROM academy_discovery WHERE id = ?').bind(discoveryId).first())) return errorResponse('Discovery not found', 404);
  const kind = body?.kind === 'link' ? 'link' : body?.kind === 'text' ? 'text' : '';
  if (!kind) return errorResponse('kind must be text or link', 400);
  const name = cleanLine(body?.name, 200);
  const note = cleanLine(body?.note, LIMITS.line);
  if (!name) return errorResponse('Give the resource a name.', 400);
  let text = '', url = '';
  if (kind === 'text') {
    text = clipText(cleanText(body?.text, LIMITS.resourceText + 100));
    if (text.length < 20) return errorResponse('Paste at least a sentence of text.', 400);
  } else {
    url = cleanLine(body?.url, 1000);
    if (!/^https?:\/\/[^\s]+$/i.test(url)) return errorResponse('The link must start with http:// or https://', 400);
    // a link is only a pointer: the AI cannot browse it, so whatever the creator writes about it is what it can use
    text = clipText(cleanText(body?.text, LIMITS.resourceText + 100));
  }
  const full = await room(db, discoveryId, text.length);
  if (full) return errorResponse(full, 409);
  const id = newId('res');
  await db.prepare('INSERT INTO academy_discovery_resources (id, discovery_id, kind, name, url, r2_key, mime, size, text, extracted, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, \'\', ?, ?, ?)')
    .bind(id, discoveryId, kind, name, url || null, kind === 'text' ? 'text/plain' : '', text.length, text, note, admin.email, now).run();
  await logAdminAction(db, admin.email, 'academy.discovery.resource.add', 'discovery', discoveryId, { name, kind }, request);
  return corsResponse({ id, name, kind, chars: text.length }, 201);
};

export const onRequestPatch: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const id = typeof body?.id === 'string' && ID.test(body.id) ? body.id : '';
  const r = id ? await db.prepare('SELECT id, discovery_id, text FROM academy_discovery_resources WHERE id = ?').bind(id).first() as any : null;
  if (!r) return errorResponse('Resource not found', 404);
  const sets: string[] = [], vals: unknown[] = [];
  if (typeof body.name === 'string' && cleanLine(body.name, 200)) { sets.push('name = ?'); vals.push(cleanLine(body.name, 200)); }
  if (typeof body.note === 'string') { sets.push('note = ?'); vals.push(cleanLine(body.note, LIMITS.line)); }
  if (typeof body.text === 'string') {
    const t = clipText(cleanText(body.text, LIMITS.resourceText + 100));
    const full = await room(db, r.discovery_id, Math.max(0, t.length - String(r.text || '').length));
    if (full) return errorResponse(full, 409);
    sets.push('text = ?', 'extracted = CASE WHEN extracted = \'\' THEN \'\' ELSE \'ok\' END'); vals.push(t);
  }
  // what the cloud worker saves after reading a document (service key only)
  const isWorker = admin.role === 'service' || admin.role === 'superadmin';
  if (body.analysis && typeof body.analysis === 'object') {
    if (!isWorker) return errorResponse('Forbidden', 403);
    const json = JSON.stringify(body.analysis);
    if (json.length > 120_000) return errorResponse('The analysis is too large', 413);
    sets.push('analysis = ?', 'analysis_hash = ?', 'analyzed_at = ?'); vals.push(json, typeof body.analysisHash === 'string' ? body.analysisHash.slice(0, 40) : null, new Date().toISOString());
  }
  if (!sets.length) return errorResponse('Nothing to change', 400);
  await db.prepare(`UPDATE academy_discovery_resources SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id).run();
  await logAdminAction(db, admin.email, 'academy.discovery.resource.edit', 'discovery', r.discovery_id, { id }, request);
  return corsResponse({ ok: true });
};

export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  const id = new URL(request.url).searchParams.get('id') || '';
  const r = ID.test(id) ? await db.prepare('SELECT id, discovery_id, r2_key, name FROM academy_discovery_resources WHERE id = ?').bind(id).first() as any : null;
  if (!r) return errorResponse('Resource not found', 404);
  if (r.r2_key) await env.ASSETS_BUCKET?.delete(r.r2_key).catch(() => {});
  await db.prepare('DELETE FROM academy_discovery_resources WHERE id = ?').bind(id).run();
  await logAdminAction(db, admin.email, 'academy.discovery.resource.delete', 'discovery', r.discovery_id, { name: r.name }, request);
  return corsResponse({ ok: true });
};

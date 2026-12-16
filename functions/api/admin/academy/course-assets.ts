import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { parseDoc } from './_planChangeDb';
import { IMAGE_KINDS, KINDS, REQUIRED, checkText, courseFieldsFrom, draftText, isStale, missingRequired, renderImage, sourceHash, type Kind, type PackFacts } from './_assetPack';

interface Env { DB?: D1Database; ASSETS_BUCKET?: R2Bucket }
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();
const ID = /^[\w-]{1,80}$/;
const J = <T,>(s: unknown, d: T): T => { try { return s ? JSON.parse(String(s)) as T : d; } catch { return d; } };

/** What the pieces are made from: the course and its plan. */
export async function packFacts(db: D1Database, courseId: string): Promise<PackFacts | null> {
  const c = await db.prepare('SELECT id, title, level, category, duration, description, keywords FROM academy_courses WHERE id = ?').bind(courseId).first() as any;
  if (!c) return null;
  const { results } = await db.prepare('SELECT l.id, l.title FROM academy_lessons l JOIN academy_modules m ON m.id = l.module_id WHERE m.course_id = ? ORDER BY m.sort_order, l.sort_order').bind(courseId).all();
  const mods = (((await db.prepare('SELECT title FROM academy_modules WHERE course_id = ? ORDER BY sort_order').bind(courseId).all()).results) || []) as any[];
  const d = await db.prepare('SELECT doc FROM academy_discovery WHERE course_id = ? ORDER BY updated_at DESC LIMIT 1').bind(courseId).first() as any;
  const doc = d ? parseDoc(d.doc) : null;
  return {
    title: c.title || '', level: c.level || 'Beginner', category: c.category || '', duration: c.duration || '', description: c.description || '',
    goal: doc?.brief.goal || '', audience: doc?.brief.audience || '', topic: doc?.brief.topic || '',
    moduleTitles: mods.map(m => m.title), lessons: ((results || []) as any[]).map(l => ({ id: l.id, title: l.title })),
    objectives: doc ? [...doc.modules.flatMap(m => m.lessons.flatMap(l => l.objectives))] : [],
    keywords: String(c.keywords || '').split(',').map(s => s.trim()).filter(Boolean),
  };
}

async function rowsOf(db: D1Database, courseId: string) {
  return (((await db.prepare('SELECT id, kind, ref, content, source_hash, status, created_by, created_at, approved_by, approved_at FROM academy_course_assets WHERE course_id = ? ORDER BY kind, ref').bind(courseId).all()).results) || []).map((r: any) => ({ ...r, content: J<any>(r.content, {}) })) as any[];
}
const view = (rows: any[], f: PackFacts) => rows.map(r => ({ ...r, stale: isStale(r, f), problems: r.content?.problems || checkText(r.kind, r.content) }));

// GET  /course-assets?courseId=   every piece with its state (draft, approved, out of date), and what Publish still lacks
// POST /course-assets { action: 'generate', courseId, kinds? }          draft the pieces (a new draft replaces an old one, an approved piece that is out of date included)
//                     { action: 'edit', courseId, kind, ref?, content } change a text piece by hand (it goes back to draft)
//                     { action: 'approve', courseId, kind?, ref? }     an admin approves one piece, or every draft piece; approved pieces are written onto the course
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  if (!hasPermission(auth.context.admin, 'academy')) return errorResponse('Forbidden', 403);
  const { db } = auth.context;
  const courseId = new URL(request.url).searchParams.get('courseId') || '';
  if (!ID.test(courseId)) return errorResponse('courseId is required', 400);
  const f = await packFacts(db, courseId);
  if (!f) return errorResponse('Course not found', 404);
  const rows = await rowsOf(db, courseId);
  return corsResponse({ pieces: view(rows, f), missing: missingRequired(rows, f), required: REQUIRED, lessons: f.lessons.length, lessonThumbs: rows.filter(r => r.kind === 'lesson_thumb' && r.status === 'approved' && !isStale(r, f)).length });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const courseId = typeof body?.courseId === 'string' && ID.test(body.courseId) ? body.courseId : '';
  if (!courseId) return errorResponse('courseId is required', 400);
  const f = await packFacts(db, courseId);
  if (!f) return errorResponse('Course not found', 404);
  const now = new Date().toISOString();
  const put = (kind: Kind, ref: string, content: unknown, hash: string) => db.prepare(`INSERT INTO academy_course_assets (id, course_id, kind, ref, content, source_hash, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?)
    ON CONFLICT(course_id, kind, ref) DO UPDATE SET content = excluded.content, source_hash = excluded.source_hash, status = 'draft', created_by = excluded.created_by, created_at = excluded.created_at, approved_by = NULL, approved_at = NULL`)
    .bind(crypto.randomUUID(), courseId, kind, ref, JSON.stringify(content), hash, admin.email, now);

  if (body.action === 'generate') {
    const want = new Set<Kind>((Array.isArray(body.kinds) ? body.kinds : KINDS).filter((k: unknown): k is Kind => typeof k === 'string' && (KINDS as readonly string[]).includes(k)));
    const text = draftText(f);
    const stmts: D1PreparedStatement[] = [];
    const store = async (kind: 'cover' | 'share_image' | 'lesson_thumb', ref: string, title: string, subtitle: string) => {
      const img = renderImage(kind, { title, subtitle, courseTitle: f.title });
      const hash = sourceHash(kind, f, ref);
      const key = `course-assets/${courseId}/${kind}${ref ? `-${ref}` : ''}-${hash}.svg`;
      if (env.ASSETS_BUCKET) await env.ASSETS_BUCKET.put(key, img.svg, { httpMetadata: { contentType: 'image/svg+xml' }, customMetadata: { courseId, kind, madeBy: admin.email } });
      stmts.push(put(kind, ref, { key, url: `/api/assets/${key}`, alt: img.alt, width: img.width, height: img.height, readable: img.readable, problems: img.problems }, hash));
    };
    if (want.has('cover')) await store('cover', '', f.title, `${f.level}${f.category ? ` · ${f.category}` : ''}`);
    if (want.has('share_image')) await store('share_image', '', f.title, `${f.level}${f.category ? ` · ${f.category}` : ''}`);
    if (want.has('lesson_thumb')) for (const l of f.lessons) await store('lesson_thumb', l.id, l.title, f.title);
    if (want.has('description')) stmts.push(put('description', '', { text: text.description }, sourceHash('description', f)));
    if (want.has('outcomes')) stmts.push(put('outcomes', '', { items: text.outcomes }, sourceHash('outcomes', f)));
    if (want.has('seo_title')) stmts.push(put('seo_title', '', { text: text.seo_title }, sourceHash('seo_title', f)));
    if (want.has('meta_description')) stmts.push(put('meta_description', '', { text: text.meta_description }, sourceHash('meta_description', f)));
    if (want.has('tagline')) stmts.push(put('tagline', '', { text: text.tagline }, sourceHash('tagline', f)));
    if (want.has('tags')) stmts.push(put('tags', '', { items: text.tags }, sourceHash('tags', f)));
    if (want.has('instructor_bio')) stmts.push(put('instructor_bio', '', { text: text.instructor_bio }, sourceHash('instructor_bio', f)));
    for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
    await logAdminAction(db, admin.email, 'academy.assets.generate', 'course', courseId, { pieces: stmts.length }, request);
    return corsResponse({ drafted: stmts.length }, 201);
  }

  if (body.action === 'edit') {
    const kind = body.kind as Kind;
    if (!(KINDS as readonly string[]).includes(kind) || IMAGE_KINDS.has(kind)) return errorResponse('Only text pieces can be edited; draw an image again to change it.', 400);
    const content = kind === 'outcomes' || kind === 'tags' ? { items: (Array.isArray(body.content?.items) ? body.content.items : []).map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 12) } : { text: String(body.content?.text ?? '').trim().slice(0, 800) };
    await put(kind, '', content, sourceHash(kind, f)).run();
    return corsResponse({ ok: true, problems: checkText(kind, content) });
  }

  if (body.action === 'approve') {
    // N1, N2: a person approves; the AI engine and a connector acting as a person never do
    if (admin.role === 'service' || request.headers.get('X-Acting-As')) return errorResponse('The asset pack is approved by a person in the admin panel.', 403);
    const rows = await rowsOf(db, courseId);
    const target = rows.filter(r => r.status === 'draft' && (!body.kind || r.kind === body.kind) && (body.ref === undefined || r.ref === body.ref));
    const blocked = target.filter(r => (r.content?.problems || checkText(r.kind, r.content)).length).map(r => `${r.kind}${r.ref ? ` (${r.ref})` : ''}: ${(r.content?.problems || checkText(r.kind, r.content))[0]}`);
    if (blocked.length) return corsResponse({ error: 'Fix these before approving.', problems: blocked.slice(0, 8) }, 409);
    for (const r of target) await db.prepare("UPDATE academy_course_assets SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ?").bind(admin.email, now, r.id).run();
    // approved pieces are written onto the course, so the catalogue and the course page show them
    const fresh = await rowsOf(db, courseId);
    const cur = await db.prepare('SELECT page_json FROM academy_courses WHERE id = ?').bind(courseId).first() as any;
    const { columns, page } = courseFieldsFrom(fresh.filter(r => !isStale(r, f)), J<Record<string, any>>(cur?.page_json, {}));
    const sets = Object.keys(columns);
    await db.prepare(`UPDATE academy_courses SET ${[...sets.map(c => `${c} = ?`), 'page_json = ?', 'updated_at = ?'].join(', ')} WHERE id = ?`).bind(...sets.map(c => columns[c]), JSON.stringify(page), now, courseId).run();
    await logAdminAction(db, admin.email, 'academy.assets.approve', 'course', courseId, { approved: target.length }, request);
    return corsResponse({ approved: target.length, missing: missingRequired(fresh, f) });
  }
  return errorResponse('Unknown action', 400);
};

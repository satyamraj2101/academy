// ST10: course templates.
// GET  /plan-templates                 the built-in and saved templates, with their outlines
// GET  /plan-templates?id=             one template's skeleton
// POST { action: 'save', discoveryId, name, description }   save a plan's skeleton as a template
//      { action: 'start', templateId, title }               start a new discovery from a template
//      { action: 'delete', id }                             delete a saved template (its maker or a superadmin)
import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { cleanDoc } from './_discovery';
import { parseDoc, logPlan } from './_planChangeDb';
import { builtIn, MAX_SAVED, skeletonOf, startFrom, templateSummary, type PlanTemplate } from './_planTemplates';

interface Env { DB?: D1Database }
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;
const line = (s: unknown, max: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

async function saved(db: D1Database): Promise<PlanTemplate[]> {
  try {
    const { results } = await db.prepare('SELECT id, name, description, doc, created_by, created_at FROM academy_plan_templates ORDER BY name LIMIT ?').bind(MAX_SAVED).all();
    return ((results || []) as any[]).map(r => ({ id: r.id, name: r.name, description: r.description || '', builtIn: false, doc: parseDoc(r.doc), createdBy: r.created_by, createdAt: r.created_at }));
  } catch { return []; /* before migration 0059 */ }
}
const find = async (db: D1Database, id: string) => builtIn().find(t => t.id === id) || (await saved(db)).find(t => t.id === id) || null;

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  const id = new URL(request.url).searchParams.get('id');
  if (id) {
    const t = ID.test(id) ? await find(db, id) : null;
    return t ? corsResponse({ ...templateSummary(t), doc: skeletonOf(t.doc) }) : errorResponse('Template not found', 404);
  }
  return corsResponse({ templates: [...builtIn(), ...(await saved(db))].map(templateSummary) });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const now = new Date().toISOString();

  if (body?.action === 'save') {
    const discoveryId = String(body?.discoveryId || ''), name = line(body?.name, 120), description = line(body?.description, 500);
    if (!ID.test(discoveryId)) return errorResponse('discoveryId is required', 400);
    if (!name) return errorResponse('Give the template a name', 400);
    const row = await db.prepare('SELECT doc FROM academy_discovery WHERE id = ?').bind(discoveryId).first() as any;
    if (!row) return errorResponse('Discovery not found', 404);
    const doc = skeletonOf(parseDoc(row.doc));
    if (!doc.modules.length) return errorResponse('This plan has no modules to keep yet', 400);
    const count = await db.prepare('SELECT COUNT(*) AS n FROM academy_plan_templates').first() as any;
    if ((count?.n || 0) >= MAX_SAVED) return errorResponse(`There are already ${MAX_SAVED} templates. Delete one first.`, 400);
    const id = crypto.randomUUID();
    await db.prepare('INSERT INTO academy_plan_templates (id, name, description, doc, from_discovery, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, name, description, JSON.stringify(doc), discoveryId, admin.email, now, now).run();
    await logAdminAction(db, admin.email, 'academy.plan_template.save', 'plan_template', id, { name, discoveryId }, request);
    return corsResponse({ id }, 201);
  }

  if (body?.action === 'start') {
    const templateId = String(body?.templateId || ''), title = line(body?.title, 200);
    const t = ID.test(templateId) ? await find(db, templateId) : null;
    if (!t) return errorResponse('Template not found', 404);
    const doc = cleanDoc(startFrom(t, title)).doc;
    const id = crypto.randomUUID();
    await db.prepare('INSERT INTO academy_discovery (id, title, status, doc, version, created_by, created_at, updated_by, updated_at) VALUES (?, ?, \'draft\', ?, 1, ?, ?, ?, ?)')
      .bind(id, title || t.name, JSON.stringify(doc), admin.email, now, admin.email, now).run();
    await logPlan(db, { discoveryId: id, actor: admin.email, kind: 'created', source: 'template', summary: `Started from the template "${t.name}"`, version: 1 });
    await logAdminAction(db, admin.email, 'academy.discovery.create', 'discovery', id, { title: title || t.name, template: t.id }, request);
    return corsResponse({ id, version: 1 }, 201);
  }

  if (body?.action === 'delete') {
    const id = String(body?.id || '');
    if (!ID.test(id) || id.startsWith('builtin-')) return errorResponse('Only a saved template can be deleted', 400);
    const row = await db.prepare('SELECT created_by, name FROM academy_plan_templates WHERE id = ?').bind(id).first() as any;
    if (!row) return errorResponse('Template not found', 404);
    if (row.created_by !== admin.email && admin.role !== 'superadmin') return errorResponse('Only the person who saved it, or a superadmin, can delete it', 403);
    await db.prepare('DELETE FROM academy_plan_templates WHERE id = ?').bind(id).run();
    await logAdminAction(db, admin.email, 'academy.plan_template.delete', 'plan_template', id, { name: row.name }, request);
    return corsResponse({ ok: true });
  }
  return errorResponse('Unknown action', 400);
};

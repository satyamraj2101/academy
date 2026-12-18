// The discovery template (D1 to D14): download it blank or filled, bring a filled copy back as a proposal, and decide the extra sections it brought.
// GET  ?kind=schema                      the schema as JSON (D1)
// GET  ?kind=blank | filled&id=          the markdown file (D2, D3); add format=json for { markdown, version, filename } (the MCP tools)
// GET  ?kind=extras&id=                  the pending tray with a fit report per extra (D13, D14)
// GET  ?kind=sections                    the permanent sections admins added (D11)
// POST { action: 'preview' | 'submit', id, markdown, applyRemovals?, version? }   check a filled copy (D5), or turn it into a proposal (D6, D10)
// POST { action: 'decide_extra', extraId, choice, field?, url?, sectionKey? }      a person's choice for one extra (D14)
// POST { action: 'add_section', title, help? }                                    a new permanent section (D11), which raises the version
import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { CUSTOM_KEY, MAX_CUSTOM, slug } from './_discovery';
import { diffDocs } from './_planChange';
import { isConnector, logPlan, parseDoc, propose } from './_planChangeDb';
import { MAP_FIELDS, applyExtraChoice, fitReport, mergeTemplate, parseTemplate, sectionKey, templateMarkdown, templateSchema, templateVersion, type ExtraChoice, type MapField, type TemplateSection } from './_discoveryTemplate';

interface Env { DB?: D1Database }
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;
const MAX_TEXT = 400_000;
const MAX_PENDING = 50;
const CHOICES = new Set<ExtraChoice>(['map', 'note', 'link', 'section', 'dismiss']);

/** A short, stable fingerprint so the same extra brought twice is not stacked. */
const fp = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16); };

async function sections(db: D1Database): Promise<TemplateSection[]> {
  try {
    const rows = ((await db.prepare('SELECT key, title, help FROM academy_template_sections ORDER BY added_at, key').all()).results || []) as any[];
    return rows.map((r, i) => ({ key: r.key, title: r.title, help: r.help || '', version: 2 + i }));
  } catch { return []; }   // before migration 0054 the template has no added sections
}

async function loadPlan(db: D1Database, id: string) {
  const row = await db.prepare('SELECT id, title, doc, version FROM academy_discovery WHERE id = ?').bind(id).first() as any;
  return row ? { row, doc: parseDoc(row.doc) } : null;
}

async function extrasView(db: D1Database, id: string) {
  const rows = ((await db.prepare("SELECT id, name, reason, content, ai_fit, status, decision, created_by, created_at, decided_by, decided_at FROM academy_discovery_extras WHERE discovery_id = ? ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC LIMIT 100").bind(id).all()).results || []) as any[];
  return rows.map(r => {
    let decision = null; try { decision = r.decision ? JSON.parse(r.decision) : null; } catch { /* ignore */ }
    return { id: r.id, name: r.name, reason: r.reason, content: r.content, status: r.status, decision, createdBy: r.created_by, createdAt: r.created_at, decidedBy: r.decided_by, decidedAt: r.decided_at, fit: fitReport({ name: r.name, reason: r.reason, content: r.content, fit: r.ai_fit }) };
  });
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  const url = new URL(request.url);
  const kind = url.searchParams.get('kind') || 'filled', id = url.searchParams.get('id') || '';
  const secs = await sections(db);
  if (kind === 'schema') return corsResponse(templateSchema(secs));
  if (kind === 'sections') return corsResponse({ version: templateVersion(secs), sections: secs });
  if (kind !== 'blank' && kind !== 'filled' && kind !== 'extras') return errorResponse('kind is schema, blank, filled, extras or sections', 400);
  if (kind === 'extras') {
    if (!ID.test(id)) return errorResponse('id is required', 400);
    try { return corsResponse({ extras: await extrasView(db, id), fields: Object.entries(MAP_FIELDS).map(([k, v]) => ({ key: k, label: v.label })) }); }
    catch { return corsResponse({ extras: [], fields: [] }); }
  }
  let doc = null, title = 'Course plan', planVersion: number | null = null;
  if (kind === 'filled') {
    if (!ID.test(id)) return errorResponse('id is required', 400);
    const d = await loadPlan(db, id);
    if (!d) return errorResponse('Discovery not found', 404);
    doc = d.doc; title = d.row.title || title; planVersion = d.row.version;
  }
  const markdown = templateMarkdown(doc, secs, { title, discoveryId: kind === 'filled' ? id : '', exportedAt: new Date().toISOString(), planVersion });
  const filename = `${slug(title, 'course')}-${kind === 'blank' ? 'blank-' : ''}template-v${templateVersion(secs)}.md`;
  if (url.searchParams.get('format') === 'json') return corsResponse({ markdown, version: templateVersion(secs), filename, planVersion });
  return new Response(markdown, { headers: { 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': `attachment; filename="${filename}"`, 'Cache-Control': 'private, no-store', 'Access-Control-Allow-Origin': '*' } });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const action = String(body?.action || '');
  const connector = isConnector(request, admin);

  if (action === 'add_section') {
    if (connector) return errorResponse('Template sections are added by a person in the admin panel.', 403);
    const title = String(body.title || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const help = String(body.help || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (title.length < 2) return errorResponse('Give the section a title.', 400);
    const secs = await sections(db);
    if (secs.length >= MAX_CUSTOM) return errorResponse(`The template holds at most ${MAX_CUSTOM} added sections.`, 400);
    let key = String(body.key || '') || sectionKey(title);
    if (!CUSTOM_KEY.test(key)) return errorResponse('The key is lower case letters, digits and _, starting with a letter.', 400);
    if (secs.some(s => s.key === key || s.title.toLowerCase() === title.toLowerCase())) return errorResponse('The template already has this section.', 409);
    await db.prepare('INSERT INTO academy_template_sections (key, title, help, added_by, added_at) VALUES (?, ?, ?, ?, ?)').bind(key, title, help, admin.email, new Date().toISOString()).run();
    await logAdminAction(db, admin.email, 'academy.template.section', 'template', key, { title, version: templateVersion(secs) + 1 }, request);
    const now = await sections(db);
    return corsResponse({ ok: true, key, version: templateVersion(now), sections: now });
  }

  if (action === 'decide_extra') {
    if (connector) return errorResponse('Extra sections are decided by a person in the admin panel, not through the connector.', 403);
    const extraId = String(body.extraId || ''), choice = String(body.choice || '') as ExtraChoice;
    if (!ID.test(extraId) || !CHOICES.has(choice)) return errorResponse('extraId and choice (map, note, link, section or dismiss) are required', 400);
    const e = await db.prepare('SELECT * FROM academy_discovery_extras WHERE id = ?').bind(extraId).first() as any;
    if (!e) return errorResponse('Extra section not found', 404);
    if (e.status !== 'pending') return errorResponse('This extra section was already decided.', 409);
    const now = new Date().toISOString();
    const say = { map: 'add it to a plan field', note: 'keep it as a note', link: 'keep it as a link', section: 'make it a permanent section', dismiss: 'dismiss it' }[choice];
    if (choice === 'dismiss') {
      await db.prepare("UPDATE academy_discovery_extras SET status = 'dismissed', decision = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'").bind(JSON.stringify({ choice }), admin.email, now, extraId).run();
      await logPlan(db, { discoveryId: e.discovery_id, actor: admin.email, kind: 'cleared', source: 'extra', summary: `Dismissed the extra section "${e.name}"`, reason: e.reason });
      return corsResponse({ ok: true, extras: await extrasView(db, e.discovery_id) });
    }
    let key = '';
    if (choice === 'section') {
      const secs = await sections(db);
      key = String(body.sectionKey || '') || sectionKey(e.name);
      if (!CUSTOM_KEY.test(key)) return errorResponse('The section needs a key of lower case letters, digits and _.', 400);
      if (!secs.some(s => s.key === key)) {
        if (secs.length >= MAX_CUSTOM) return errorResponse(`The template holds at most ${MAX_CUSTOM} added sections.`, 400);
        await db.prepare('INSERT INTO academy_template_sections (key, title, help, added_by, added_at) VALUES (?, ?, ?, ?, ?)').bind(key, String(e.name).slice(0, 80), String(e.reason || '').slice(0, 300), admin.email, now).run();
        await logAdminAction(db, admin.email, 'academy.template.section', 'template', key, { title: e.name, fromExtra: extraId, version: templateVersion(secs) + 1 }, request);
      }
    }
    const d = await loadPlan(db, e.discovery_id);
    if (!d) return errorResponse('Discovery not found', 404);
    const field = (MAP_FIELDS as any)[body.field] ? body.field as MapField : undefined;
    const r = applyExtraChoice(d.doc, { name: e.name, content: e.content, reason: e.reason }, choice, { field, url: body.url, sectionKey: key });
    if ('error' in r) return errorResponse(r.error, 400);
    const p = await propose(db, { discoveryId: e.discovery_id, source: 'extra', after: r.doc, actor: admin.email, why: `Extra section "${e.name}": ${say}${field ? ` (${MAP_FIELDS[field].label})` : ''}. ${e.reason}` });
    if ('error' in p) return corsResponse({ error: p.error }, p.status);
    const decision = { choice, ...(field ? { field } : {}), ...(choice === 'link' ? { url: String(body.url).trim() } : {}), ...(key ? { sectionKey: key } : {}), proposal: 'id' in p ? p.id : null };
    await db.prepare("UPDATE academy_discovery_extras SET status = 'decided', decision = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'").bind(JSON.stringify(decision), admin.email, now, extraId).run();
    return corsResponse({ ok: true, proposed: 'id' in p ? p.id : null, nothing: 'nothing' in p, note: 'id' in p ? 'The change waits in the Changes tab for approval.' : 'The plan already holds this, so nothing changes.', extras: await extrasView(db, e.discovery_id) });
  }

  if (action !== 'preview' && action !== 'submit') return errorResponse('action is preview, submit, decide_extra or add_section', 400);
  const id = String(body.id || ''), markdown = typeof body.markdown === 'string' ? body.markdown : '';
  if (!ID.test(id) || !markdown.trim()) return errorResponse('id and markdown are required', 400);
  if (markdown.length > MAX_TEXT) return errorResponse(`The template can be at most ${MAX_TEXT / 1000} thousand characters.`, 413);
  const d = await loadPlan(db, id);
  if (!d) return errorResponse('Discovery not found', 404);
  const secs = await sections(db);
  const parsed = parseTemplate(markdown, secs);
  if (parsed.refused) return corsResponse({ error: parsed.refused, version: templateVersion(secs) }, 422);
  if (parsed.planId && parsed.planId !== id) parsed.notes.push('This copy was made from a different plan. Its content is read as changes to this one.');
  const applyRemovals = body.applyRemovals === true;
  const merged = mergeTemplate(d.doc, parsed, { applyRemovals });
  const changes = diffDocs(d.doc, merged.doc);
  const base = {
    templateVersion: parsed.version, siteVersion: templateVersion(secs), baseVersion: d.row.version,
    notes: [...parsed.notes, ...merged.notes], missing: parsed.missing, invalid: parsed.invalid,
    changes: changes.map(c => ({ kind: c.kind, area: c.area, label: c.label, before: c.before.slice(0, 400), after: c.after.slice(0, 400) })),
    extras: parsed.extras.map(x => ({ name: x.name, reason: x.reason, fit: fitReport(x) })),
  };
  if (action === 'preview') return corsResponse({ ...base, submitted: false });

  if (body.version !== undefined && Number(body.version) !== d.row.version) return corsResponse({ error: 'The plan changed since you checked this copy. Check it again.', version: d.row.version }, 409);
  // D6, D10: nothing is written into the plan. The changes wait for a person's approval, under the name of whoever sent the copy.
  const p = changes.length ? await propose(db, { discoveryId: id, source: 'template', after: merged.doc, actor: admin.email, why: `${connector ? 'Filled template sent through the connector' : 'Filled discovery template'} (version ${parsed.version})` }) : { nothing: true as const };
  if ('error' in p) return corsResponse({ error: p.error }, p.status);
  let extrasAdded = 0, extrasSkipped = 0;
  if (parsed.extras.length) {
    let pending = 0;
    try { pending = ((await db.prepare("SELECT COUNT(*) AS n FROM academy_discovery_extras WHERE discovery_id = ? AND status = 'pending'").bind(id).first()) as any)?.n || 0; }
    catch { return corsResponse({ error: 'The tray for extra sections is not set up yet (migration 0054).', proposed: 'id' in p ? p.id : null }, 503); }
    const now = new Date().toISOString();
    for (const x of parsed.extras) {
      const f = fp(`${x.name.toLowerCase()}\n${x.content}`);
      const dup = await db.prepare("SELECT id FROM academy_discovery_extras WHERE discovery_id = ? AND fingerprint = ? AND status = 'pending'").bind(id, f).first();
      if (dup || pending >= MAX_PENDING) { extrasSkipped++; continue; }
      await db.prepare('INSERT INTO academy_discovery_extras (id, discovery_id, name, reason, content, ai_fit, fingerprint, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), id, x.name, x.reason, x.content, x.fit, f, 'pending', admin.email, now).run();
      pending++; extrasAdded++;
    }
  }
  await logAdminAction(db, admin.email, 'academy.discovery.template', 'discovery', id, { changes: changes.length, extras: extrasAdded, removals: applyRemovals, proposal: 'id' in p ? p.id : null }, request);
  const waiting = 'id' in p || extrasAdded > 0;
  return corsResponse({
    ...base, submitted: true, proposed: 'id' in p ? p.id : null, nothing: !waiting, extrasAdded, extrasSkipped,
    waiting_for_approval: waiting,
    note: waiting ? 'Nothing in the plan changed yet. The changes wait in the Changes tab, and any extra sections wait in the template tray, for a person to approve.' : 'The plan already matches this copy, so there is nothing to approve.',
  }, connector && waiting ? 202 : 200);
};

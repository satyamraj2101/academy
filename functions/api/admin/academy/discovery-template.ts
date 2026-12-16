import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { cleanDoc, newId, slug, type DiscoveryDoc } from './_discovery';
import { TEMPLATE_INSTRUCTIONS, exampleDoc, fitReport, parseTemplate, previewTemplate, renderTemplate, templateSchema, templateVersion, type Fit, type PermSection, type TExtra } from './_discoveryTemplate';
import { logPlan, parseDoc, propose } from './_planChangeDb';
import { isConnector } from './_connector';

interface Env { DB?: D1Database }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;
const MAX_MD = 600_000;
const j = (s: unknown) => { try { return typeof s === 'string' ? JSON.parse(s) : null; } catch { return null; } };

async function permSections(db: D1Database): Promise<PermSection[]> {
  try { const { results } = await db.prepare('SELECT key, title, help, kind FROM academy_template_sections ORDER BY added_at, key').all(); return ((results || []) as any[]).map(r => ({ key: r.key, title: r.title, help: r.help || '', kind: r.kind === 'list' ? 'list' : 'text' })); } catch { return []; }
}
/** The text of each permanent section that was applied to this plan (the newest applied row of each). */
async function sectionValues(db: D1Database, id: string): Promise<Record<string, string>> {
  try { const { results } = await db.prepare("SELECT section_key, content FROM academy_plan_extras WHERE discovery_id = ? AND kind = 'section' AND status = 'applied' ORDER BY decided_at, proposed_at").bind(id).all(); const out: Record<string, string> = {}; for (const r of (results || []) as any[]) if (r.section_key) out[r.section_key] = r.content; return out; } catch { return {}; }
}
async function loadPlan(db: D1Database, id: string) {
  const row = await db.prepare('SELECT id, title, doc, version FROM academy_discovery WHERE id = ?').bind(id).first() as any;
  return row ? { row, doc: parseDoc(row.doc) } : null;
}
const file = (text: string, name: string, type = 'text/markdown; charset=utf-8') => new Response(text, { headers: { 'Content-Type': type, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'private, no-store', 'Access-Control-Allow-Origin': '*' } });

const trayRows = async (db: D1Database, id: string, status?: string) => {
  const { results } = await db.prepare(`SELECT id, kind, name, reason, content, section_key, status, fit, decision, proposed_by, proposed_at, decided_by, decided_at FROM academy_plan_extras WHERE discovery_id = ?${status ? ' AND status = ?' : ''} ORDER BY proposed_at DESC LIMIT 100`).bind(...(status ? [id, status] : [id])).all().catch(() => ({ results: [] as any[] }));
  return ((results || []) as any[]).map(r => ({ id: r.id, kind: r.kind, name: r.name, reason: r.reason, content: r.content, sectionKey: r.section_key, status: r.status, fit: j(r.fit) as Fit | null, decision: j(r.decision), proposedBy: r.proposed_by, proposedAt: r.proposed_at, decidedBy: r.decided_by, decidedAt: r.decided_at }));
};

// GET  ?format=md|schema|instructions|example|bundle[&id=]   the template: blank, or filled from the plan (D7); `bundle` is one JSON answer with all of it, for the connectors (D4)
// GET  ?tray=1&id=                                            the pending tray of a plan with the fit report of each extra section (D14)
// POST { action: 'preview', id, markdown, removals? }         what a filled copy would do: version, missing, invalid, every change, extras. Writes nothing (D5)
// POST { action: 'submit', id, markdown, version, removals?, reason? }   everything that fits becomes a proposal for a person to approve (D6, D10); extras wait in the tray (D13)
// POST { action: 'decide', extraId, option, field? }          a person decides what to do with a tray item (D14): map, note, link, section, apply or dismiss
// POST { action: 'add-section', title, help?, kind? }         a superadmin adds a permanent section; the version goes up (D11)
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  const p = new URL(request.url).searchParams;
  const id = p.get('id') || '';
  if (id && !ID.test(id)) return errorResponse('id is not valid', 400);
  const perm = await permSections(db);

  if (p.get('tray') === '1') {
    if (!id) return errorResponse('id is required', 400);
    return corsResponse({ extras: await trayRows(db, id), version: templateVersion(perm) });
  }
  const plan = id ? await loadPlan(db, id) : null;
  if (id && !plan) return errorResponse('Plan not found', 404);
  const version = templateVersion(perm);
  const values = plan ? await sectionValues(db, id) : undefined;
  const md = renderTemplate(plan ? plan.doc : null, { perm, values, title: plan?.row.title });
  const format = p.get('format') || 'md';
  if (format === 'schema') return corsResponse(templateSchema(perm));
  if (format === 'instructions') return file(TEMPLATE_INSTRUCTIONS, 'how-to-fill-in-the-template.md');
  if (format === 'example') { const ex = exampleDoc(); return file(renderTemplate(ex.doc, { perm, world: ex.world, title: 'Worked example: planning a community garden' }), `worked-example-template-v${version}.md`); }
  if (format === 'bundle') { const ex = exampleDoc(); return corsResponse({ version, filledFromPlan: !!plan, markdown: md, schema: templateSchema(perm), instructions: TEMPLATE_INSTRUCTIONS, example: renderTemplate(ex.doc, { perm, world: ex.world, title: 'Worked example' }) }); }
  return file(md, plan ? `${slug(plan.row.title, 'plan')}-template-v${version}.md` : `course-plan-template-v${version}.md`);
};

const FIELD_TARGETS: Record<string, (d: DiscoveryDoc, text: string) => void> = {
  'Course > Audience': (d, t) => { d.brief.audience = [d.brief.audience, t].filter(Boolean).join(' ').replace(/\s*\n\s*/g, ' '); },
  'Course > Goal': (d, t) => { d.brief.goal = [d.brief.goal, t].filter(Boolean).join('\n\n'); },
  'Course > Tone': (d, t) => { d.brief.tone = [d.brief.tone, t].filter(Boolean).join(' ').replace(/\s*\n\s*/g, ' '); },
  'Course > Duration': (d, t) => { d.brief.duration = [d.brief.duration, t].filter(Boolean).join(' ').replace(/\s*\n\s*/g, ' '); },
  'Requirements > Must cover': (d, t) => { d.requirements.must.push(...lines(t)); }, 'Requirements > Must avoid': (d, t) => { d.requirements.avoid.push(...lines(t)); },
  'Requirements > Real examples': (d, t) => { d.requirements.examples.push(...lines(t)); }, 'Requirements > Facts to rely on': (d, t) => { d.requirements.facts.push(...lines(t)); },
  'Glossary': (d, t) => { for (const l of lines(t)) { const m = /^\*\*(.+?)\*\*\s*[:\-–]\s*(.+)$/.exec(l) || /^([^:]{1,80}):\s*(.+)$/.exec(l); if (m && !d.glossary.some(g => g.term.toLowerCase() === m[1].trim().toLowerCase())) d.glossary.push({ term: m[1].trim(), definition: m[2].trim() }); } },
};
const lines = (t: string) => t.split('\n').map(x => x.replace(/^\s*[-*•]\s+/, '').trim()).filter(Boolean);

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const now = new Date().toISOString();
  const perm = await permSections(db);

  if (body?.action === 'add-section') {
    if (admin.role !== 'superadmin') return errorResponse('Only a superadmin can add a permanent section to the template.', 403);
    const title = String(body?.title || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (title.length < 3) return errorResponse('Give the section a title of at least three characters.', 400);
    const key = slug(title, 'section').slice(0, 40);
    if (perm.some(s => s.key === key || s.title.toLowerCase() === title.toLowerCase()) || /^(course|requirements|world of the course|glossary|notes|modules|extra sections)$/i.test(title)) return errorResponse('The template already has a section with that name.', 409);
    await db.prepare('INSERT INTO academy_template_sections (key, title, help, kind, added_by, added_at) VALUES (?, ?, ?, ?, ?, ?)').bind(key, title, String(body?.help || '').slice(0, 300), body?.kind === 'list' ? 'list' : 'text', admin.email, now).run();
    await logAdminAction(db, admin.email, 'academy.template.add_section', 'template', key, { title }, request);
    const next = await permSections(db);
    return corsResponse({ ok: true, version: templateVersion(next), sections: next }, 201);
  }

  if (body?.action === 'decide') {
    if (isConnector(request, admin)) return errorResponse('A person decides what happens to an extra section, in the admin panel, not through the connector.', 403);
    const x = await db.prepare('SELECT * FROM academy_plan_extras WHERE id = ?').bind(String(body?.extraId || '')).first() as any;
    if (!x) return errorResponse('That item was not found.', 404);
    if (x.status !== 'pending') return errorResponse('That item was already decided.', 409);
    const option = String(body?.option || '');
    const plan = await loadPlan(db, x.discovery_id);
    if (!plan) return errorResponse('The plan no longer exists.', 404);
    let decision: Record<string, unknown> = { option };
    let status = option;
    let summary = '';
    const addProposal = async (after: DiscoveryDoc, why: string) => {
      const p = await propose(db, { discoveryId: x.discovery_id, source: 'import', after: cleanDoc(after).doc, actor: admin.email, why });
      if ('error' in p) throw new Error(p.error);
      return 'id' in p ? p.id : null;
    };
    try {
      if (option === 'dismiss') { status = 'dismissed'; summary = `Extra section "${x.name}" was dismissed`; }
      else if (option === 'apply' && x.kind === 'section') { status = 'applied'; summary = `The permanent section "${x.name}" was filled from the template`; }
      else if (option === 'note' || option === 'link') {
        if (option === 'link' && !/^https?:\/\/\S+$/i.test(String(x.content).trim())) return errorResponse('This section is text, not an address, so it cannot be kept as a link. Keep it as a note.', 400);
        const after = structuredClone(plan.doc); after.notes.push({ id: newId('note'), title: x.name, text: option === 'link' ? String(x.content).trim() : `${x.content}${x.reason ? `\n\nWhy it was added: ${x.reason}` : ''}` });
        decision.proposal = await addProposal(after, `Extra section "${x.name}" kept as a note`); summary = `Extra section "${x.name}" was kept as a ${option === 'link' ? 'link' : 'note'} (waiting for approval)`;
      } else if (option === 'map') {
        const field = String(body?.field || j(x.fit)?.mapsTo || '');
        if (field === 'World of the course') return errorResponse('The plan has no world field yet, so this cannot be added to it. Keep it as a note for now.', 409);
        const apply = FIELD_TARGETS[field]; if (!apply) return errorResponse(`Choose one of: ${Object.keys(FIELD_TARGETS).join(', ')}.`, 400);
        const after = structuredClone(plan.doc); apply(after, String(x.content)); decision.field = field;
        decision.proposal = await addProposal(after, `Extra section "${x.name}" added to ${field}`); summary = `Extra section "${x.name}" was added to ${field} (waiting for approval)`;
      } else if (option === 'section') {
        if (admin.role !== 'superadmin') return errorResponse('Only a superadmin can add a permanent section to the template.', 403);
        const key = slug(x.name, 'section').slice(0, 40);
        if (!perm.some(s => s.key === key)) await db.prepare('INSERT INTO academy_template_sections (key, title, help, kind, added_by, added_at) VALUES (?, ?, ?, ?, ?, ?)').bind(key, String(x.name).slice(0, 60), String(x.reason || '').slice(0, 300), 'text', admin.email, now).run();
        await db.prepare("INSERT INTO academy_plan_extras (id, discovery_id, kind, name, reason, content, section_key, status, decision, template_version, proposed_by, proposed_at, decided_by, decided_at) VALUES (?, ?, 'section', ?, ?, ?, ?, 'applied', ?, ?, ?, ?, ?, ?)")
          .bind(crypto.randomUUID(), x.discovery_id, x.name, x.reason, x.content, key, JSON.stringify({ from: x.id }), templateVersion(await permSections(db)), x.proposed_by, x.proposed_at, admin.email, now).run();
        decision.sectionKey = key; summary = `Extra section "${x.name}" became a permanent section of the template`;
      } else return errorResponse('option must be map, note, link, section, apply or dismiss', 400);
    } catch (e: any) { return errorResponse(String(e?.message || e).slice(0, 200), 400); }
    await db.prepare('UPDATE academy_plan_extras SET status = ?, decision = ?, decided_by = ?, decided_at = ? WHERE id = ?').bind(status, JSON.stringify(decision), admin.email, now, x.id).run();
    await logPlan(db, { discoveryId: x.discovery_id, actor: admin.email, kind: 'edit', source: 'import', summary, detail: { extra: x.id, ...decision } });
    return corsResponse({ ok: true, status, decision, extras: await trayRows(db, x.discovery_id) });
  }

  // preview and submit work on a filled copy
  const id = String(body?.id || '');
  if (!ID.test(id)) return errorResponse('id is required', 400);
  const md = typeof body?.markdown === 'string' ? body.markdown : '';
  if (!md.trim()) return errorResponse('markdown is required: the filled copy of the template.', 400);
  if (md.length > MAX_MD) return errorResponse('The filled copy is too large.', 413);
  const plan = await loadPlan(db, id);
  if (!plan) return errorResponse('Plan not found', 404);
  const preview = previewTemplate(md, plan.doc, perm, { removals: body?.removals === true });
  const view = { version: preview.version, missing: preview.missing, invalid: preview.invalid, changes: preview.changes, notes: preview.notes, newItems: preview.newItems, sectionValues: preview.sectionValues, worldFound: preview.worldFound, extras: preview.extras.map(e => ({ ...e, fit: fitReport(e) })), planVersion: plan.row.version, templateVersion: templateVersion(perm) };
  if (body?.action === 'preview') return corsResponse({ applied: false, ...view });

  if (body?.action === 'submit') {
    if (!preview.version.ok) return corsResponse({ error: preview.version.note, ...view }, 422);
    if (Number.isInteger(body?.version) && body.version !== plan.row.version) return corsResponse({ error: 'The plan changed since you previewed this copy. Preview it again.', version: plan.row.version }, 409);
    const why = typeof body?.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 600) : 'A filled copy of the course plan template';
    const p = await propose(db, { discoveryId: id, source: isConnector(request, admin) ? 'mcp' : 'import', after: preview.after, actor: admin.email, why });      // D6, D10: a proposal under the person's name, never a direct write
    if ('error' in p) return errorResponse(p.error, p.status);
    // D13: whatever has no field goes to the pending tray, where nothing reads it until an admin decides
    const tray: TExtra[] = [...preview.extras];
    const parsedSections = parseTemplate(md, perm);
    let queued = 0;
    const put = async (kind: string, name: string, reason: string, content: string, key: string | null, fit: unknown) => {
      const dup = await db.prepare("SELECT id FROM academy_plan_extras WHERE discovery_id = ? AND kind = ? AND name = ? AND content = ? AND status = 'pending'").bind(id, kind, name, content).first();
      if (dup) return;
      await db.prepare('INSERT INTO academy_plan_extras (id, discovery_id, kind, name, reason, content, section_key, status, fit, template_version, proposed_by, proposed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), id, kind, name.slice(0, 80), reason.slice(0, 200), content.slice(0, 20_000), key, 'pending', JSON.stringify(fit), templateVersion(perm), admin.email, now).run();
      queued++;
    };
    for (const e of tray) await put('extra', e.name, e.reason, e.content, null, fitReport(e));
    for (const s of perm) { const v = parsedSections.sections[s.key]; const text = Array.isArray(v) ? v.map(x => `- ${x}`).join('\n') : String(v || ''); if (text.trim()) await put('section', s.title, `Filled in the permanent section "${s.title}".`, text, s.key, { handled: `The template has a permanent section "${s.title}".`, unhandled: 'It is stored with the plan once an admin applies it.', options: [{ id: 'apply', label: 'Apply it', detail: 'Store it as this section of the plan.' }], suggested: 'apply', mapsTo: null }); }
    if (preview.worldFound && parsedSections.world) await put('world', 'World of the course', 'The filled copy describes the course\'s example companies, people and asking character.', JSON.stringify(parsedSections.world, null, 2), null, { handled: 'The video engine can use example companies, recurring people and the asking character.', unhandled: 'The plan has no world field yet, so this is kept here until it does.', options: [{ id: 'note', label: 'Keep it as a note', detail: 'It becomes a plan note (a proposal you approve).' }], suggested: 'note', mapsTo: 'World of the course' });
    await logAdminAction(db, admin.email, 'academy.template.submit', 'discovery', id, { proposal: 'id' in p ? p.id : null, extras: queued, changes: preview.changes.length }, request);
    return corsResponse({ applied: false, proposed: 'id' in p ? p.id : null, nothing: 'nothing' in p, trayItems: queued, note: 'nothing' in p ? 'The copy changes nothing in the plan.' : 'The changes wait in the plan\'s Changes tab for a person to approve them. The plan itself has not changed.', ...view }, 202);
  }
  return errorResponse('Unknown action', 400);
};

// @vitest-environment node
// The template endpoint on a real database: download blank or filled, preview without writing, submit as a proposal under the person's name, the pending tray and what an admin can do with it, permanent sections.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshDb } from './helpers/sqliteDb';

const ctx = vi.hoisted(() => ({ admin: null as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { onRequestGet, onRequestPost } from '../../functions/api/admin/academy/discovery-template';
import { devFindings } from '../../functions/api/admin/academy/_publishReady';
import { exampleDoc, renderTemplate } from '../../functions/api/admin/academy/_discoveryTemplate';

const PERSON = { role: 'admin', email: 'aditya@x.com', permissions: ['academy'] }, SUPER = { role: 'superadmin', email: 'satyam@x.com', permissions: ['academy'] }, SERVICE = { role: 'service', email: 'academy-runner', permissions: ['academy'] };
const { doc: EXAMPLE, world: WORLD } = exampleDoc();
let h: ReturnType<typeof freshDb>;
const call = async (fn: any, who: any, o: { url?: string; body?: unknown; headers?: Record<string, string> } = {}) => {
  ctx.admin = who; ctx.db = h.db;
  const r = await fn({ request: new Request(o.url || 'https://x.test/api', { method: o.body === undefined ? 'GET' : 'POST', headers: o.headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) }), env: {}, params: {} });
  const text = await r.text(); let body: any = null; try { body = JSON.parse(text); } catch { /* a file */ }
  return { status: r.status, text, body, headers: r.headers };
};
const planRow = () => h.sqlite.prepare("SELECT doc, version FROM academy_discovery WHERE id = 'D1'").get() as any;
const pending = () => h.sqlite.prepare("SELECT * FROM academy_plan_changes WHERE discovery_id = 'D1'").all() as any[];
const tray = () => h.sqlite.prepare("SELECT * FROM academy_plan_extras WHERE discovery_id = 'D1' ORDER BY proposed_at, name").all() as any[];
const fill = (edit: (md: string) => string, perm: any[] = []) => edit(renderTemplate(EXAMPLE, { perm, world: WORLD, title: 'Plan' }));

beforeEach(() => {
  h = freshDb();
  h.sqlite.prepare("INSERT INTO academy_discovery (id, title, status, doc, version, created_at) VALUES ('D1', 'Community garden', 'draft', ?, 1, 'now')").run(JSON.stringify(EXAMPLE));
});

describe('downloading the template (D3, D4, D7)', () => {
  it('a blank copy needs no plan: a markdown file with its version, the schema, the instructions and a worked example', async () => {
    const md = await call(onRequestGet, PERSON);
    expect(md.status).toBe(200); expect(md.headers.get('Content-Disposition')).toMatch(/course-plan-template-v1\.md/); expect(md.text).toMatch(/template-version: 1/); expect(md.text).toContain('## Modules');
    const schema = await call(onRequestGet, PERSON, { url: 'https://x.test/api?format=schema' });
    expect(schema.body['x-version']).toBe(1); expect(schema.body.properties.course.properties.level.enum).toContain('Expert');
    expect((await call(onRequestGet, PERSON, { url: 'https://x.test/api?format=instructions' })).text).toMatch(/How to fill in/);
    const ex = await call(onRequestGet, PERSON, { url: 'https://x.test/api?format=example' });
    expect(ex.text).toContain('Planning a community garden');
    const bundle = await call(onRequestGet, SERVICE, { url: 'https://x.test/api?format=bundle' });
    expect(bundle.body).toMatchObject({ version: 1, filledFromPlan: false }); expect(bundle.body.markdown).toContain('## Course'); expect(bundle.body.schema.title).toMatch(/course plan template/i); expect(bundle.body.example).toContain('Greenfield Co-op');
  });
  it('filled from a plan it is the same file, and brought straight back it shows no changes', async () => {
    const md = (await call(onRequestGet, PERSON, { url: 'https://x.test/api?id=D1' })).text;
    expect(md).toContain('Choosing a site'); expect(md).toContain('id: mod_example1');
    const r = await call(onRequestPost, PERSON, { body: { action: 'preview', id: 'D1', markdown: md } });
    expect(r.body).toMatchObject({ applied: false, changes: [], invalid: [], missing: [], extras: [] });
    expect((await call(onRequestGet, PERSON, { url: 'https://x.test/api?id=NOPE' })).status).toBe(404);
  });
});

describe('previewing and submitting a filled copy (D5, D6, D10)', () => {
  const edited = () => fill(md => md.replace('Look at sun, water and access before you choose a plot.', 'Check sun, water and access, in that order.').replace('## Extra sections', '## Extra sections\n\n### Voice and style\nReason: The course should sound warm.\nWarm and plain, like a neighbour.\n\n### Sponsor logos\nReason: Show who paid for it.\nThree logos on the first page.\n'));
  it('a preview lists the changes and the extras with their fit and writes nothing', async () => {
    const r = await call(onRequestPost, PERSON, { body: { action: 'preview', id: 'D1', markdown: edited() } });
    expect(r.body.changes).toHaveLength(1); expect(r.body.extras.map((e: any) => e.name)).toEqual(['Voice and style', 'Sponsor logos']);
    expect(r.body.extras[0].fit).toMatchObject({ mapsTo: 'Course > Tone', suggested: 'map' }); expect(r.body.extras[1].fit.mapsTo).toBeNull(); expect(r.body.worldFound).toBe(true);
    expect(pending()).toHaveLength(0); expect(tray()).toHaveLength(0); expect(planRow().version).toBe(1);
  });
  it('a submit becomes a proposal under the signed-in person\'s name; the plan does not change; extras wait in the tray', async () => {
    const r = await call(onRequestPost, PERSON, { body: { action: 'submit', id: 'D1', version: 1, markdown: edited(), reason: 'From the client\'s AI' } });
    expect(r.status).toBe(202); expect(r.body.proposed).toBeTruthy(); expect(r.body.trayItems).toBe(3);                 // two extras and the world
    expect(JSON.parse(planRow().doc).modules[0].lessons[0].summary).toBe('Look at sun, water and access before you choose a plot.'); expect(planRow().version).toBe(1);
    expect(pending()).toHaveLength(1); expect(pending()[0]).toMatchObject({ status: 'pending', source: 'import', proposed_by: 'aditya@x.com', why: 'From the client\'s AI' });
    expect(tray().map(t => [t.kind, t.status, t.proposed_by])).toEqual(expect.arrayContaining([['extra', 'pending', 'aditya@x.com'], ['world', 'pending', 'aditya@x.com']]));
    const again = await call(onRequestPost, PERSON, { body: { action: 'submit', id: 'D1', version: 1, markdown: edited() } });
    expect(tray()).toHaveLength(3);                                                                                    // the same extras are not stacked twice
    expect(again.body.proposed).toBe(r.body.proposed);
  });
  it('a stale plan version is refused, and so is a newer or unknown template version', async () => {
    expect((await call(onRequestPost, PERSON, { body: { action: 'submit', id: 'D1', version: 7, markdown: edited() } })).status).toBe(409);
    const newer = await call(onRequestPost, PERSON, { body: { action: 'submit', id: 'D1', version: 1, markdown: edited().replace('template-version: 1', 'template-version: 5') } });
    expect(newer.status).toBe(422); expect(newer.body.error).toMatch(/Download the current template/); expect(pending()).toHaveLength(0);
  });
  it('through the connector the copy is recorded under the person it acts as, as an outside AI\'s proposal', async () => {
    const r = await call(onRequestPost, PERSON, { headers: { 'X-Acting-As': 'aditya@x.com' }, body: { action: 'submit', id: 'D1', markdown: edited() } });
    expect(r.status).toBe(202); expect(pending()[0]).toMatchObject({ source: 'mcp', proposed_by: 'aditya@x.com' });
    const svc = await call(onRequestPost, SERVICE, { body: { action: 'submit', id: 'D1', markdown: edited().replace('in that order', 'in this order') } });
    expect(svc.status).toBe(202); expect(pending().find(p => p.proposed_by === 'academy-runner')).toMatchObject({ source: 'mcp' });
  });
});

describe('the pending tray (D13, D14)', () => {
  const submit = async () => { await call(onRequestPost, PERSON, { body: { action: 'submit', id: 'D1', version: 1, markdown: fill(md => md.replace('## Extra sections', '## Extra sections\n\n### Voice and style\nReason: Warm.\nWarm and plain.\n\n### Reading list\nReason: More to read.\nhttps://example.com/reading\n\n### Sponsor logos\nReason: Show who paid.\nThree logos.\n')) } }); return tray(); };
  it('lists each pending item with its fit report, and publishing warns while any wait', async () => {
    await submit();
    const t = await call(onRequestGet, PERSON, { url: 'https://x.test/api?tray=1&id=D1' });
    expect(t.body.extras.filter((e: any) => e.status === 'pending')).toHaveLength(4);
    expect(t.body.extras.find((e: any) => e.name === 'Reading list').fit.suggested).toBe('link');
    const f = devFindings({ lessons: [], modules: [], assetsMissing: [], assetsStale: [], pendingChanges: 0, pendingExtras: 3 });
    expect(f.find(x => x.id === 'dev-extras')).toMatchObject({ level: 'warn' }); expect(f.find(x => x.id === 'dev-extras')!.text).toMatch(/3 extra template sections/);
    expect(devFindings({ lessons: [], modules: [], assetsMissing: [], assetsStale: [], pendingChanges: 0, pendingExtras: 0 }).some(x => x.id === 'dev-extras')).toBe(false);
  });
  it('an admin maps one to a field, keeps one as a note, keeps an address as a link: each becomes a proposal, the decision is kept and logged (T10)', async () => {
    await submit();
    const id = (name: string) => tray().find(t => t.name === name).id;
    const map = await call(onRequestPost, PERSON, { body: { action: 'decide', extraId: id('Voice and style'), option: 'map' } });
    expect(map.body.decision).toMatchObject({ option: 'map', field: 'Course > Tone' }); expect(map.body.decision.proposal).toBeTruthy();
    const note = await call(onRequestPost, PERSON, { body: { action: 'decide', extraId: id('Sponsor logos'), option: 'note' } });
    expect(note.body.status).toBe('note');
    expect((await call(onRequestPost, PERSON, { body: { action: 'decide', extraId: id('Reading list'), option: 'link' } })).body.status).toBe('link');
    expect((await call(onRequestPost, PERSON, { body: { action: 'decide', extraId: id('Sponsor logos'), option: 'note' } })).status).toBe(409);       // already decided
    expect(JSON.parse(planRow().doc).brief.tone).toBe('Friendly, plain and practical');                                  // still unchanged: the proposals wait
    const proposals = pending().filter(p => /Extra section/.test(p.why));
    expect(proposals).toHaveLength(3); expect(proposals.every(p => p.proposed_by === 'aditya@x.com')).toBe(true);
    const logged = h.sqlite.prepare("SELECT summary FROM academy_plan_log WHERE discovery_id = 'D1' AND summary LIKE 'Extra section%'").all() as any[];
    const text = logged.map(l => l.summary).join(' | ');
    for (const part of [/was added to Course > Tone/, /kept as a note/, /kept as a link/]) expect(text).toMatch(part);
    expect(tray().filter(t => t.status === 'pending').map(t => t.name)).toEqual(['World of the course']);
  });
  it('text cannot be kept as a link, a world cannot be added to a field the plan does not have, and an AI cannot decide', async () => {
    await submit();
    const id = (name: string) => tray().find(t => t.name === name).id;
    expect((await call(onRequestPost, PERSON, { body: { action: 'decide', extraId: id('Sponsor logos'), option: 'link' } })).status).toBe(400);
    expect((await call(onRequestPost, PERSON, { body: { action: 'decide', extraId: id('World of the course'), option: 'map' } })).status).toBe(409);
    expect((await call(onRequestPost, SERVICE, { body: { action: 'decide', extraId: id('Sponsor logos'), option: 'note' } })).status).toBe(403);
    expect((await call(onRequestPost, PERSON, { headers: { 'X-Acting-As': 'aditya@x.com' }, body: { action: 'decide', extraId: id('Sponsor logos'), option: 'note' } })).status).toBe(403);
    expect((await call(onRequestPost, PERSON, { body: { action: 'decide', extraId: id('Sponsor logos'), option: 'dismiss' } })).body.status).toBe('dismissed');
  });
});

describe('permanent sections and versions (D11)', () => {
  it('only a superadmin adds one; it raises the version; older copies still import and the new one is empty; its content is applied from the tray', async () => {
    expect((await call(onRequestPost, PERSON, { body: { action: 'add-section', title: 'Accessibility needs' } })).status).toBe(403);
    expect((await call(onRequestPost, SUPER, { body: { action: 'add-section', title: 'ab' } })).status).toBe(400);
    expect((await call(onRequestPost, SUPER, { body: { action: 'add-section', title: 'Glossary' } })).status).toBe(409);
    const add = await call(onRequestPost, SUPER, { body: { action: 'add-section', title: 'Accessibility needs', help: 'What learners need to take part.' } });
    expect(add.status).toBe(201); expect(add.body.version).toBe(2);
    expect((await call(onRequestGet, PERSON)).text).toMatch(/## Accessibility needs/); expect((await call(onRequestGet, PERSON, { url: 'https://x.test/api?format=schema' })).body['x-version']).toBe(2);
    const old = await call(onRequestPost, PERSON, { body: { action: 'preview', id: 'D1', markdown: renderTemplate(EXAMPLE, { perm: [] }) } });
    expect(old.body.version.note).toMatch(/older version/); expect(old.body.changes).toEqual([]);
    const perm = [{ key: 'accessibility-needs', title: 'Accessibility needs', help: '', kind: 'text' as const }];
    const sub = await call(onRequestPost, PERSON, { body: { action: 'submit', id: 'D1', markdown: renderTemplate(EXAMPLE, { perm, values: { 'accessibility-needs': 'Step-free access.' } }) } });
    expect(sub.body.trayItems).toBe(1);
    const item = tray()[0]; expect(item).toMatchObject({ kind: 'section', section_key: 'accessibility-needs', status: 'pending' });
    expect((await call(onRequestPost, PERSON, { body: { action: 'decide', extraId: item.id, option: 'apply' } })).body.status).toBe('applied');
    expect((await call(onRequestGet, PERSON, { url: 'https://x.test/api?id=D1' })).text).toContain('Step-free access.');           // the plan's export carries it
  });
  it('an extra section can become a permanent section, which raises the version', async () => {
    await call(onRequestPost, PERSON, { body: { action: 'submit', id: 'D1', markdown: fill(md => md.replace('## Extra sections', '## Extra sections\n\n### Local rules\nReason: Councils differ.\nCheck the council page.\n')) } });
    const x = tray().find(t => t.name === 'Local rules');
    expect((await call(onRequestPost, PERSON, { body: { action: 'decide', extraId: x.id, option: 'section' } })).status).toBe(403);
    expect((await call(onRequestPost, SUPER, { body: { action: 'decide', extraId: x.id, option: 'section' } })).body.status).toBe('section');
    expect((await call(onRequestGet, PERSON, { url: 'https://x.test/api?format=schema' })).body['x-version']).toBe(2);
    expect((await call(onRequestGet, PERSON, { url: 'https://x.test/api?id=D1' })).text).toContain('## Local rules');
  });
});

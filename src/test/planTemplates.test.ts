// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshDb } from './helpers/sqliteDb';
import { emptyDoc, newModule, newLesson } from '../../functions/api/admin/academy/_discovery';
import { builtIn, skeletonOf, startFrom } from '../../functions/api/admin/academy/_planTemplates';

const ctx = vi.hoisted(() => ({ admin: null as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { onRequestGet, onRequestPost } from '../../functions/api/admin/academy/plan-templates';

function plan() {
  const d = emptyDoc();
  d.brief = { ...d.brief, topic: 'Icertis for legal ops', level: 'Beginner', tone: 'Calm', audience: 'Legal ops' };
  d.requirements = { must: ['Real screens'], avoid: ['Pricing'], examples: ['The Acme MSA'], facts: ['Icertis 2025 release'] };
  d.glossary = [{ term: 'CLM', definition: 'Contract lifecycle management' }];
  d.modules = [{ ...newModule('Setup'), moduleId: 'M1', description: 'Getting going', objectives: ['Log in'], wantQuiz: true,
    lessons: [{ ...newLesson('First login'), lessonId: 'L1', summary: 'How Icertis signs you in', keyPoints: ['SSO', 'MFA'], objectives: ['Sign in'], example: 'Acme', wantVideo: false }] }];
  return d;
}

describe('course templates (ST10)', () => {
  it('keeps the structure and house rules, and drops what only fits one course', () => {
    const src = plan(), s = skeletonOf(src);
    expect(s.brief).toMatchObject({ level: 'Beginner', tone: 'Calm', audience: 'Legal ops', topic: '' });
    expect(s.requirements).toEqual({ must: ['Real screens'], avoid: ['Pricing'], examples: [], facts: [] });
    expect(s.glossary.map(g => g.term)).toEqual(['CLM']);
    const m = s.modules[0], l = m.lessons[0];
    expect(m).toMatchObject({ title: 'Setup', description: 'Getting going', objectives: ['Log in'], wantQuiz: true });
    expect(m.id).not.toBe(src.modules[0].id);
    expect(m.moduleId).toBeFalsy();
    expect(l).toMatchObject({ title: 'First login', summary: '', keyPoints: [], objectives: [], wantVideo: false });
    expect(l.lessonId).toBeFalsy();
  });
  it('gives two plans from one template different ids, and sets the topic', () => {
    const a = startFrom(builtIn()[0], ' DocuSign  CLM '), b = startFrom(builtIn()[0], 'Icertis');
    expect(a.brief.topic).toBe('DocuSign CLM');
    expect(a.modules[0].id).not.toBe(b.modules[0].id);
    expect(a.modules[0].lessons[0].id).not.toBe(b.modules[0].lessons[0].id);
    for (const t of builtIn()) expect(t.id.startsWith('builtin-') && t.doc.modules.length > 0).toBe(true);
  });
});

let h: ReturnType<typeof freshDb>;
const get = async (qs = '') => { const r = await onRequestGet({ request: new Request(`https://x.test/api${qs}`), env: {}, params: {}, waitUntil: () => {} } as any); return { status: r.status, body: await r.json() as any }; };
const post = async (body: any) => { const r = await onRequestPost({ request: new Request('https://x.test/api', { method: 'POST', body: JSON.stringify(body) }), env: {}, params: {}, waitUntil: () => {} } as any); return { status: r.status, body: await r.json() as any }; };

describe('plan templates endpoint', () => {
  beforeEach(() => {
    h = freshDb(); ctx.db = h.db; ctx.admin = { role: 'admin', email: 'aditya@x.com', permissions: ['academy'] };
    h.sqlite.prepare("INSERT INTO academy_discovery (id, title, status, doc, version, created_at, updated_at) VALUES ('D1', 'Icertis', 'draft', ?, 3, 'now', 'now')").run(JSON.stringify(plan()));
  });
  it('saves a plan as a template, starts a new plan from it and logs where it came from', async () => {
    expect((await get()).body.templates.length).toBe(builtIn().length);
    const saved = await post({ action: 'save', discoveryId: 'D1', name: 'Vendor tool, our way', description: 'For each vendor' });
    expect(saved.status).toBe(201);
    const list = (await get()).body.templates;
    expect(list.find((t: any) => t.id === saved.body.id)).toMatchObject({ name: 'Vendor tool, our way', builtIn: false, modules: 1, lessons: 1, outline: ['Setup'] });
    const one = (await get(`?id=${saved.body.id}`)).body;
    expect(JSON.stringify(one.doc)).not.toContain('Acme');
    const started = await post({ action: 'start', templateId: saved.body.id, title: 'DocuSign CLM' });
    expect(started.status).toBe(201);
    const row = h.sqlite.prepare('SELECT title, status, doc, version FROM academy_discovery WHERE id = ?').get(started.body.id) as any;
    expect(row).toMatchObject({ title: 'DocuSign CLM', status: 'draft', version: 1 });
    expect(JSON.parse(row.doc).brief.topic).toBe('DocuSign CLM');
    expect(JSON.parse(row.doc).modules[0].lessons[0].title).toBe('First login');
    expect(h.sqlite.prepare('SELECT kind, source FROM academy_plan_log WHERE discovery_id = ?').get(started.body.id)).toEqual({ kind: 'created', source: 'template' });
  });
  it('starts from a built-in template, and only lets the maker or a superadmin delete a saved one', async () => {
    const s = await post({ action: 'start', templateId: 'builtin-refresher', title: '' });
    expect((h.sqlite.prepare('SELECT title FROM academy_discovery WHERE id = ?').get(s.body.id) as any).title).toBe('Short refresher');
    expect((await post({ action: 'delete', id: 'builtin-refresher' })).status).toBe(400);
    const saved = await post({ action: 'save', discoveryId: 'D1', name: 'Mine' });
    ctx.admin = { role: 'admin', email: 'someone@x.com', permissions: ['academy'] };
    expect((await post({ action: 'delete', id: saved.body.id })).status).toBe(403);
    ctx.admin = { role: 'superadmin', email: 'boss@x.com', permissions: ['academy'] };
    expect((await post({ action: 'delete', id: saved.body.id })).status).toBe(200);
    expect((await get()).body.templates.length).toBe(builtIn().length);
  });
  it('refuses a plan with no modules and a template with no name', async () => {
    h.sqlite.prepare("INSERT INTO academy_discovery (id, title, status, doc, version, created_at, updated_at) VALUES ('D2', 'Empty', 'draft', ?, 1, 'now', 'now')").run(JSON.stringify(emptyDoc()));
    expect((await post({ action: 'save', discoveryId: 'D2', name: 'x' })).status).toBe(400);
    expect((await post({ action: 'save', discoveryId: 'D1', name: '  ' })).status).toBe(400);
  });
});

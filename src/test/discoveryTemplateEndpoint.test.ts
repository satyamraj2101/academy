// @vitest-environment node
// The discovery template endpoint (D4 to D14) against a real database: a filled copy is checked, then kept as a proposal (never written into the plan),
// extras wait in the tray, a person decides them, and the connector can send but never decide.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshDb } from './helpers/sqliteDb';

const ctx = vi.hoisted(() => ({ admin: null as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { onRequestGet, onRequestPost } from '../../functions/api/admin/academy/discovery-template';
import { emptyDoc, newLesson, newModule } from '../../functions/api/admin/academy/_discovery';
import { devFindings } from '../../functions/api/admin/academy/_publishReady';

const PERSON = { role: 'admin', email: 'aditya@x.com', permissions: ['academy'] };
const SERVICE = { role: 'service', email: 'academy-runner', permissions: ['academy'] };
let h: ReturnType<typeof freshDb>;

function seedDoc() {
  const d = emptyDoc();
  d.brief = { topic: 'Contract redlining', audience: 'In-house counsel new to CLM', level: 'Beginner', goal: 'Negotiate the riskiest clauses well', duration: '4 weeks', tone: '' };
  d.modules = [{ ...newModule('Risk'), id: 'mod_a', lessons: [{ ...newLesson('Indemnity'), id: 'les_1', summary: 'Teaches indemnity.', objectives: ['Spot a one-sided indemnity'], keyPoints: ['Scope'] }] }];
  return d;
}
const planDoc = () => JSON.parse((h.sqlite.prepare("SELECT doc FROM academy_discovery WHERE id = 'D1'").get() as any).doc);
const pending = () => h.sqlite.prepare("SELECT * FROM academy_plan_changes WHERE discovery_id = 'D1' AND status = 'pending'").all() as any[];
const extras = () => h.sqlite.prepare("SELECT * FROM academy_discovery_extras WHERE discovery_id = 'D1'").all() as any[];

beforeEach(() => {
  h = freshDb();
  h.sqlite.prepare("INSERT INTO academy_discovery (id, title, status, doc, version, created_at) VALUES ('D1', 'Redlining', 'draft', ?, 3, 'now')").run(JSON.stringify(seedDoc()));
  ctx.admin = PERSON; ctx.db = h.db;
});

const get = async (qs: string, who = PERSON) => { ctx.admin = who; const r = await onRequestGet({ request: new Request(`https://x.test/api?${qs}`), env: {}, params: {}, waitUntil: () => {} } as any); return { status: r.status, type: r.headers.get('Content-Type') || '', text: await r.text() }; };
const post = async (body: any, who: any = PERSON, headers: Record<string, string> = {}) => {
  ctx.admin = who;
  const r = await onRequestPost({ request: new Request('https://x.test/api', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }), env: {}, params: {}, waitUntil: () => {} } as any);
  return { status: r.status, body: await r.json() as any };
};
const filled = async () => JSON.parse((await get('kind=filled&id=D1&format=json')).text).markdown as string;

describe('discovery template endpoint', () => {
  it('serves the schema, a blank copy and a filled copy (D1 to D4)', async () => {
    const s = JSON.parse((await get('kind=schema')).text);
    expect(s.version).toBe(1);
    const blank = await get('kind=blank');
    expect(blank.type).toMatch(/markdown/);
    expect(blank.text).toContain('How to fill this in');
    const md = await filled();
    expect(md).toContain('id: les_1');
    expect(md).toContain('Plan version: 3');
  });

  it('an unchanged copy shows no changes (D7), a changed one becomes a proposal and the plan stays (D5, D6)', async () => {
    const md = await filled();
    const same = await post({ action: 'preview', id: 'D1', markdown: md });
    expect(same.body.changes).toEqual([]);
    const changed = md.replace('Teaches indemnity.', 'Teaches indemnity from the buyer side.');
    const pv = await post({ action: 'preview', id: 'D1', markdown: changed });
    expect(pv.body.changes).toHaveLength(1);
    const sub = await post({ action: 'submit', id: 'D1', markdown: changed, version: 3 });
    expect(sub.status).toBe(200);
    expect(sub.body.proposed).toBeTruthy();
    expect(planDoc().modules[0].lessons[0].summary).toBe('Teaches indemnity.');
    expect(pending()[0]).toMatchObject({ source: 'template', proposed_by: 'aditya@x.com' });
    expect((await post({ action: 'submit', id: 'D1', markdown: changed, version: 2 })).status).toBe(409);
  });

  it('refuses a newer version (D8)', async () => {
    const r = await post({ action: 'preview', id: 'D1', markdown: (await filled()).replace('Template version: 1', 'Template version: 5') });
    expect(r.status).toBe(422);
    expect(r.body.error).toMatch(/newer/);
  });

  it('the connector sends under the creator\'s name and waits (D10), but cannot decide extras or add sections', async () => {
    const md = (await filled()).replace('Teaches indemnity.', 'Teaches indemnity, both sides.') + '\n### Extra: Key terms\nReason: learners mix them up\n- Redline: a marked-up draft\n';
    const r = await post({ action: 'submit', id: 'D1', markdown: md }, PERSON, { 'X-Acting-As': 'aditya@x.com' });
    expect(r.status).toBe(202);
    expect(r.body.waiting_for_approval).toBe(true);
    expect(pending()[0]).toMatchObject({ source: 'template', proposed_by: 'aditya@x.com' });
    expect(extras()).toHaveLength(1);
    // the same extra is not stacked twice
    await post({ action: 'submit', id: 'D1', markdown: md }, SERVICE);
    expect(extras()).toHaveLength(1);
    const x = extras()[0];
    expect((await post({ action: 'decide_extra', extraId: x.id, choice: 'note' }, SERVICE)).status).toBe(403);
    expect((await post({ action: 'add_section', title: 'Rubric' }, SERVICE)).status).toBe(403);
  });

  it('a person decides an extra: it becomes a proposal and the choice is kept in the history (D13, D14)', async () => {
    const md = (await filled()) + '\n### Extra: Key terms\nReason: learners mix them up\n- Redline: a marked-up draft\n';
    await post({ action: 'submit', id: 'D1', markdown: md });
    const tray = JSON.parse((await get('kind=extras&id=D1')).text);
    expect(tray.extras[0].fit.field).toBe('glossary');
    const d = await post({ action: 'decide_extra', extraId: tray.extras[0].id, choice: 'map', field: 'glossary' });
    expect(d.status).toBe(200);
    expect(d.body.proposed).toBeTruthy();
    expect(pending().find(p => p.source === 'extra')).toBeTruthy();
    expect(planDoc().glossary).toEqual([]);
    expect(extras()[0]).toMatchObject({ status: 'decided', decided_by: 'aditya@x.com' });
    const log = h.sqlite.prepare("SELECT * FROM academy_plan_log WHERE discovery_id = 'D1' AND source = 'extra'").all() as any[];
    expect(log.length).toBe(1);
    expect((await post({ action: 'decide_extra', extraId: tray.extras[0].id, choice: 'note' })).status).toBe(409);
  });

  it('adding a permanent section raises the version, and older copies still import (D11)', async () => {
    const old = await filled();
    const a = await post({ action: 'add_section', title: 'Grading rubric', help: 'How it is graded' });
    expect(a.body).toMatchObject({ key: 'grading_rubric', version: 2 });
    const pv = await post({ action: 'preview', id: 'D1', markdown: old });
    expect(pv.status).toBe(200);
    expect(pv.body.notes[0]).toMatch(/version 1/);
    expect(pv.body.changes).toEqual([]);
    const now = await filled();
    expect(now).toContain('## Section: Grading rubric');
    const sub = await post({ action: 'preview', id: 'D1', markdown: now.replace(/(key: grading_rubric\n)\n?/, '$1\nPass at 80 percent\n') });
    expect(sub.body.changes.map((c: any) => c.area)).toEqual(['custom']);
  });

  it('pending extras warn at the publish ready check (D13)', () => {
    const f = devFindings({ lessons: [], modules: [], assetsMissing: [], assetsStale: [], pendingChanges: 0, pendingExtras: 2 });
    expect(f).toEqual([expect.objectContaining({ id: 'dev-extras', level: 'warn' })]);
  });
});

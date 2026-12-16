// @vitest-environment node
// T8 for outside AIs: a plan write made with a service key (or as a person through the connector gateway) is never applied. It is checked and kept as a proposal that waits for a
// person in the Changes tab; the plan, its version and its title stay as they are until then. A service key can never approve. Real endpoints, real database.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import JSZip from 'jszip';
import { freshDb } from './helpers/sqliteDb';

const ctx = vi.hoisted(() => ({ admin: null as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { onRequestPut, onRequestPost as discoveryPost } from '../../functions/api/admin/academy/discovery';
import { onRequestGet as zipGet, onRequestPost as zipPost } from '../../functions/api/admin/academy/discovery-zip';
import { onRequestPost as changesPost, onRequestGet as changesGet } from '../../functions/api/admin/academy/plan-changes';
import { onRequestPost as restructure } from '../../functions/api/admin/academy/lesson-restructure';
import { emptyDoc, newLesson, newModule } from '../../functions/api/admin/academy/_discovery';

const SERVICE = { role: 'service', email: 'academy-runner', permissions: ['academy'] };
const PERSON = { role: 'admin', email: 'aditya@x.com', permissions: ['academy'] };
const AS_PERSON = { 'X-Acting-As': 'aditya@x.com' };
let h: ReturnType<typeof freshDb>;

function seedDoc() {
  const d = emptyDoc();
  d.brief = { topic: 'Contract redlining', audience: 'In-house counsel new to CLM', level: 'Beginner', goal: 'Negotiate the riskiest clauses well', duration: '4 weeks', tone: '' };
  d.modules = [{ ...newModule('Risk'), id: 'mod_a', moduleId: 'M1', lessons: [
    { ...newLesson('Indemnity'), id: 'les_1', lessonId: 'L1', summary: 'Teaches indemnity.' },
    { ...newLesson('Liability'), id: 'les_2', lessonId: 'L2', summary: 'Teaches liability caps.' },
  ] }];
  return d;
}
const rowOf = () => h.sqlite.prepare("SELECT doc, title, version FROM academy_discovery WHERE id = 'D1'").get() as any;
const planDoc = () => JSON.parse(rowOf().doc);
const pending = () => h.sqlite.prepare("SELECT * FROM academy_plan_changes WHERE discovery_id = 'D1' ORDER BY proposed_at").all() as any[];

beforeEach(() => {
  h = freshDb();
  h.sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, category, created_at, updated_at) VALUES ('C1', 'Course', 'd', 'Beginner', '1w', 'CLM', 'n', 'n');
    INSERT INTO academy_modules (id, course_id, title, sort_order) VALUES ('M1', 'C1', 'Risk', 1);
    INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order) VALUES ('L1', 'M1', 'Indemnity', 'blocks', 1), ('L2', 'M1', 'Liability', 'blocks', 2);`);
  h.sqlite.prepare("INSERT INTO academy_discovery (id, title, status, doc, version, course_id, created_at) VALUES ('D1', 'Course plan', 'converted', ?, 1, 'C1', 'now')").run(JSON.stringify(seedDoc()));
  ctx.admin = PERSON; ctx.db = h.db;
});

const put = async (who: any, body: any, headers: Record<string, string> = {}) => {
  ctx.admin = who;
  const r = await onRequestPut({ request: new Request('https://x.test/api', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }), env: {}, params: {}, waitUntil: () => {} } as any);
  return { status: r.status, body: await r.json() as any };
};
const edited = (fn: (d: ReturnType<typeof seedDoc>) => void) => { const d = seedDoc(); fn(d); return d; };

describe('PUT /discovery (update_plan, edit_plan_outline, apply_plan_draft)', () => {
  it('a service key\'s edit becomes a proposal with its name and reason; the plan, version and title do not change', async () => {
    const doc = edited(d => { d.modules[0].lessons[0].summary = 'Teaches indemnity from the buyer\'s side.'; });
    const r = await put(SERVICE, { id: 'D1', version: 1, doc, title: 'A new title', reason: 'The client case changed' });
    expect(r.status).toBe(202);
    expect(r.body).toMatchObject({ nothing: false, version: 1, titleNotApplied: true });
    expect(r.body.proposed).toBeTruthy(); expect(r.body.note).toMatch(/waiting for a person/); expect(r.body.note).toMatch(/title/);
    expect(planDoc().modules[0].lessons[0].summary).toBe('Teaches indemnity.');
    expect(rowOf()).toMatchObject({ version: 1, title: 'Course plan' });
    const p = pending();
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ status: 'pending', source: 'mcp', proposed_by: 'academy-runner', why: 'The client case changed' });
  });

  it('the connector gateway (a person-less call with X-Acting-As) is held the same way, even though it carries a person\'s role', async () => {
    const doc = edited(d => { d.brief.goal = 'Negotiate the five riskiest clauses well'; });
    const r = await put(PERSON, { id: 'D1', version: 1, doc }, AS_PERSON);
    expect(r.status).toBe(202); expect(r.body.proposed).toBeTruthy();
    expect(planDoc().brief.goal).toBe('Negotiate the riskiest clauses well');
    expect(pending()[0]).toMatchObject({ source: 'mcp', proposed_by: 'aditya@x.com' });
  });

  it('a person editing in the app still saves directly, so the app is not slowed down', async () => {
    const doc = edited(d => { d.modules[0].lessons[0].summary = 'Edited by a person.'; });
    const r = await put(PERSON, { id: 'D1', version: 1, doc });
    expect(r.status).toBe(200); expect(r.body.version).toBe(2);
    expect(planDoc().modules[0].lessons[0].summary).toBe('Edited by a person.'); expect(pending()).toHaveLength(0);
  });

  it('the same edit twice is one proposal; an edit that changes nothing says so; a stale version is still refused', async () => {
    const doc = edited(d => { d.modules[0].lessons[0].summary = 'Again.'; });
    const a = await put(SERVICE, { id: 'D1', version: 1, doc }), b = await put(SERVICE, { id: 'D1', version: 1, doc });
    expect(b.body.proposed).toBe(a.body.proposed); expect(b.body.note).toMatch(/already waiting/); expect(pending()).toHaveLength(1);
    const none = await put(SERVICE, { id: 'D1', version: 1, doc: seedDoc() });
    expect(none.body).toMatchObject({ nothing: true, proposed: null });
    expect((await put(SERVICE, { id: 'D1', version: 7, doc })).status).toBe(409);
  });

  it('a service key can never approve or reject; a person approves, and only then does the plan change', async () => {
    const doc = edited(d => { d.modules[0].lessons[0].summary = 'Approved wording.'; });
    const { body } = await put(SERVICE, { id: 'D1', version: 1, doc });
    const decide = async (who: any, headers: Record<string, string> = {}) => { ctx.admin = who; const r = await changesPost({ request: new Request('https://x.test/api', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ action: 'approve', id: body.proposed }) }), env: {}, params: {} } as any); return r.status; };
    expect(await decide(SERVICE)).toBe(403);
    expect(await decide(PERSON, AS_PERSON)).toBe(403);
    expect(planDoc().modules[0].lessons[0].summary).toBe('Teaches indemnity.');
    expect(await decide(PERSON)).toBe(200);
    expect(planDoc().modules[0].lessons[0].summary).toBe('Approved wording.'); expect(rowOf().version).toBe(2);
  });
});

describe('the other ways in', () => {
  it('import_plan_zip with apply: the endpoint only proposes, for everyone, so the connector route is held too and the plan is untouched', async () => {
    ctx.admin = PERSON;
    const exp = await zipGet({ request: new Request('https://x.test/api?id=D1'), env: {}, params: {} } as any);
    expect(exp.status).toBe(200);
    const zip = await JSZip.loadAsync(await exp.arrayBuffer());
    const brief = Object.keys(zip.files).find(n => /brief/i.test(n) && !zip.files[n].dir)!;
    const text = await zip.files[brief].async('string');
    zip.file(brief, text.replace('Negotiate the riskiest clauses well', 'Negotiate the five riskiest clauses well'));
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const send = async (who: any, apply: boolean) => {
      ctx.admin = who;
      const form = new FormData(); form.append('id', 'D1'); form.append('file', new File([bytes], 'plan.zip', { type: 'application/zip' }));
      if (apply) { form.append('apply', '1'); form.append('version', '1'); }
      const r = await zipPost({ request: new Request('https://x.test/api', { method: 'POST', body: form }), env: {}, params: {} } as any);
      return { status: r.status, body: await r.json() as any };
    };
    const dry = await send(SERVICE, false);
    expect(dry.body.applied).toBe(false); expect(dry.body.changes.length).toBeGreaterThan(0);
    const applied = await send(SERVICE, true);
    expect(applied.body.applied).toBe(false); expect(applied.body.proposed).toBeTruthy();
    expect(planDoc().brief.goal).toBe('Negotiate the riskiest clauses well'); expect(rowOf().version).toBe(1);
    expect(pending()[0]).toMatchObject({ source: 'import', proposed_by: 'academy-runner' });
  });

  it('sync_plan pull from a service key is a proposal; the plan is untouched', async () => {
    h.sqlite.prepare("UPDATE academy_lessons SET title = 'Indemnity, in depth' WHERE id = 'L1'").run();
    ctx.admin = SERVICE;
    const r = await discoveryPost({ request: new Request('https://x.test/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'sync-course', id: 'D1', version: 1, direction: 'pull' }) }), env: {}, params: {}, waitUntil: () => {} } as any);
    const body = await r.json() as any;
    expect(body.proposed).toBeTruthy(); expect(planDoc().modules[0].lessons[0].title).toBe('Indemnity');
    expect(pending()[0]).toMatchObject({ source: 'sync-pull', proposed_by: 'academy-runner' });
  });

  it('merging lessons through the connector changes the course now, but the plan change waits for approval; a person merging in the app updates the plan at once', async () => {
    const merge = async (who: any, headers: Record<string, string> = {}) => {
      ctx.admin = who;
      const r = await restructure({ request: new Request('https://x.test/api', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ action: 'merge', courseId: 'C1', targetId: 'L1', lessonIds: ['L1', 'L2'], title: 'Indemnity and liability', accept_learner_progress_loss: true, confirm: true }) }), env: {}, params: {} } as any);
      return { status: r.status, body: await r.json() as any };
    };
    const r = await merge(SERVICE);
    expect(r.status).toBe(200);
    expect((h.sqlite.prepare('SELECT COUNT(*) AS n FROM academy_lessons').get() as any).n).toBe(1);        // the course changed
    expect(r.body.plan).toMatchObject({ proposed: expect.any(String) });
    expect(planDoc().modules[0].lessons).toHaveLength(2);                                                    // the plan did not
    expect(pending()[0]).toMatchObject({ source: 'mcp', proposed_by: 'academy-runner' });
  });

  it('merging by a person updates the plan at once, as before', async () => {
    ctx.admin = PERSON;
    const r = await restructure({ request: new Request('https://x.test/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'merge', courseId: 'C1', targetId: 'L1', lessonIds: ['L1', 'L2'], title: 'Indemnity and liability', accept_learner_progress_loss: true, confirm: true }) }), env: {}, params: {} } as any);
    expect(r.status).toBe(200); expect((await r.json() as any).plan).toBe(true);
    expect(planDoc().modules[0].lessons).toHaveLength(1); expect(pending()).toHaveLength(0);
  });
});

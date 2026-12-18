// @vitest-environment node
// The real plan-changes endpoint and discovery save, run against a real SQLite database built from the real migrations:
// a change waits, shows what it affects, is approved or rejected by a person, and every step is logged.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const ctx = vi.hoisted(() => ({ admin: { role: 'admin', email: 'aditya@x.com', permissions: ['academy'] } as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({
  ...(await orig<any>()),
  verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }),
  hasPermission: () => true,
  logAdminAction: async () => {},
}));
vi.mock('../../functions/api/admin/academy/_planDb', () => ({
  collectPlanFacts: async () => ({
    course: { id: 'C1', title: 't', description: '', level: '', duration: '' },
    modules: [{ id: 'M1', title: 'Risk', description: '', sort: 1, quizzes: 3, lessons: [{ id: 'L1', title: 'Indemnity', sort: 1, textChars: 900, review: 'reviewed', hasVideo: true, draft: 'published', assignments: 0 }] }],
  }),
}));

import { onRequestGet, onRequestPost } from '../../functions/api/admin/academy/plan-changes';
import { onRequestPut } from '../../functions/api/admin/academy/discovery';
import { emptyDoc, newLesson, newModule } from '../../functions/api/admin/academy/_discovery';

// D1-shaped wrapper over node:sqlite
function d1(sqlite: DatabaseSync) {
  const stmt = (sql: string, args: any[] = []) => ({
    bind: (...a: any[]) => stmt(sql, a),
    first: async () => (sqlite.prepare(sql).get(...args) as any) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...args) as any[] }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }),
  });
  return { prepare: (sql: string) => stmt(sql), batch: async (list: any[]) => Promise.all(list.map(s => s.run())) };
}

const req = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => new Request('https://x.test/api', { method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
const call = async (fn: any, r: Request) => { const res = await fn({ request: r, env: {} }); return { status: res.status, body: await res.json() as any }; };
const list = async () => (await call(onRequestGet, new Request('https://x.test/api?discoveryId=D1'))).body;

function seedDoc() {
  const d = emptyDoc();
  d.brief = { topic: 'Contract redlining', audience: 'In-house counsel new to CLM', level: 'Beginner', goal: 'Negotiate the riskiest clauses well', duration: '', tone: '' };
  d.modules = [{ ...newModule('Risk'), id: 'mod_a', moduleId: 'M1', lessons: [{ ...newLesson('Indemnity'), id: 'les_1', lessonId: 'L1', summary: 'Teaches indemnity.' }] }];
  return d;
}
const edited = (fn: (d: ReturnType<typeof seedDoc>) => void) => { const d = seedDoc(); fn(d); return d; };

let sqlite: DatabaseSync;
beforeEach(() => {
  sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync('migrations/0038_course_discovery.sql', 'utf8'));
  sqlite.exec(readFileSync('migrations/0044_plan_changes.sql', 'utf8'));
  sqlite.exec("CREATE TABLE academy_lessons (id TEXT PRIMARY KEY, title TEXT); INSERT INTO academy_lessons VALUES ('L1', 'Indemnity');");
  sqlite.prepare("INSERT INTO academy_discovery (id, title, status, doc, version, course_id, created_at) VALUES ('D1', 'Course', 'converted', ?, 1, 'C1', 'now')").run(JSON.stringify(seedDoc()));
  ctx.db = d1(sqlite); ctx.admin = { role: 'admin', email: 'aditya@x.com', permissions: ['academy'] };
});
const planDoc = () => JSON.parse((sqlite.prepare("SELECT doc FROM academy_discovery WHERE id = 'D1'").get() as any).doc);
const planVersion = () => (sqlite.prepare("SELECT version FROM academy_discovery WHERE id = 'D1'").get() as any).version as number;

describe('a proposed change', () => {
  it('waits: the plan is untouched, and the effects are listed', async () => {
    const after = edited(d => { d.modules[0].lessons[0].summary = 'Teaches indemnity differently.'; });
    const r = await call(onRequestPost, req({ action: 'propose', discoveryId: 'D1', source: 'mcp', doc: after, why: 'Client case changed' }));
    expect(r.status).toBe(201);
    expect(planDoc().modules[0].lessons[0].summary).toBe('Teaches indemnity.');
    const l = await list();
    expect(l.pending).toHaveLength(1);
    expect(l.pending[0].changes[0]).toMatchObject({ field: 'summary', before: 'Teaches indemnity.', after: 'Teaches indemnity differently.' });
    expect(l.pending[0].affects.totals).toMatchObject({ text: 1, scripts: 1, videos: 1 });
    expect(l.log[0]).toMatchObject({ kind: 'proposed', actor: 'aditya@x.com', reason: 'Client case changed' });
  });

  it('does not stack the same proposal twice, and says nothing when nothing differs', async () => {
    const after = edited(d => { d.brief.tone = 'Warm'; });
    await call(onRequestPost, req({ action: 'propose', discoveryId: 'D1', source: 'ai', doc: after }));
    const again = await call(onRequestPost, req({ action: 'propose', discoveryId: 'D1', source: 'ai', doc: after }));
    expect(again.body.existing).toBe(true);
    expect((await list()).pending).toHaveLength(1);
    expect((await call(onRequestPost, req({ action: 'propose', discoveryId: 'D1', source: 'ai', doc: seedDoc() }))).body.nothing).toBe(true);
  });
});

describe('approving', () => {
  it('writes the plan, bumps the version, logs who and why, and marks later work out of date', async () => {
    const after = edited(d => { d.modules[0].lessons[0].summary = 'Rewritten.'; d.brief.tone = 'Warm'; });
    const { body } = await call(onRequestPost, req({ action: 'propose', discoveryId: 'D1', source: 'sync-pull', doc: after }));
    const r = await call(onRequestPost, req({ action: 'approve', id: body.id, reason: 'Client case changed' }));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ applied: 2, staleMarked: 3 });                // text, script, video of L1
    expect(planDoc().modules[0].lessons[0].summary).toBe('Rewritten.');
    expect(planDoc().brief.tone).toBe('Warm');
    expect(planVersion()).toBe(2);
    const l = await list();
    expect(l.pending).toHaveLength(0);
    expect(l.decided[0]).toMatchObject({ status: 'approved', decidedBy: 'aditya@x.com', decisionReason: 'Client case changed' });
    expect(l.log[0]).toMatchObject({ kind: 'approved', reason: 'Client case changed', version: 2 });
    expect(l.stale.map((s: any) => s.kind).sort()).toEqual(['script', 'text', 'video']);
    // clearing one
    await call(onRequestPost, req({ action: 'clear-stale', id: l.stale[0].id }));
    expect((await list()).stale).toHaveLength(2);
  });

  it('can approve only some items (item by item)', async () => {
    const after = edited(d => { d.brief.tone = 'Warm'; d.brief.duration = '4 weeks'; });
    const { body } = await call(onRequestPost, req({ action: 'propose', discoveryId: 'D1', source: 'import', doc: after }));
    const toneId = (await list()).pending[0].changes.find((c: any) => c.field === 'tone').id;
    const r = await call(onRequestPost, req({ action: 'approve', id: body.id, accept: [toneId] }));
    expect(r.body.applied).toBe(1);
    expect(planDoc().brief).toMatchObject({ tone: 'Warm', duration: '' });
  });

  it('keeps edits made after the proposal, and reports the item that clashes', async () => {
    const after = edited(d => { d.modules[0].lessons[0].summary = 'Proposed.'; d.brief.tone = 'Warm'; });
    const { body } = await call(onRequestPost, req({ action: 'propose', discoveryId: 'D1', source: 'ai', doc: after }));
    // a person saves the same summary differently, and something unrelated, through the normal save
    const mine = edited(d => { d.modules[0].lessons[0].summary = 'My own words.'; d.brief.goal = 'Negotiate the riskiest clauses really well'; });
    const saved = await call(onRequestPut, req({ id: 'D1', version: 1, doc: mine }, {}, 'PUT'));
    expect(saved.status).toBe(200);
    const r = await call(onRequestPost, req({ action: 'approve', id: body.id }));
    expect(r.body.applied).toBe(1);
    expect(r.body.conflicts).toHaveLength(1);
    const doc = planDoc();
    expect(doc.modules[0].lessons[0].summary).toBe('My own words.');
    expect(doc.brief).toMatchObject({ tone: 'Warm', goal: 'Negotiate the riskiest clauses really well' });
  });

  it('cannot be approved twice', async () => {
    const { body } = await call(onRequestPost, req({ action: 'propose', discoveryId: 'D1', source: 'ai', doc: edited(d => { d.brief.tone = 'Warm'; }) }));
    await call(onRequestPost, req({ action: 'approve', id: body.id }));
    expect((await call(onRequestPost, req({ action: 'approve', id: body.id }))).status).toBe(409);
  });

  it('N2: a service key, or an AI acting as a person, may propose but never approve or reject', async () => {
    const { body } = await call(onRequestPost, req({ action: 'propose', discoveryId: 'D1', source: 'mcp', doc: edited(d => { d.brief.tone = 'Warm'; }) }, { 'X-Acting-As': 'aditya@x.com' }));
    expect((await call(onRequestPost, req({ action: 'approve', id: body.id }, { 'X-Acting-As': 'aditya@x.com' }))).status).toBe(403);
    ctx.admin = { role: 'service', email: 'svc', permissions: ['academy'] };
    expect((await call(onRequestPost, req({ action: 'reject', id: body.id }))).status).toBe(403);
    expect(planDoc().brief.tone).toBe('');
  });
});

describe('rejecting', () => {
  it('keeps the decision and recognises the same proposal when it comes back', async () => {
    const after = edited(d => { d.modules[0].lessons[0].title = 'Indemnity, short'; });
    const first = await call(onRequestPost, req({ action: 'propose', discoveryId: 'D1', source: 'sync-pull', doc: after }));
    const r = await call(onRequestPost, req({ action: 'reject', id: first.body.id, reason: 'Title is fine as it is' }));
    expect(r.status).toBe(200);
    expect(planDoc().modules[0].lessons[0].title).toBe('Indemnity');
    const again = await call(onRequestPost, req({ action: 'propose', discoveryId: 'D1', source: 'sync-pull', doc: after }));
    expect(again.body.rejectedBefore).toMatchObject({ by: 'aditya@x.com', reason: 'Title is fine as it is' });
    const l = await list();
    expect(l.log.map((e: any) => e.kind)).toContain('rejected');
  });
});

describe('direct edits are logged too', () => {
  it('one line that grows while the same person keeps editing', async () => {
    await call(onRequestPut, req({ id: 'D1', version: 1, doc: edited(d => { d.brief.tone = 'Warm'; }) }, {}, 'PUT'));
    await call(onRequestPut, req({ id: 'D1', version: 2, doc: edited(d => { d.brief.tone = 'Warm and plain'; d.brief.duration = '4 weeks'; }) }, {}, 'PUT'));
    const edits = (await list()).log.filter((e: any) => e.kind === 'edit');
    expect(edits).toHaveLength(1);
    expect(edits[0].detail.map((d: any) => d.label).sort()).toEqual(['Brief: duration', 'Brief: tone']);
    expect(edits[0].detail.find((d: any) => d.label === 'Brief: tone')).toMatchObject({ before: '(empty)', after: 'Warm and plain' });
  });
});

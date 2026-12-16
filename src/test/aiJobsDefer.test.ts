// A batch of 78 lesson scripts is 78 jobs. When the free AI limit runs out, the job being written waits for the reset, and so do the others of its kind (one
// move, not 78 claim-and-defer round trips); waiting is not a failed try; and a different kind of job is not touched. The real SQL runs on an in-memory SQLite.
import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';

const state = vi.hoisted(() => ({ db: null as any }));
vi.mock('../../functions/api/admin/middleware', () => ({
  verifyAdminRequest: async () => ({ context: { admin: { email: 'w@x.y', role: 'service' }, db: state.db } }),
  hasPermission: () => true, logAdminAction: async () => {}, corsOptionsResponse: () => new Response(),
  corsResponse: (b: unknown, status = 200) => new Response(JSON.stringify(b), { status }),
  errorResponse: (error: string, status: number) => new Response(JSON.stringify({ error }), { status }),
}));
import { onRequestPatch } from '../../functions/api/admin/academy/ai-jobs/[id]';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
function d1() {
  const sql = new DatabaseSync(':memory:');
  sql.exec('CREATE TABLE academy_ai_jobs (id TEXT PRIMARY KEY, type TEXT, status TEXT, run_after TEXT, locked_until TEXT, error TEXT, attempts INTEGER DEFAULT 0, progress TEXT, result TEXT, finished_at TEXT, payload TEXT, created_at TEXT)');
  const wrap = (q: string) => ({ bind: (...a: unknown[]) => ({
    run: async () => { const r = sql.prepare(q).run(...a); return { meta: { changes: Number(r.changes) } }; },
    first: async () => sql.prepare(q).get(...a) ?? null,
    all: async () => ({ results: sql.prepare(q).all(...a) }),
  }) });
  return { sql, db: { prepare: wrap } };
}
const patch = async (id: string, body: object) => {
  const r = await onRequestPatch({ request: new Request('http://x/ai-jobs/' + id, { method: 'PATCH', body: JSON.stringify(body) }), env: {}, params: { id } } as any);
  return { status: r.status, body: await r.json() as any };
};

describe('a quota wait for a batch of lesson scripts', () => {
  const reset = new Date(Date.now() + 5 * 3600_000).toISOString(), later = new Date(Date.now() + 30 * 3600_000).toISOString();
  const seed = () => {
    const h = d1(); state.db = h.db;
    const ins = h.sql.prepare("INSERT INTO academy_ai_jobs (id, type, status, run_after, attempts, created_at) VALUES (?, ?, ?, ?, ?, ?)");
    ins.run('j1', 'lesson_script_write', 'running', null, 2, '1');
    for (let i = 2; i <= 78; i++) ins.run(`j${i}`, 'lesson_script_write', 'queued', i === 3 ? later : null, 0, String(i));
    h.sql.prepare("UPDATE academy_ai_jobs SET progress = ? WHERE id = 'j5'").run(JSON.stringify({ step: 'Writing scene 4 of 9' }));
    ins.run('r1', 'lesson_video_render', 'queued', null, 0, '99');
    return h.sql;
  };

  it('moves every waiting script to the same reset, and counts the wait as no failed try', async () => {
    const sql = seed();
    const r = await patch('j1', { status: 'queued', runAfter: reset, progress: { step: 'waiting' } });
    expect(r.status).toBe(200);
    const j1 = sql.prepare("SELECT status, attempts, run_after FROM academy_ai_jobs WHERE id = 'j1'").get();
    expect(j1).toMatchObject({ status: 'queued', attempts: 1, run_after: reset });
    const waiting = sql.prepare("SELECT COUNT(*) AS n FROM academy_ai_jobs WHERE type = 'lesson_script_write' AND status = 'queued' AND run_after = ?").get(reset).n;
    expect(waiting).toBe(77);                                        // 78 scripts: all but j3, which already waits longer
    expect(sql.prepare("SELECT run_after FROM academy_ai_jobs WHERE id = 'j3'").get().run_after).toBe(later);
    expect(sql.prepare("SELECT run_after FROM academy_ai_jobs WHERE id = 'r1'").get().run_after).toBeNull();      // a render is not a script: untouched
    expect(JSON.parse(sql.prepare("SELECT progress FROM academy_ai_jobs WHERE id = 'j5'").get().progress).step).toBe('Writing scene 4 of 9');   // keeps its own text
    expect(JSON.parse(sql.prepare("SELECT progress FROM academy_ai_jobs WHERE id = 'j6'").get().progress).step).toMatch(/Waiting for the free AI limit/);
  });

  it('never goes below zero tries, and refuses a job that is not running or a time over 48 hours away', async () => {
    const sql = seed();
    sql.prepare("UPDATE academy_ai_jobs SET attempts = 0 WHERE id = 'j1'").run();
    await patch('j1', { status: 'queued', runAfter: reset });
    expect(sql.prepare("SELECT attempts FROM academy_ai_jobs WHERE id = 'j1'").get().attempts).toBe(0);
    expect((await patch('j1', { status: 'queued', runAfter: reset })).status).toBe(404);          // it is queued now, not running
    sql.prepare("UPDATE academy_ai_jobs SET status = 'running' WHERE id = 'j1'").run();
    expect((await patch('j1', { status: 'queued', runAfter: new Date(Date.now() + 72 * 3600_000).toISOString() })).status).toBe(400);
  });
});

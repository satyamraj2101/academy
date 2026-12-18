// A render whose runner died stays "running" with an expired lease. The half-hourly wake must count it as ready (it used to count only jobs waiting for the free AI
// limit, so a dead render sat for hours), and the next claim notes the lost try once. The real SQL runs on an in-memory SQLite.
import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';

const state = vi.hoisted(() => ({ db: null as any }));
vi.mock('../../functions/api/admin/middleware', () => ({
  verifyAdminRequest: async () => ({ context: { admin: { email: 'w@x.y', role: 'service' }, db: state.db } }),
  hasPermission: () => true, logAdminAction: async () => {}, corsOptionsResponse: () => new Response(),
  corsResponse: (b: unknown, status = 200) => new Response(JSON.stringify(b), { status }),
  errorResponse: (error: string, status: number) => new Response(JSON.stringify({ error }), { status }),
}));
vi.mock('../../functions/api/admin/academy/_engineSwitches', () => ({ isOn: async () => false, PAUSE_ALL: 'pause:all' }));
import { onRequestGet } from '../../functions/api/admin/academy/ai-jobs';
import { onRequestPost as claim } from '../../functions/api/admin/academy/ai-jobs/claim';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
function d1() {
  const sql = new DatabaseSync(':memory:');
  sql.exec('CREATE TABLE academy_ai_jobs (id TEXT PRIMARY KEY, type TEXT, status TEXT, run_after TEXT, locked_until TEXT, error TEXT, attempts INTEGER DEFAULT 0, progress TEXT, result TEXT, started_at TEXT, finished_at TEXT, payload TEXT, created_at TEXT, priority INTEGER NOT NULL DEFAULT 0); CREATE TABLE academy_engine_switches (key TEXT PRIMARY KEY, value TEXT);');
  const wrap = (q: string) => ({ bind: (...a: unknown[]) => ({
    run: async () => { const r = sql.prepare(q).run(...a); return { meta: { changes: Number(r.changes) } }; },
    first: async () => sql.prepare(q).get(...a) ?? null,
    all: async () => ({ results: sql.prepare(q).all(...a) }),
  }) });
  return { sql, db: { prepare: wrap } };
}
const due = async () => (await (await onRequestGet({ request: new Request('http://x/ai-jobs?due=1'), env: {}, params: {} } as any)).json() as any).due;
const claimJob = async () => (await (await claim({ request: new Request('http://x/c', { method: 'POST', body: '{}' }), env: {} } as any)).json() as any).job;
const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

describe('a job left running by a dead runner', () => {
  it('counts as ready for the wake while it has tries left, not once it is out of tries or its lease still holds', async () => {
    const h = d1(); state.db = h.db;
    const ins = h.sql.prepare("INSERT INTO academy_ai_jobs (id, type, status, locked_until, attempts, payload, created_at) VALUES (?, 'lesson_video_render', 'running', ?, ?, '{}', ?)");
    ins.run('alive', new Date(Date.now() + 3 * 60_000).toISOString(), 1, '1');
    expect(await due()).toBe(0);
    ins.run('dead', ago(10), 1, '2');
    expect(await due()).toBe(1);
    ins.run('spent', ago(10), 3, '3');
    expect(await due()).toBe(1);
  });
  it('is retaken and keeps one note of the lost try, however many workers ask first', async () => {
    const h = d1(); state.db = h.db;
    h.sql.prepare("INSERT INTO academy_ai_jobs (id, type, status, locked_until, attempts, payload, created_at) VALUES ('dead', 'lesson_video_render', 'running', ?, 1, '{\"account\":\"adiroy12266\"}', '1')").run(ago(10));
    expect(await claimJob()).toBeNull();                       // a worker of another workspace takes nothing, and notes the loss
    expect(await claimJob()).toBeNull();                       // asking again does not repeat the note
    const note = (h.sql.prepare("SELECT payload FROM academy_ai_jobs WHERE id = 'dead'").get() as any).payload;
    expect((JSON.parse(note).lostRunner.match(/try 1 lost/g) || []).length).toBe(1);
  });
});

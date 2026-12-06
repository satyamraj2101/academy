import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { kickAll, kickConfigs } from './_videoEdit';
import { PROVIDER_INFO, RENDER, accountCapacity, cleanSnapshot, daysToClear, lessonsLeft, parseQuotaKey, planBatch, renderCapacity, scriptCapacity, setupSteps, validateAccount, type AccountRow, type Provider } from './_aiEngine';

interface Env { DB?: D1Database; GEMINI_API_KEY?: string; AI?: unknown; [more: string]: unknown }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

export const CHECK_JOB = 'ai_engine_check';
const ID = /^[\w-]{1,80}$/;
const STALE_MINUTES = 15;
const day = (offset = 0) => new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10);
const isService = (a: { role: string }) => a.role === 'service' || a.role === 'superadmin';
const j = (s: string | null) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

// GET  /ai-engine                the whole console: accounts, what the worker reported, use per day, the queue, capacity, spend
// GET  /ai-engine?registry=1     (workers only) which accounts are switched off, and the daily caps, so a worker can obey them
// POST /ai-engine { action: 'save-account', ... }  |  { action: 'delete-account', id }  |  { action: 'check' }
// POST /ai-engine { action: 'report', snapshot }   (workers only) what a worker found when it looked at itself
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  const p = new URL(request.url).searchParams;

  if (p.get('registry') === '1') {
    if (!isService(admin)) return errorResponse('Forbidden — workers only', 403);
    const { results } = await db.prepare('SELECT provider, slot, enabled, daily_calls_cap FROM academy_ai_accounts').all();
    return corsResponse({ accounts: ((results || []) as any[]).map(r => ({ provider: r.provider, slot: r.slot, enabled: !!r.enabled, cap: r.daily_calls_cap })) });
  }
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);

  const [acc, snap, usage, quota, jobs, month, waitingBy] = await Promise.all([
    db.prepare('SELECT id, provider, slot, label, enabled, daily_calls_cap, notes, updated_by, updated_at, created_at FROM academy_ai_accounts ORDER BY provider, slot').all(),
    db.prepare('SELECT snapshot, reported_by, updated_at FROM academy_ai_engine_state WHERE id = 1').first() as Promise<any>,
    db.prepare('SELECT key, day, calls, tokens FROM academy_ai_usage_daily WHERE day >= ? ORDER BY day').bind(day(13)).all(),
    db.prepare('SELECT key, day, calls, tokens, cooldown_until, reason FROM academy_ai_quota WHERE day = ?').bind(day()).all(),
    db.prepare(`SELECT id, type, status, progress, error, attempts, created_by, created_at, started_at, finished_at FROM academy_ai_jobs ORDER BY created_at DESC LIMIT 40`).all(),
    db.prepare(`SELECT status, COUNT(*) AS n FROM academy_video_drafts WHERE created_at >= ? GROUP BY status`).bind(`${day().slice(0, 7)}-01`).all().catch(() => ({ results: [] })),
    db.prepare(`SELECT type, status, COUNT(*) AS n FROM academy_ai_jobs WHERE status IN ('queued', 'running') GROUP BY type, status`).all(),
  ]);

  const accounts = ((acc.results || []) as any[]).map(r => ({ id: r.id, provider: r.provider, slot: r.slot, label: r.label, enabled: !!r.enabled, cap: r.daily_calls_cap, notes: r.notes || '', updatedBy: r.updated_by, updatedAt: r.updated_at }));
  const snapshot = snap ? { ...cleanSnapshot(j(snap.snapshot)), updatedAt: snap.updated_at, reportedBy: snap.reported_by } : null;

  const probeOf = (provider: string, slot: number) => {
    const es = (snapshot?.entries || []).filter(e => e.provider === provider && e.slot === slot);
    if (!es.length) return null;
    return es.some(e => e.ok === false) ? false : es.some(e => e.ok === true) ? true : null;
  };
  const rows: AccountRow[] = accounts.map(a => ({ provider: a.provider as Provider, slot: a.slot, enabled: a.enabled, cap: a.cap, healthy: probeOf(a.provider, a.slot) }));
  const caps = scriptCapacity(rows);
  // what is left of today: each free account's own limit (or the team's lower cap) minus what the workers have already sent it
  const usedBy = (provider: string, slot: number) => ((quota.results || []) as any[]).filter(t => { const k = parseQuotaKey(t.key); return k && k.provider === provider && k.slot === slot; }).reduce((n, t) => n + t.calls, 0);
  const left = rows.filter(r => PROVIDER_INFO[r.provider].cost === 'free').map(r => {
    const full = accountCapacity(r);
    if (!full.lessonsPerDay || !Number.isFinite(full.lessonsPerDay)) return 0;
    const es = (snapshot?.entries || []).filter(x => x.provider === r.provider && x.slot === r.slot);
    const limit = Math.min(r.cap || Infinity, Math.max(0, ...es.map(x => x.limits?.rpd || 0)) || PROVIDER_INFO[r.provider].callsPerDay || Infinity);
    return Math.min(full.lessonsPerDay, lessonsLeft(Number.isFinite(limit) ? limit : 0, usedBy(r.provider, r.slot)));
  }).reduce((n, x) => n + x, 0);
  const waitingScripts = ((waitingBy.results || []) as any[]).filter(r => r.type === 'lesson_script_write').reduce((n, r) => n + r.n, 0);
  const workspaces = kickConfigs(env as any).length;
  const render = renderCapacity(workspaces, null);

  const usedByState: Record<string, number> = Object.fromEntries(((month.results || []) as any[]).map(r => [r.status, r.n]));
  const rendered = (usedByState.published || 0) + (usedByState.rendering || 0);
  const written = Object.values(usedByState).reduce((n, v) => n + v, 0);

  const pagesGemini = ['', '_2', '_3', '_4', '_5'].filter(s => !!env[`GEMINI_API_KEY${s}`]).length;
  const active = ((jobs.results || []) as any[]).filter(r => r.status === 'queued' || r.status === 'running');
  return corsResponse({
    accounts, snapshot,
    pages: { geminiKeys: pagesGemini, workersAi: !!env.AI, workers: workspaces },
    usage: ((usage.results || []) as any[]).map(r => ({ ...parseQuotaKey(r.key), key: r.key, day: r.day, calls: r.calls, tokens: r.tokens })),
    today: ((quota.results || []) as any[]).map(r => ({ key: r.key, calls: r.calls, tokens: r.tokens, cooldownUntil: r.cooldown_until, reason: r.reason })),
    jobs: ((jobs.results || []) as any[]).map(r => ({ ...r, progress: j(r.progress) })),
    queue: { waiting: active.filter(r => r.status === 'queued').length, running: active.filter(r => r.status === 'running').length },
    capacity: { scripts: caps, render, batchOf16: planBatch(16, caps.freeLessonsPerDay, render), leftToday: left, waitingScripts, daysToClear: daysToClear(waitingScripts, left, caps.freeLessonsPerDay) },
    spend: { month: day().slice(0, 7), scriptsWritten: written, videosRendered: rendered, estimatedUsd: Math.round(rendered * RENDER.usd * 100) / 100, perVideoUsd: RENDER.usd, note: 'An estimate: the number of videos rendered this month times the measured cost of one. The real balance is on the Modal dashboard.' },
  });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const now = new Date().toISOString();

  if (body?.action === 'report') {
    if (!isService(admin)) return errorResponse('Forbidden — workers only', 403);
    const snap = cleanSnapshot(body?.snapshot);
    if (!snap) return errorResponse('snapshot is required', 400);
    await db.prepare('INSERT INTO academy_ai_engine_state (id, snapshot, reported_by, updated_at) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET snapshot = excluded.snapshot, reported_by = excluded.reported_by, updated_at = excluded.updated_at')
      .bind(JSON.stringify(snap), snap.workerId || admin.email, now).run();
    return corsResponse({ ok: true });
  }

  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);

  if (body?.action === 'save-account') {
    const { results } = await db.prepare('SELECT id, provider, slot FROM academy_ai_accounts').all();
    const existing = ((results || []) as any[]);
    const v = validateAccount(body, existing.filter(e => e.id !== body?.id));
    if ('error' in v) return errorResponse(v.error, 400);
    const a = v.account, same = existing.find(e => e.provider === a.provider && e.slot === a.slot);
    if (body?.id && ID.test(body.id)) {
      const row = existing.find(e => e.id === body.id);
      if (!row) return errorResponse('Account not found', 404);
      if (same && same.id !== body.id) return errorResponse('That provider already has an account in this slot.', 409);
      await db.prepare('UPDATE academy_ai_accounts SET provider = ?, slot = ?, label = ?, enabled = ?, daily_calls_cap = ?, notes = ?, updated_by = ?, updated_at = ? WHERE id = ?').bind(a.provider, a.slot, a.label, a.enabled ? 1 : 0, a.cap, a.notes, admin.email, now, body.id).run();
      await logAdminAction(db, admin.email, 'academy.ai_account.update', 'ai_account', body.id, { provider: a.provider, slot: a.slot, enabled: a.enabled, cap: a.cap }, request);
      return corsResponse({ id: body.id, steps: setupSteps(a.provider, a.slot) });
    }
    if (same) return errorResponse('That provider already has an account in this slot. Edit it, or choose the next slot.', 409);
    const id = crypto.randomUUID();
    await db.prepare('INSERT INTO academy_ai_accounts (id, provider, slot, label, enabled, daily_calls_cap, notes, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, a.provider, a.slot, a.label, a.enabled ? 1 : 0, a.cap, a.notes, admin.email, now, admin.email, now).run();
    await logAdminAction(db, admin.email, 'academy.ai_account.create', 'ai_account', id, { provider: a.provider, slot: a.slot }, request);
    return corsResponse({ id, steps: setupSteps(a.provider, a.slot) }, 201);
  }

  if (body?.action === 'delete-account') {
    const id = typeof body?.id === 'string' && ID.test(body.id) ? body.id : '';
    const row = id ? await db.prepare('SELECT provider, slot FROM academy_ai_accounts WHERE id = ?').bind(id).first() as any : null;
    if (!row) return errorResponse('Account not found', 404);
    await db.prepare('DELETE FROM academy_ai_accounts WHERE id = ?').bind(id).run();
    await logAdminAction(db, admin.email, 'academy.ai_account.delete', 'ai_account', id, row, request);
    return corsResponse({ ok: true, note: 'This only removes the entry here. The key stays on the worker until you remove it from its secret.' });
  }

  if (body?.action === 'check') {
    const active = await db.prepare("SELECT id, created_at FROM academy_ai_jobs WHERE type = ? AND status IN ('queued', 'running')").bind(CHECK_JOB).first() as any;
    if (active && (Date.now() - new Date(active.created_at).getTime()) / 60_000 < STALE_MINUTES) return corsResponse({ jobId: active.id, already: true }, 202);
    if (active) await db.prepare("UPDATE academy_ai_jobs SET status = 'failed', error = 'Timed out', finished_at = ? WHERE id = ?").bind(now, active.id).run();
    const id = crypto.randomUUID();
    await db.prepare(`INSERT INTO academy_ai_jobs (id, type, status, payload, progress, created_by, created_at) VALUES (?, ?, 'queued', '{}', '{"step":"Waiting for a worker","done":0,"total":0}', ?, ?)`).bind(id, CHECK_JOB, admin.email, now).run();
    const started = kickAll(env as any, waitUntil);
    return corsResponse({ jobId: id, started: started > 0, workers: started }, 202);
  }

  return errorResponse('action must be save-account, delete-account or check', 400);
};

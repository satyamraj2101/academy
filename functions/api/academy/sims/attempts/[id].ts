// GET  /api/academy/sims/attempts/:id                 -> the attempt, its rendered mission, decisions so far, hints, report
// POST /api/academy/sims/attempts/:id { events: [...] } -> append learner actions to the attempt's log
import { Env, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../../auth/middleware';
import { validateEvent, MAX_EVENTS_PER_ATTEMPT, type SimEvent } from '../../_simEngine';
import { attemptView, loadAttempt } from '../_attempts';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const MAX_BATCH = 50;

export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  const auth = await verifyAcademyUser(request, env);
  if ('error' in auth) return auth.error;
  const { user, db } = auth.context;
  const loaded = await loadAttempt(db, String(params.id), user.id);
  if (!loaded) return errorResponse('Attempt not found', 404);
  return corsResponse(attemptView(loaded.row, loaded.mission, loaded.world, loaded.events));
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const auth = await verifyAcademyUser(request, env);
  if ('error' in auth) return auth.error;
  const { user, db } = auth.context;
  let body: any;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const raw = Array.isArray(body?.events) ? body.events : [];
  if (!raw.length) return errorResponse('events must be a non-empty array', 400);
  if (raw.length > MAX_BATCH) return errorResponse(`Send at most ${MAX_BATCH} events at a time`, 413);

  const loaded = await loadAttempt(db, String(params.id), user.id);
  if (!loaded) return errorResponse('Attempt not found', 404);
  const { row, mission, world } = loaded;
  if (row.status !== 'in_progress') return errorResponse('This attempt has been submitted', 409);
  if (loaded.events.length + raw.length > MAX_EVENTS_PER_ATTEMPT) return errorResponse('This attempt has too many actions recorded', 413);

  const events: SimEvent[] = [];
  for (const r of raw) {
    const v = validateEvent(r, mission, world);
    if ('error' in v) return errorResponse(v.error, 422);
    if (v.event.type === 'hint' && row.mode !== 'practice') return errorResponse('Hints are off in assessment mode', 403);
    events.push(v.event);
  }

  const iso = new Date().toISOString();
  let seq = loaded.lastSeq;
  const stmts = events.map(e => db.prepare('INSERT INTO academy_sim_events (id, attempt_id, seq, type, clause_id, payload, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), row.id, ++seq, e.type, e.clauseId, e.type === 'decide' ? JSON.stringify(e.decision) : null, iso));
  stmts.push(db.prepare('UPDATE academy_sim_attempts SET updated_at = ? WHERE id = ?').bind(iso, row.id));
  try { await db.batch(stmts); }
  catch { return errorResponse('Another save got there first. Reload and try again.', 409); }

  const view = attemptView(row, mission, world, [...loaded.events, ...events]);
  return corsResponse({ decisions: view.decisions, hints: view.hints });
};

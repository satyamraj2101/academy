// GET  /api/academy/sims/attempts            -> my attempts, newest first (scores only)
// POST /api/academy/sims/attempts { missionId, mode } -> start an attempt; or resume the open one for that mission and mode
import { Env, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../../auth/middleware';
import { findMission } from '../../_simPacks';
import { SIM_MODES, type SimMode } from '../../_simEngine';
import { attemptView, loadAttempt } from '../_attempts';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAcademyUser(request, env);
  if ('error' in auth) return auth.error;
  const { user, db } = auth.context;
  const { results } = await db.prepare(
    'SELECT id, mission_id, mode, status, started_at, submitted_at, seconds_taken, score, level FROM academy_sim_attempts WHERE user_id = ? ORDER BY created_at DESC LIMIT 100'
  ).bind(user.id).all();
  return corsResponse({
    attempts: ((results || []) as any[]).map(r => ({
      id: r.id, missionId: r.mission_id, mode: r.mode, status: r.status, startedAt: r.started_at,
      submittedAt: r.submitted_at, secondsTaken: r.seconds_taken, score: r.score, level: r.level,
    })),
  });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAcademyUser(request, env);
  if ('error' in auth) return auth.error;
  const { user, db } = auth.context;
  let body: any;
  try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const missionId = String(body?.missionId || '');
  const mode: SimMode = SIM_MODES.includes(body?.mode) ? body.mode : 'practice';
  const found = findMission(missionId);
  if (!found) return errorResponse('Mission not found', 404);

  // One open attempt per mission and mode: coming back resumes it instead of starting over.
  const open = await db.prepare("SELECT id FROM academy_sim_attempts WHERE user_id = ? AND mission_id = ? AND mode = ? AND status = 'in_progress' ORDER BY created_at DESC LIMIT 1")
    .bind(user.id, missionId, mode).first() as { id: string } | null;
  let attemptId = open?.id;
  if (!attemptId) {
    attemptId = crypto.randomUUID();
    const iso = new Date().toISOString();
    await db.prepare(`INSERT INTO academy_sim_attempts (id, user_id, mission_id, mode, seed, status, started_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'in_progress', ?, ?, ?)`).bind(attemptId, user.id, missionId, mode, crypto.randomUUID(), iso, iso, iso).run();
  }
  const loaded = await loadAttempt(db, attemptId, user.id);
  if (!loaded) return errorResponse('Could not start the attempt', 500);
  return corsResponse({ resumed: !!open, ...attemptView(loaded.row, loaded.mission, loaded.world, loaded.events) }, open ? 200 : 201);
};

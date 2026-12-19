// POST /api/academy/sims/attempts/:id/submit -> grade the attempt against the mission's answer key and save the report.
// Submitting twice returns the saved report.
import { Env, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../../../auth/middleware';
import { gradeRedline, reduceEvents } from '../../../_simEngine';
import { attemptView, loadAttempt } from '../../_attempts';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const auth = await verifyAcademyUser(request, env);
  if ('error' in auth) return auth.error;
  const { user, db } = auth.context;
  const loaded = await loadAttempt(db, String(params.id), user.id);
  if (!loaded) return errorResponse('Attempt not found', 404);
  const { row, mission, world, events } = loaded;

  if (row.status === 'in_progress') {
    const report = gradeRedline(mission, world, reduceEvents(events));
    const now = new Date();
    const seconds = Math.max(0, Math.round((now.getTime() - Date.parse(row.started_at)) / 1000));
    const iso = now.toISOString();
    const res = await db.prepare(`UPDATE academy_sim_attempts SET status = 'submitted', submitted_at = ?, seconds_taken = ?, score = ?, level = ?, report = ?, updated_at = ?
      WHERE id = ? AND status = 'in_progress'`).bind(iso, seconds, report.score, report.level, JSON.stringify(report), iso, row.id).run();
    if (res.meta?.changes) Object.assign(row, { status: 'submitted', submitted_at: iso, seconds_taken: seconds, score: report.score, level: report.level, report: JSON.stringify(report) });
    else {
      const again = await loadAttempt(db, row.id, user.id);
      if (again) Object.assign(row, again.row);
    }
  }
  return corsResponse(attemptView(row, mission, world, events));
};

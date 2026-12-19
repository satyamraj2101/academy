// Shared by the simulator endpoints: load an attempt, its events and its mission, and shape what the browser sees.
import { findMission } from '../_simPacks';
import { reduceEvents, renderMission, hintFor, type SimEvent, type Mission, type World, type Report, type SimMode } from '../_simEngine';

export interface AttemptRow {
  id: string; user_id: string; mission_id: string; mode: SimMode; seed: string; status: 'in_progress' | 'submitted';
  started_at: string; submitted_at: string | null; seconds_taken: number | null; score: number | null; level: string | null; report: string | null;
}

export async function loadAttempt(db: D1Database, attemptId: string, userId: string) {
  const row = await db.prepare('SELECT * FROM academy_sim_attempts WHERE id = ? AND user_id = ?').bind(attemptId, userId).first() as AttemptRow | null;
  if (!row) return null;
  const found = findMission(row.mission_id);
  if (!found) return null;
  const { results } = await db.prepare('SELECT seq, type, clause_id, payload FROM academy_sim_events WHERE attempt_id = ? ORDER BY seq ASC').bind(attemptId).all();
  const events: SimEvent[] = ((results || []) as any[]).map(r => {
    if (r.type === 'decide') { try { return { type: 'decide', clauseId: r.clause_id, decision: JSON.parse(r.payload) }; } catch { return null; } }
    return { type: r.type, clauseId: r.clause_id };
  }).filter(Boolean) as SimEvent[];
  const lastSeq = results?.length ? Number((results[results.length - 1] as any).seq) : 0;
  return { row, mission: found.mission, world: found.world, events, lastSeq };
}

// In assessment mode the report shows how you did on each clause but not the answer, so answers can't be passed around.
export function reportForMode(report: Report, mode: SimMode): Report {
  if (mode === 'practice') return report;
  return { ...report, clauses: report.clauses.map(c => ({ ...c, why: '', expected: [], bestFallback: null })) };
}

export function attemptView(row: AttemptRow, mission: Mission, world: World, events: SimEvent[]) {
  const state = reduceEvents(events);
  const hints: Record<string, string> = {};
  for (const id of Object.keys(state.hints)) {
    const clause = mission.clauses.find(c => c.id === id);
    if (clause) hints[id] = hintFor(clause, world);
  }
  let report: Report | null = null;
  if (row.report) { try { report = reportForMode(JSON.parse(row.report), row.mode); } catch { report = null; } }
  return {
    attempt: {
      id: row.id, missionId: row.mission_id, mode: row.mode, status: row.status, startedAt: row.started_at,
      submittedAt: row.submitted_at, secondsTaken: row.seconds_taken, score: row.score, level: row.level,
    },
    mission: renderMission(mission, world, row.seed),
    decisions: state.decisions,
    hints,
    report,
  };
}

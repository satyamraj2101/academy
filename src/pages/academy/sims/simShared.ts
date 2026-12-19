import type { Decision, PublicMission, RedlineAction, Report, SimMode } from '../../../../functions/api/academy/_simEngine';

export interface AttemptInfo { id: string; missionId: string; mode: SimMode; status: 'in_progress' | 'submitted'; startedAt: string; secondsTaken: number | null; score: number | null; level: string | null }
export interface AttemptView { attempt: AttemptInfo; mission: PublicMission; decisions: Record<string, Decision>; hints: Record<string, string>; report: Report | null }

export const ACTION_LABEL: Record<RedlineAction, string> = { accept: 'Accept', revise: 'Revise', strike: 'Strike', escalate: 'Escalate' };

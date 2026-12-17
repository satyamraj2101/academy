// A learner's saved settings: daily goal, the opt-in leaderboard switch and per-type email settings. Pure parsing plus two small queries.
import { clampGoal, DEFAULT_GOAL } from './_dailyGoal';

/** The kinds of email a learner can switch. Saved only: nothing is sent from these yet. */
export const EMAIL_KINDS = [
  { key: 'courses', label: 'New courses and course updates' },
  { key: 'certificates', label: 'Certificates' },
  { key: 'reminders', label: 'Study reminders and streak nudges' },
  { key: 'announcements', label: 'Academy announcements' },
] as const;
export type EmailKey = typeof EMAIL_KINDS[number]['key'];
export type EmailPrefs = Record<EmailKey, boolean>;
/** Reminders start off: a nudge is something a learner asks for. */
export const DEFAULT_EMAIL_PREFS: EmailPrefs = { courses: true, certificates: true, reminders: false, announcements: true };

export interface Prefs { dailyGoal: number; leaderboardOptIn: boolean; email: EmailPrefs }
export const DEFAULT_PREFS: Prefs = { dailyGoal: DEFAULT_GOAL, leaderboardOptIn: false, email: DEFAULT_EMAIL_PREFS };

export function parseEmailPrefs(raw: unknown): EmailPrefs {
  let v: any = raw;
  if (typeof raw === 'string') { try { v = JSON.parse(raw); } catch { v = null; } }
  const out = { ...DEFAULT_EMAIL_PREFS };
  if (v && typeof v === 'object') for (const k of Object.keys(out) as EmailKey[]) if (typeof v[k] === 'boolean') out[k] = v[k];
  return out;
}

/** Takes what the client sent and keeps only known, well-typed fields. Anything missing keeps its current value. */
export function mergePrefs(current: Prefs, patch: any): Prefs {
  const p = patch && typeof patch === 'object' ? patch : {};
  return {
    dailyGoal: p.dailyGoal !== undefined ? clampGoal(p.dailyGoal) : current.dailyGoal,
    leaderboardOptIn: typeof p.leaderboardOptIn === 'boolean' ? p.leaderboardOptIn : current.leaderboardOptIn,
    email: p.email && typeof p.email === 'object' ? parseEmailPrefs({ ...current.email, ...p.email }) : current.email,
  };
}

export async function loadPrefs(db: D1Database, userId: string): Promise<Prefs> {
  const r = await db.prepare('SELECT daily_goal, leaderboard_opt_in, email_prefs FROM academy_user_prefs WHERE user_id = ?').bind(userId).first() as any;
  if (!r) return DEFAULT_PREFS;
  return { dailyGoal: clampGoal(r.daily_goal), leaderboardOptIn: !!r.leaderboard_opt_in, email: parseEmailPrefs(r.email_prefs) };
}

export async function savePrefs(db: D1Database, userId: string, prefs: Prefs): Promise<void> {
  await db.prepare(`INSERT INTO academy_user_prefs (user_id, daily_goal, leaderboard_opt_in, email_prefs, updated_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET daily_goal = excluded.daily_goal, leaderboard_opt_in = excluded.leaderboard_opt_in, email_prefs = excluded.email_prefs, updated_at = excluded.updated_at`)
    .bind(userId, prefs.dailyGoal, prefs.leaderboardOptIn ? 1 : 0, JSON.stringify(prefs.email), new Date().toISOString()).run();
}

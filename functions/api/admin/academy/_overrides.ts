// Override reasons (Q10): going past a gate needs a reason, and the reason is kept and shown on the lesson.
export const MIN_REASON = 5;
export const MAX_REASON = 300;

/** The reason a person typed, cleaned; empty when it is too short to mean anything. */
export function cleanReason(v: unknown): string {
  const t = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, MAX_REASON) : '';
  return t.length >= MIN_REASON ? t : '';
}
export const REASON_NEEDED = 'Say why it is fine to go past this (a few words). The reason is kept and shown on the lesson.';

export type Gate = 'review_flag' | 'review_skipped' | 'over_budget' | 'publish_checklist';
export const GATE_NAMES: Record<Gate, string> = { review_flag: 'A review flag was dismissed', review_skipped: 'A script was approved without its review', over_budget: 'A video was approved over the budget', publish_checklist: 'The course was published with open checklist items' };

export async function recordOverride(db: D1Database, o: { courseId: string; lessonId?: string; gate: Gate; reason: string; by: string; detail?: string }): Promise<void> {
  await db.prepare('INSERT INTO academy_overrides (id, course_id, lesson_id, gate, detail, reason, by_who, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), o.courseId, o.lessonId || '', o.gate, (o.detail || '').slice(0, 600) || null, o.reason, o.by, new Date().toISOString()).run();
}
export async function listOverrides(db: D1Database, courseId: string, lessonId?: string) {
  const { results } = await db.prepare(`SELECT id, lesson_id, gate, detail, reason, by_who, at FROM academy_overrides WHERE course_id = ? ${lessonId ? 'AND lesson_id = ?' : ''} ORDER BY at DESC LIMIT 100`).bind(...(lessonId ? [courseId, lessonId] : [courseId])).all();
  return (results || []) as { id: string; lesson_id: string; gate: Gate; detail: string | null; reason: string; by_who: string; at: string }[];
}

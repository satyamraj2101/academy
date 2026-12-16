// The switches that stop the engine (X7, E12, C1): pause everything, pause one course, and the zero-spend switch. One table, read by the queue's claim step,
// so a switch stops writing, reviewing and rendering at once and nothing is lost: the jobs stay queued and start again when it is switched back.

export const PAUSE_ALL = 'pause:all';
export const pauseCourseKey = (courseId: string) => `pause:course:${courseId}`;
/** Paid use is OFF unless a person switches it on (C1, C2): no paid model calls and no render that would be charged. */
export const ALLOW_PAID = 'allow_paid';

export interface Switch { key: string; value: string; reason: string | null; set_by: string | null; set_at: string }

export async function getSwitches(db: D1Database): Promise<Switch[]> {
  try { return (((await db.prepare("SELECT key, value, reason, set_by, set_at FROM academy_engine_switches WHERE value = '1'").all()).results) || []) as any[]; } catch { return []; }
}
export async function isOn(db: D1Database, key: string): Promise<boolean> {
  try { return !!(await db.prepare("SELECT 1 AS x FROM academy_engine_switches WHERE key = ? AND value = '1'").bind(key).first()); } catch { return false; }
}
export async function setSwitch(db: D1Database, key: string, on: boolean, by: string, reason = ''): Promise<void> {
  await db.prepare("INSERT INTO academy_engine_switches (key, value, reason, set_by, set_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, reason = excluded.reason, set_by = excluded.set_by, set_at = excluded.set_at")
    .bind(key, on ? '1' : '0', reason.slice(0, 300) || null, by, new Date().toISOString()).run();
}
export async function addEvent(db: D1Database, e: { kind: string; level?: string; courseId?: string | null; lessonId?: string | null; jobId?: string | null; jobType?: string | null; text: string }): Promise<void> {
  try { await db.prepare('INSERT INTO academy_engine_events (id, at, kind, level, course_id, lesson_id, job_id, job_type, text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), new Date().toISOString(), e.kind, e.level || 'info', e.courseId || null, e.lessonId || null, e.jobId || null, e.jobType || null, e.text.slice(0, 400)).run(); } catch { /* the feed is best effort */ }
}

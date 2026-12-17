// Prod's side of publishing, and the apply step both sides share (P1-P10): a package arrives and waits (receive), an admin reviews what changed and
// approves or rejects it, approval makes it live with ids kept, and the version before it can be put back in one step (rollback). Ships in BOTH builds
// (dev uses applyPackage in tests and for rollback), so no studio imports. Prod content is only ever changed through here (P6: one way, dev to prod).

import { COLS, buildPackage, checksumOf, diffPackages, validatePackage, type CoursePackage, type PackageDiff } from './_publishPackage';
import { KNOWN_BLOCK_TYPES, checkPackage, blocking, warnings, type Finding } from './_publishCheck';

const CHUNK = 90;                                  // D1 takes at most 100 statements in one batch
const J = <T,>(s: unknown, d: T): T => { try { return s ? JSON.parse(String(s)) as T : d; } catch { return d; } };
async function run(db: D1Database, stmts: D1PreparedStatement[]) { for (let i = 0; i < stmts.length; i += CHUNK) await db.batch(stmts.slice(i, i + CHUNK)); }

export async function logPublish(db: D1Database, e: { courseId: string; version?: number | null; actor: string; action: string; detail?: unknown; previous?: unknown }) {
  try {
    await db.prepare('INSERT INTO academy_publish_log (id, course_id, version, at, actor, action, detail, previous) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), e.courseId, e.version ?? null, new Date().toISOString(), e.actor, e.action, e.detail === undefined ? null : JSON.stringify(e.detail).slice(0, 50_000), e.previous === undefined ? null : JSON.stringify(e.previous).slice(0, 900_000)).run();
  } catch { /* the log is best effort */ }
}

// ---------------------------------------------------------------- apply (P9: ids kept, removed lessons hidden, never deleted)
const upsert = (db: D1Database, table: string, cols: string[], row: Record<string, any>, extra: Record<string, any> = {}, insertOnly: string[] = []) => {
  const all = [...cols, ...Object.keys(extra)];
  const vals = [...cols.map(c => row[c] ?? null), ...Object.values(extra)];
  return db.prepare(`INSERT INTO ${table} (${all.join(', ')}) VALUES (${all.map(() => '?').join(', ')}) ON CONFLICT(id) DO UPDATE SET ${all.filter(c => c !== 'id' && !insertOnly.includes(c)).map(c => `${c} = excluded.${c}`).join(', ')}`).bind(...vals);
};

export interface ApplyOptions { actor: string; live?: boolean }
export interface ApplyResult { modules: number; lessons: number; retiredLessons: number; retiredModules: number }

/** Writes a package into the database. A lesson or module that is no longer in the package is hidden, not deleted, so learner progress keeps pointing at it. */
export async function applyPackage(db: D1Database, pkg: CoursePackage, o: ApplyOptions): Promise<ApplyResult> {
  const courseId = pkg.course.id as string, now = new Date().toISOString();
  const existing = await db.prepare('SELECT id, status, is_published FROM academy_courses WHERE id = ?').bind(courseId).first() as any;
  const live = o.live !== false;
  const stmts: D1PreparedStatement[] = [];
  const courseExtra: Record<string, any> = { total_modules: pkg.modules.length, total_lessons: pkg.lessons.length, updated_at: now,
    ...(live ? { status: 'published', is_published: 1, published_at: now } : existing ? {} : { status: 'draft', is_published: 0 }), created_at: now };
  stmts.push(upsert(db, 'academy_courses', COLS.COURSE_COLS, pkg.course, courseExtra, ['created_at']));
  for (const m of pkg.modules) stmts.push(upsert(db, 'academy_modules', COLS.MODULE_COLS, { ...m, course_id: courseId }, { is_published: 1 }));
  for (const l of pkg.lessons) stmts.push(upsert(db, 'academy_lessons', COLS.LESSON_COLS, l, { is_published: 1 }));
  // blocks: the lesson's blocks are replaced as a whole, with the ids they had on dev
  for (const l of pkg.lessons) stmts.push(db.prepare('DELETE FROM academy_lesson_sections WHERE lesson_id = ?').bind(l.id));
  for (const b of pkg.blocks) stmts.push(db.prepare('INSERT INTO academy_lesson_sections (id, lesson_id, section_type, sort_order, content, is_mandatory, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(b.id, b.lesson_id, b.section_type, b.sort_order, b.content ?? '', b.is_mandatory ? 1 : 0, now));
  for (const q of pkg.quizzes) {
    stmts.push(upsert(db, 'academy_quizzes', COLS.QUIZ_COLS, { ...q, course_id: courseId }));
    for (const x of q.questions) stmts.push(upsert(db, 'academy_quiz_questions', COLS.QUESTION_COLS, { ...x, quiz_id: q.id }));
    const ids = q.questions.map(x => x.id);
    stmts.push(db.prepare(`DELETE FROM academy_quiz_questions WHERE quiz_id = ?${ids.length ? ` AND id NOT IN (${ids.map(() => '?').join(',')})` : ''}`).bind(q.id, ...ids));
  }
  for (const a of pkg.assignments) stmts.push(upsert(db, 'academy_assignments', COLS.ASSIGNMENT_COLS, a));
  stmts.push(db.prepare('DELETE FROM academy_course_prerequisites WHERE course_id = ?').bind(courseId));
  for (const p of pkg.prerequisites) stmts.push(db.prepare('INSERT INTO academy_course_prerequisites (id, course_id, prerequisite_course_id, enforcement) VALUES (?, ?, ?, ?)').bind(crypto.randomUUID(), courseId, p.prerequisite_course_id, p.enforcement ?? 'required'));
  // Approved study aids: stored as approved (an author already approved them on dev). Their lesson, kind and ref id decide the row, so a second apply updates it.
  for (const a of pkg.studyAids || []) {
    stmts.push(db.prepare(`INSERT INTO academy_study_aids (id, course_id, lesson_id, kind, ref_id, body, source_hash, model, status, reviewed_by, reviewed_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?)
      ON CONFLICT (lesson_id, kind, ref_id) DO UPDATE SET id = excluded.id, body = excluded.body, source_hash = excluded.source_hash, model = excluded.model, status = 'approved', reviewed_by = excluded.reviewed_by, reviewed_at = excluded.reviewed_at`)
      .bind(a.id, courseId, a.lesson_id, a.kind, a.ref_id ?? '', a.body, a.source_hash ?? '', a.model ?? '', a.reviewed_by ?? null, a.reviewed_at ?? null, a.created_at ?? now));
  }
  await run(db, stmts);
  // an aid that was taken back on dev (rejected or edited back to a draft) is removed from the live course; a failure here (no table yet) never stops a publish
  if (pkg.studyAids) {
    const keep = pkg.studyAids.map(a => a.id as string);
    try { await db.prepare(`DELETE FROM academy_study_aids WHERE course_id = ?${keep.length ? ` AND id NOT IN (${keep.map(() => '?').join(',')})` : ''}`).bind(courseId, ...keep).run(); } catch { /* table not there */ }
  }

  // what the course had that the package does not: hidden, not deleted (P9)
  const keepM = new Set(pkg.modules.map(m => m.id)), keepL = new Set(pkg.lessons.map(l => l.id));
  const rows = (((await db.prepare('SELECT m.id AS mid, l.id AS lid FROM academy_modules m LEFT JOIN academy_lessons l ON l.module_id = m.id WHERE m.course_id = ?').bind(courseId).all()).results) || []) as any[];
  const hideM = [...new Set(rows.map(r => r.mid as string))].filter(id => !keepM.has(id));
  const hideL = [...new Set(rows.map(r => r.lid as string).filter(Boolean))].filter(id => !keepL.has(id));
  await run(db, [...hideL.map(id => db.prepare('UPDATE academy_lessons SET is_published = 0 WHERE id = ?').bind(id)), ...hideM.map(id => db.prepare('UPDATE academy_modules SET is_published = 0 WHERE id = ?').bind(id))]);
  return { modules: pkg.modules.length, lessons: pkg.lessons.length, retiredLessons: hideL.length, retiredModules: hideM.length };
}

// ---------------------------------------------------------------- prod: receive, review, approve, reject, roll back
export interface IncomingRow { id: string; course_id: string; version: number; status: string; checksum: string; created_at: string; created_by: string | null; decided_by?: string | null; decided_at?: string | null; decision_reason?: string | null; go_live_at?: string | null; live_at?: string | null }

export async function livePackage(db: D1Database, courseId: string): Promise<{ id: string; version: number; pkg: CoursePackage } | null> {
  const r = await db.prepare("SELECT id, version, package FROM academy_publish_packages WHERE course_id = ? AND direction = 'in' AND status = 'live' ORDER BY version DESC LIMIT 1").bind(courseId).first() as any;
  return r ? { id: r.id, version: r.version, pkg: J<CoursePackage>(r.package, null as any) } : null;
}

export type ReceiveResult = { ok: true; id: string; version: number; findings: Finding[]; diff: PackageDiff } | { ok: false; status: number; error: string; problems?: string[] };

/** A package arrives from dev. It is checked again here (same checker), kept as it came, and waits for a person. Nothing is applied. */
export async function receivePackage(db: D1Database, pkg: any, actor: string): Promise<ReceiveResult> {
  const problems = await validatePackage(pkg, { blockTypes: KNOWN_BLOCK_TYPES });
  if (problems.length) return { ok: false, status: 422, error: problems[0], problems };
  const p = pkg as CoursePackage, courseId = p.manifest.courseId, version = p.manifest.version;
  const dup = await db.prepare("SELECT id, checksum FROM academy_publish_packages WHERE course_id = ? AND version = ? AND direction = 'in'").bind(courseId, version).first() as any;
  if (dup) return dup.checksum === p.checksum ? { ok: true, id: dup.id, version, findings: checkPackage(p), diff: diffPackages((await livePackage(db, courseId))?.pkg || null, p) } : { ok: false, status: 409, error: `Version ${version} of this course already arrived with different content. Send it as a new version.` };
  const newest = await db.prepare("SELECT MAX(version) AS v FROM academy_publish_packages WHERE course_id = ? AND direction = 'in'").bind(courseId).first() as any;
  if ((newest?.v || 0) > version) return { ok: false, status: 409, error: `Version ${newest.v} is already here; this one (${version}) is older.` };
  const findings = checkPackage(p);
  const id = crypto.randomUUID(), now = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE academy_publish_packages SET status = 'superseded' WHERE course_id = ? AND direction = 'in' AND status = 'pending'").bind(courseId),
    db.prepare("INSERT INTO academy_publish_packages (id, course_id, version, direction, status, checksum, package, findings, created_by, created_at) VALUES (?, ?, ?, 'in', 'pending', ?, ?, ?, ?, ?)").bind(id, courseId, version, p.checksum, JSON.stringify(p), JSON.stringify(findings), actor, now),
  ]);
  await logPublish(db, { courseId, version, actor, action: 'received', detail: { blocking: blocking(findings).length, warnings: warnings(findings).length } });
  return { ok: true, id, version, findings, diff: diffPackages((await livePackage(db, courseId))?.pkg || null, p) };
}

export type DecideResult = { ok: true; version: number; live: boolean; applied?: ApplyResult } | { ok: false; status: number; error: string; missing?: string[] };

/**
 * Approval makes the course live (P1, P14). Blocking findings stop it (they are fixed on dev and pushed again); every warning needs a one-line reason (P13).
 * A launch date in the future keeps it approved but not live until then.
 */
export async function approvePackage(db: D1Database, id: string, o: { actor: string; acknowledged?: Record<string, string>; goLiveAt?: string }): Promise<DecideResult> {
  const row = await db.prepare("SELECT * FROM academy_publish_packages WHERE id = ? AND direction = 'in'").bind(id).first() as any;
  if (!row) return { ok: false, status: 404, error: 'Package not found' };
  if (row.status !== 'pending') return { ok: false, status: 409, error: `This version is "${row.status}", only a pending one can be approved.` };
  const pkg = J<CoursePackage>(row.package, null as any);
  if (!pkg || await checksumOf(pkg) !== row.checksum) return { ok: false, status: 422, error: 'The stored package no longer matches its checksum.' };
  const findings = checkPackage(pkg);
  const block = blocking(findings);
  if (block.length) return { ok: false, status: 409, error: 'Fix the blocking findings on dev and publish again.', missing: block.map(f => f.id) };
  const ack = o.acknowledged || {};
  const unreasoned = warnings(findings).filter(f => !String(ack[f.id] || '').trim());
  if (unreasoned.length) return { ok: false, status: 409, error: 'Give a short reason for each warning you approve past.', missing: unreasoned.map(f => f.id) };

  const now = new Date().toISOString();
  const future = !!o.goLiveAt && o.goLiveAt > now;
  const previous = await buildPackage(db, pkg.course.id, { version: 0, by: o.actor });          // the course as it is now, for the log
  const applied = await applyPackage(db, pkg, { actor: o.actor, live: !future });
  await db.batch([
    db.prepare("UPDATE academy_publish_packages SET status = 'superseded' WHERE course_id = ? AND direction = 'in' AND status = 'live' AND id != ?").bind(row.course_id, id),
    db.prepare('UPDATE academy_publish_packages SET status = ?, decided_by = ?, decided_at = ?, acknowledged = ?, go_live_at = ?, live_at = ? WHERE id = ?').bind(future ? 'approved' : 'live', o.actor, now, JSON.stringify(ack), o.goLiveAt || null, future ? null : now, id),
  ]);
  await logPublish(db, { courseId: row.course_id, version: row.version, actor: o.actor, action: 'approved', detail: { applied, acknowledged: ack, goLiveAt: o.goLiveAt || null }, previous: previous ? { version: previous.manifest.version, counts: previous.manifest.counts } : null });
  return { ok: true, version: row.version, live: !future, applied };
}

/** A rejection sends its notes back to dev; the fix is made there and published again, never edited here (P8). */
export async function rejectPackage(db: D1Database, id: string, actor: string, notes: string): Promise<DecideResult> {
  const row = await db.prepare("SELECT course_id, version, status FROM academy_publish_packages WHERE id = ? AND direction = 'in'").bind(id).first() as any;
  if (!row) return { ok: false, status: 404, error: 'Package not found' };
  if (row.status !== 'pending') return { ok: false, status: 409, error: `This version is "${row.status}", only a pending one can be rejected.` };
  if (notes.trim().length < 5) return { ok: false, status: 400, error: 'Say what must be fixed, so dev can fix it.' };
  await db.prepare("UPDATE academy_publish_packages SET status = 'rejected', decided_by = ?, decided_at = ?, decision_reason = ? WHERE id = ?").bind(actor, new Date().toISOString(), notes.trim().slice(0, 2000), id).run();
  await logPublish(db, { courseId: row.course_id, version: row.version, actor, action: 'rejected', detail: { notes: notes.trim().slice(0, 2000) } });
  return { ok: true, version: row.version, live: false };
}

/** Puts the version before the live one back, in one step (P4). Lessons added since are hidden again, not deleted. */
export async function rollbackCourse(db: D1Database, courseId: string, actor: string): Promise<DecideResult> {
  const live = await db.prepare("SELECT id, version FROM academy_publish_packages WHERE course_id = ? AND direction = 'in' AND status = 'live'").bind(courseId).first() as any;
  if (!live) return { ok: false, status: 409, error: 'No version of this course is live.' };
  const prev = await db.prepare("SELECT id, version, package FROM academy_publish_packages WHERE course_id = ? AND direction = 'in' AND version < ? AND status IN ('superseded', 'rolled_back') AND live_at IS NOT NULL ORDER BY version DESC LIMIT 1").bind(courseId, live.version).first() as any;
  if (!prev) return { ok: false, status: 409, error: 'There is no earlier live version to go back to.' };
  const pkg = J<CoursePackage>(prev.package, null as any);
  const applied = await applyPackage(db, pkg, { actor, live: true });
  const now = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE academy_publish_packages SET status = 'rolled_back' WHERE id = ?").bind(live.id),
    db.prepare("UPDATE academy_publish_packages SET status = 'live', live_at = ? WHERE id = ?").bind(now, prev.id),
  ]);
  await logPublish(db, { courseId, version: prev.version, actor, action: 'rolled_back', detail: { from: live.version, to: prev.version, applied } });
  return { ok: true, version: prev.version, live: true, applied };
}

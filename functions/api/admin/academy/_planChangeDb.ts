// Stores plan changes and the plan log (T2, T6, T10) and writes an approved change to the plan. The rules (diff, merge, effects) are in _planChange.ts.
import { cleanDoc, stampLonger, type DiscoveryDoc } from './_discovery';
import { collectPlanFacts } from './_planDb';
import { diffDocs, applyChanges, affectsOf, fingerprint, summarize, type PlanChange, type Affects, type ChangeSource, SOURCE_NAMES } from './_planChange';

export const parseJson = <T,>(raw: unknown, fallback: T): T => { try { return raw ? JSON.parse(String(raw)) as T : fallback; } catch { return fallback; } };
export const parseDoc = (raw: string): DiscoveryDoc => { try { return cleanDoc(JSON.parse(raw)).doc; } catch { return cleanDoc({}).doc; } };

export interface LogEntry { discoveryId: string; actor: string; kind: 'edit' | 'proposed' | 'approved' | 'rejected' | 'withdrawn' | 'created' | 'cleared'; source?: string; summary: string; detail?: unknown; changeId?: string; reason?: string; version?: number }

/** One line in the course's change log. Never throws: a failed log line must not undo the change it describes. */
export async function logPlan(db: D1Database, e: LogEntry): Promise<void> {
  const detail = e.detail === undefined ? null : JSON.stringify(e.detail).slice(0, 60_000);
  try {
    await db.prepare('INSERT INTO academy_plan_log (id, discovery_id, at, actor, kind, source, summary, detail, change_id, reason, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), e.discoveryId, new Date().toISOString(), e.actor, e.kind, e.source || '', e.summary.slice(0, 400), detail, e.changeId || null, (e.reason || '').slice(0, 600) || null, e.version ?? null).run();
  } catch { /* the log is best effort */ }
}

/** Brief, readable form of the items for the log (no raw values). */
export const logItems = (changes: PlanChange[]) => changes.slice(0, 60).map(c => ({ kind: c.kind, label: c.label, before: c.before.slice(0, 200), after: c.after.slice(0, 200) }));

/**
 * Who is writing: an outside AI. A service key (the runner or a connector) or a person-less call through the connector gateway (X-Acting-As) is "the connector".
 * T8: nothing an AI writes reaches the plan by itself, so for these callers a plan write becomes a proposal that a person approves in the Changes tab.
 */
export const isConnector = (request: Request, admin: { role?: string }) => admin.role === 'service' || !!request.headers.get('X-Acting-As')?.trim();

export interface ProposeInput { discoveryId: string; source: ChangeSource; after: DiscoveryDoc; actor: string; why?: string }
export type ProposeResult =
  | { nothing: true }
  | { id: string; changes: PlanChange[]; affects: Affects; summary: string; existing: boolean; rejectedBefore: { by: string | null; at: string | null; reason: string | null } | null };

/** Turns "this is what the plan should become" into a waiting proposal. The plan itself is not touched. */
export async function propose(db: D1Database, inp: ProposeInput): Promise<ProposeResult | { error: string; status: number }> {
  const row = await db.prepare('SELECT doc, version, course_id FROM academy_discovery WHERE id = ?').bind(inp.discoveryId).first() as any;
  if (!row) return { error: 'Discovery not found', status: 404 };
  const current = parseDoc(row.doc);
  // a proposal never carries an approval of a longer lesson: the admin who approves the proposal approves the mark (Q11)
  const changes = diffDocs(current, stampLonger(current, JSON.parse(JSON.stringify(inp.after)), null, ''));
  if (!changes.length) return { nothing: true };
  const fp = fingerprint(changes);
  const facts = row.course_id ? await collectPlanFacts(db, row.course_id) : null;
  const affects = affectsOf(changes, current, facts);
  const summary = summarize(changes);

  // the same proposal is already waiting: do not stack a second copy
  const dup = await db.prepare("SELECT id FROM academy_plan_changes WHERE discovery_id = ? AND status = 'pending' AND fingerprint = ? AND source = ?").bind(inp.discoveryId, fp, inp.source).first() as any;
  if (dup) return { id: dup.id, changes, affects, summary, existing: true, rejectedBefore: null };

  // it was rejected before, unchanged: say so (the creator may still propose it again, knowingly)
  const was = await db.prepare("SELECT decided_by, decided_at, decision_reason FROM academy_plan_changes WHERE discovery_id = ? AND status = 'rejected' AND fingerprint = ? ORDER BY decided_at DESC LIMIT 1").bind(inp.discoveryId, fp).first() as any;

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db.prepare('INSERT INTO academy_plan_changes (id, discovery_id, source, summary, why, base_version, changes, affects, fingerprint, status, proposed_by, proposed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, inp.discoveryId, inp.source, summary, (inp.why || '').slice(0, 600), row.version, JSON.stringify(changes), JSON.stringify(affects), fp, 'pending', inp.actor, now).run();
  await logPlan(db, { discoveryId: inp.discoveryId, actor: inp.actor, kind: 'proposed', source: inp.source, summary: `${SOURCE_NAMES[inp.source]} proposed a change: ${summary}`, detail: logItems(changes), changeId: id, reason: inp.why, version: row.version });
  return { id, changes, affects, summary, existing: false, rejectedBefore: was ? { by: was.decided_by, at: was.decided_at, reason: was.decision_reason } : null };
}

export type DecideResult =
  | { ok: true; version: number; applied: number; skipped: number; conflicts: { id: string; label: string; why: string }[]; staleMarked: number }
  | { error: string; status: number; version?: number };

/**
 * An admin's decision. Approving writes the chosen items to the plan as it is now (items edited since are reported as conflicts and left alone),
 * keeps the decision in the log and marks the text, scripts, videos and quizzes built on what changed as out of date.
 */
export async function decide(db: D1Database, id: string, action: 'approve' | 'reject', actor: string, opts: { reason?: string; accept?: string[] } = {}): Promise<DecideResult> {
  const pc = await db.prepare('SELECT * FROM academy_plan_changes WHERE id = ?').bind(id).first() as any;
  if (!pc) return { error: 'Change not found', status: 404 };
  if (pc.status !== 'pending') return { error: `This change was already ${pc.status}.`, status: 409 };
  const reason = (opts.reason || '').trim().slice(0, 600);
  const now = new Date().toISOString();
  const all = parseJson<PlanChange[]>(pc.changes, []);
  const source = pc.source as ChangeSource;

  if (action === 'reject') {
    const done = await db.prepare("UPDATE academy_plan_changes SET status = 'rejected', decided_by = ?, decided_at = ?, decision_reason = ? WHERE id = ? AND status = 'pending'").bind(actor, now, reason || null, id).run();
    if (!done.meta?.changes) return { error: 'This change was already decided.', status: 409 };
    const cur = await db.prepare('SELECT version FROM academy_discovery WHERE id = ?').bind(pc.discovery_id).first() as any;
    await logPlan(db, { discoveryId: pc.discovery_id, actor, kind: 'rejected', source, summary: `Rejected: ${pc.summary}`, detail: logItems(all), changeId: id, reason, version: cur?.version });
    return { ok: true, version: cur?.version ?? 0, applied: 0, skipped: all.length, conflicts: [], staleMarked: 0 };
  }

  const row = await db.prepare('SELECT doc, version, course_id FROM academy_discovery WHERE id = ?').bind(pc.discovery_id).first() as any;
  if (!row) return { error: 'The plan no longer exists.', status: 404 };
  const chosen = opts.accept ? all.filter(c => opts.accept!.includes(c.id)) : all;
  if (!chosen.length) return { error: 'Choose at least one item to approve, or reject the change.', status: 400 };
  const before = parseDoc(row.doc);
  const res = applyChanges(before, chosen);
  stampLonger(before, res.doc, actor, now);
  if (!res.applied.length) return { error: 'None of these items fit the plan as it is now. Reject this change and propose it again.', status: 409, version: row.version };

  const done = await db.prepare('UPDATE academy_discovery SET doc = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ? AND version = ?')
    .bind(JSON.stringify(res.doc), actor, now, pc.discovery_id, row.version).run();
  if (!done.meta?.changes) return { error: 'Someone saved the plan at the same moment. Try again.', status: 409, version: row.version };
  const version = row.version + 1;
  const appliedItems = chosen.filter(c => res.applied.includes(c.id));
  await db.prepare("UPDATE academy_plan_changes SET status = 'approved', decided_by = ?, decided_at = ?, decision_reason = ?, applied = ? WHERE id = ?")
    .bind(actor, now, reason || null, JSON.stringify({ applied: res.applied, conflicts: res.conflicts, notChosen: all.filter(c => !chosen.includes(c)).map(c => c.id) }), id).run();

  // what was built on the old wording is now out of date (T4, T9)
  let staleMarked = 0;
  if (row.course_id) {
    const facts = await collectPlanFacts(db, row.course_id);
    const fx = affectsOf(appliedItems, before, facts);
    const stmts: D1PreparedStatement[] = [];
    const mark = (lessonId: string, kind: string, why: string) => stmts.push(db.prepare('INSERT INTO academy_stale (id, course_id, lesson_id, kind, change_id, reason, marked_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), row.course_id, lessonId, kind, id, why.slice(0, 300), now));
    for (const l of fx.lessons) {
      const why = `${SOURCE_NAMES[source]}: ${l.reasons.join(', ')}`;
      if (l.text) mark(l.lessonId, 'text', why);
      if (l.script) mark(l.lessonId, 'script', why);
      if (l.video) mark(l.lessonId, 'video', why);
    }
    for (const q of fx.quizzes) mark(q.moduleId, 'quiz', `${SOURCE_NAMES[source]}: module "${q.title}" changed`);   // for a quiz, lesson_id holds the module id
    staleMarked = stmts.length;
    for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
  }
  await logPlan(db, { discoveryId: pc.discovery_id, actor, kind: 'approved', source, summary: `Approved: ${summarize(appliedItems)}${res.conflicts.length ? `; ${res.conflicts.length} not applied` : ''}${staleMarked ? `; ${staleMarked} later items out of date` : ''}`, detail: logItems(appliedItems), changeId: id, reason, version });
  return { ok: true, version, applied: res.applied.length, skipped: all.length - res.applied.length, conflicts: res.conflicts, staleMarked };
}

/**
 * A direct edit in the plan by a person (autosave saves every few seconds). Edits by the same person within 20 minutes are one log line
 * that grows, so the log reads "Aditya edited the plan" and not a hundred lines.
 */
export async function logEdit(db: D1Database, discoveryId: string, actor: string, before: DiscoveryDoc, after: DiscoveryDoc, version: number): Promise<void> {
  const changes = diffDocs(before, after);
  if (!changes.length) return;
  try {
    const since = new Date(Date.now() - 20 * 60_000).toISOString();
    const last = await db.prepare("SELECT id, detail, summary FROM academy_plan_log WHERE discovery_id = ? AND kind = 'edit' AND actor = ? AND at > ? ORDER BY at DESC LIMIT 1").bind(discoveryId, actor, since).first() as any;
    const items = logItems(changes);
    if (last) {
      const prev = parseJson<{ kind: string; label: string; before: string; after: string }[]>(last.detail, []);
      // the same item edited again replaces its earlier line, so the line shows the first before and the last after
      const merged = [...prev];
      for (const it of items) { const i = merged.findIndex(p => p.label === it.label); if (i >= 0) merged[i] = { ...it, before: merged[i].before }; else merged.push(it); }
      await db.prepare('UPDATE academy_plan_log SET at = ?, detail = ?, summary = ?, version = ? WHERE id = ?')
        .bind(new Date().toISOString(), JSON.stringify(merged.slice(0, 60)), `Edited the plan: ${merged.length} item${merged.length === 1 ? '' : 's'}`, version, last.id).run();
      return;
    }
    await logPlan(db, { discoveryId, actor, kind: 'edit', source: 'edit', summary: `Edited the plan: ${items.length} item${items.length === 1 ? '' : 's'}`, detail: items, version });
  } catch { /* best effort */ }
}

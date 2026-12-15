// Reads and writes course memory (rules, rejections) and builds the timeline of a lesson. The rules of what goes into the memory are in _memory.ts.
import { memoryPack, mergeTimeline, reasonLabel, type Rejection, type Rule, type TimelineEvent, type MemoryPack } from './_memory';
import { parseJson } from './_planChangeDb';
import { GATE_NAMES, listOverrides } from './_overrides';

export async function loadRules(db: D1Database, courseId: string): Promise<(Rule & { created_by: string | null; created_at: string })[]> {
  const { results } = await db.prepare('SELECT id, text, tag, source, status, created_by, created_at FROM academy_course_rules WHERE course_id = ? ORDER BY created_at').bind(courseId).all();
  return (results || []) as any[];
}

/**
 * Every "no" a person gave a script of this course (or of one lesson). Scripts rejected before the one-tap reasons existed count too, with their note.
 */
export async function loadRejections(db: D1Database, courseId: string, lessonId?: string): Promise<Rejection[]> {
  const cond = lessonId ? 'AND r.lesson_id = ?' : '';
  const binds = lessonId ? [courseId, lessonId] : [courseId];
  const { results } = await db.prepare(`SELECT r.id, r.lesson_id, r.draft_id, r.tags, r.note, r.rejected_by, r.rejected_at, l.title AS lesson_title FROM academy_rejections r LEFT JOIN academy_lessons l ON l.id = r.lesson_id WHERE r.course_id = ? ${cond} ORDER BY r.rejected_at DESC LIMIT 200`).bind(...binds).all();
  const out: Rejection[] = ((results || []) as any[]).map(r => ({ id: r.id, lessonId: r.lesson_id, lessonTitle: r.lesson_title || '', draftId: r.draft_id, tags: parseJson<string[]>(r.tags, []), note: r.note || '', by: r.rejected_by, at: r.rejected_at }));
  const seen = new Set(out.map(r => r.draftId).filter(Boolean));
  const old = await db.prepare(`SELECT d.id, d.lesson_id, d.note, d.updated_at, l.title AS lesson_title FROM academy_video_drafts d LEFT JOIN academy_lessons l ON l.id = d.lesson_id WHERE d.course_id = ? ${lessonId ? 'AND d.lesson_id = ?' : ''} AND d.status = 'rejected' AND d.note IS NOT NULL AND d.note != '' ORDER BY d.updated_at DESC LIMIT 100`).bind(...binds).all();
  for (const d of ((old.results || []) as any[])) if (!seen.has(d.id)) out.push({ lessonId: d.lesson_id, lessonTitle: d.lesson_title || '', draftId: d.id, tags: [], note: d.note, at: d.updated_at });
  return out;
}

/** What the writer and the reviewers are told about this lesson. */
export async function memoryForLesson(db: D1Database, courseId: string, lessonId: string, place?: { module?: string; before?: string; after?: string }): Promise<MemoryPack> {
  const [rules, rejections] = await Promise.all([loadRules(db, courseId), loadRejections(db, courseId, lessonId)]);
  return memoryPack({ rules, rejections, place });
}

/** One timeline of everything that happened to a lesson (M1), newest first. Each source is read on its own; one that fails leaves the rest. */
export async function lessonTimeline(db: D1Database, courseId: string, lessonId: string): Promise<TimelineEvent[]> {
  const ev: TimelineEvent[] = [];
  const run = async (f: () => Promise<void>) => { try { await f(); } catch { /* a missing table or column leaves that part out */ } };
  await run(async () => {
    const { results } = await db.prepare('SELECT version, status, note, created_by, created_at, updated_at, approved_by, approved_at, published_at FROM academy_video_drafts WHERE lesson_id = ? ORDER BY version').bind(lessonId).all();
    for (const d of (results || []) as any[]) {
      ev.push({ at: d.created_at, kind: 'script', who: d.created_by || '', what: `Script version ${d.version} written` });
      if (d.approved_at) ev.push({ at: d.approved_at, kind: 'script', who: d.approved_by || '', what: `Script version ${d.version} approved` });
      if (d.published_at) ev.push({ at: d.published_at, kind: 'video', who: '', what: `Video from script version ${d.version} went live` });
    }
  });
  await run(async () => {
    for (const r of await loadRejections(db, courseId, lessonId)) ev.push({ at: r.at, kind: 'rejection', who: r.by || '', what: 'Script rejected', why: [...r.tags.map(reasonLabel), r.note].filter(Boolean).join('; ') });
  });
  await run(async () => {
    for (const o of await listOverrides(db, courseId, lessonId)) ev.push({ at: o.at, kind: 'override', who: o.by_who, what: GATE_NAMES[o.gate] || 'A gate was overridden', why: `${o.reason}${o.detail ? ` (${o.detail.slice(0, 120)})` : ''}` });
  });
  await run(async () => {
    const { results } = await db.prepare('SELECT created_at, created_by, reason, summary FROM academy_lesson_versions WHERE lesson_id = ? ORDER BY created_at DESC LIMIT 30').bind(lessonId).all();
    for (const v of (results || []) as any[]) ev.push({ at: v.created_at, kind: 'text', who: v.created_by || '', what: v.reason === 'restore' ? 'Earlier lesson text restored' : 'Lesson text saved', why: `The version before it: ${v.summary || ''}` });
  });
  await run(async () => {
    const r = await db.prepare('SELECT reviewed_by, reviewed_at, note FROM academy_lesson_reviews WHERE lesson_id = ?').bind(lessonId).first() as any;
    if (r) ev.push({ at: r.reviewed_at, kind: 'review', who: r.reviewed_by, what: 'Lesson text reviewed', why: r.note || undefined });
  });
  await run(async () => {
    const { results } = await db.prepare('SELECT category, message, status, created_at FROM academy_content_feedback WHERE lesson_id = ? ORDER BY created_at DESC LIMIT 20').bind(lessonId).all();
    for (const f of (results || []) as any[]) ev.push({ at: f.created_at, kind: 'feedback', who: 'A learner', what: `Said it is ${f.category === 'wrong' ? 'wrong' : f.category === 'unclear' ? 'unclear' : f.category}${f.status === 'new' ? ' (waiting)' : ''}`, why: String(f.message || '').slice(0, 300) });
  });
  await run(async () => {
    const lessonRow = await db.prepare('SELECT id FROM academy_discovery WHERE course_id = ? ORDER BY updated_at DESC LIMIT 1').bind(courseId).first() as any;
    if (!lessonRow) return;
    const { results } = await db.prepare("SELECT at, actor, kind, summary, detail, reason FROM academy_plan_log WHERE discovery_id = ? AND kind IN ('approved', 'edit', 'rejected') ORDER BY at DESC LIMIT 60").bind(lessonRow.id).all();
    const title = ((await db.prepare('SELECT title FROM academy_lessons WHERE id = ?').bind(lessonId).first()) as any)?.title as string | undefined;
    for (const l of (results || []) as any[]) {
      const items = parseJson<{ label: string; before: string; after: string }[]>(l.detail, []).filter(i => title && i.label.includes(`"${title}"`));
      if (!items.length) continue;
      ev.push({ at: l.at, kind: 'plan', who: l.actor || '', what: `Plan ${l.kind === 'rejected' ? 'change rejected' : 'changed'}: ${items.map(i => `${i.label.replace(/^Lesson "[^"]*"/, '').replace(/^: /, '') || 'the lesson'} (${i.before.slice(0, 60)} → ${i.after.slice(0, 60)})`).join('; ')}`, why: l.reason || undefined });
    }
  });
  return mergeTimeline(ev);
}

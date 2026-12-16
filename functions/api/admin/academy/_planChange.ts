// Plan changes: the rule that nothing reaches the discovery plan by itself (T8). A change that comes from the AI, a sync, an import or the
// course builder is first turned into a list of items (what it was, what it becomes), shown with what it would make out of date (T9), and only
// an admin's yes writes it to the plan (T10). Pure functions only (no database, no network): _planChangeDb.ts stores them, plan-changes.ts applies them.
//
// The merge works on ids, not positions, and on a proposal's own list of items, so it still applies when somebody saved other edits to the
// plan in between: an item whose current value is no longer the one the proposal started from is reported as a conflict and left alone.

import { MIN_LESSON_TEXT } from './_courseChecklist';
import type { DiscoveryDoc, DModule, DLesson } from './_discovery';
import type { PlanFacts } from './_plan';

export type ChangeKind = 'added' | 'removed' | 'changed' | 'moved';
export type ChangeArea = 'brief' | 'requirements' | 'world' | 'module' | 'lesson' | 'glossary' | 'note' | 'custom';

export interface PlanChange {
  id: string;                                  // stable inside one proposal, e.g. "c3"
  kind: ChangeKind;
  area: ChangeArea;
  /** What is changed: the brief field, the requirements list, the example world's part, a module or lesson plan id, a glossary term or a note id. */
  key: string;
  /** The field inside it (title, summary, objectives ...); empty for whole-item changes. */
  field: string;
  label: string;                               // readable: "Lesson 'Intro to CLM': summary"
  before: string; after: string;              // readable text for the screen
  /** Raw values: what the field held (before) and will hold (after); for whole items the item itself. */
  beforeRaw?: unknown; afterRaw?: unknown;
  /** added and moved: where it goes. */
  toModule?: string; afterSibling?: string | null;
}

export const LESSON_FIELDS = ['title', 'summary', 'objectives', 'keyPoints', 'mistake', 'example', 'include', 'notes', 'wantVideo', 'wantAssignment', 'longer'] as const;
export const MODULE_FIELDS = ['title', 'description', 'objectives', 'wantQuiz'] as const;
export const BRIEF_FIELDS = ['topic', 'audience', 'level', 'goal', 'duration', 'tone'] as const;
export const REQ_FIELDS = ['must', 'avoid', 'examples', 'facts'] as const;
/** The example world's parts, each one change item (the world is small, so a part is shown and approved whole). */
export const WORLD_FIELDS = ['companies', 'people', 'asker', 'running', 'blocklist', 'rules'] as const;
const WORLD_NAMES: Record<string, string> = { companies: 'example companies', people: 'recurring people', asker: 'asking character', running: 'running examples', blocklist: 'names never to use', rules: 'course rules' };
/** Changes to these fields leave text, scripts and videos built on the old wording out of date; the others (order, wishes) do not. */
const CONTENT_FIELDS = new Set(['title', 'summary', 'objectives', 'keyPoints', 'mistake', 'example', 'include', 'description']);

const eq = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** Readable text for the example world's parts and a lesson's longer mark, which are objects rather than text. */
function showValue(field: string, v: any): string {
  if (v === undefined || v === null) return '(empty)';
  if (field === 'longer') return `${v.minutes} minutes: ${v.reason}${v.approvedBy ? ` (approved by ${v.approvedBy})` : ' (waiting for approval)'}`;
  if (field === 'companies') return v.length ? v.map((c: any) => `• ${c.name}${c.about ? `: ${c.about}` : ''}`).join('\n') : '(empty)';
  if (field === 'people') return v.length ? v.map((p: any) => `• ${[p.name, p.role, p.appears].filter(Boolean).join(', ')}`).join('\n') : '(empty)';
  if (field === 'asker') return [v.name, v.role, v.how, v.look ? `look: ${v.look}` : ''].filter(Boolean).join(', ');
  if (field === 'running') return v.length ? v.map((r: any) => `• Modules ${r.fromModule} to ${r.toModule}: ${r.text}`).join('\n') : '(empty)';
  if (field === 'rules') return Object.entries(v).map(([k, on]) => `• ${k}: ${on ? 'on' : 'off'}`).join('\n') || '(empty)';
  return show(v);
}
const show = (v: unknown): string => Array.isArray(v) ? v.map(x => `• ${x}`).join('\n') : v === undefined || v === null || v === '' ? '(empty)' : typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v);
const clip = (s: string, n = 600) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

/** The ids that keep their relative order in both lists (longest common subsequence); everything else counts as moved. */
function stable(a: string[], b: string[]): Set<string> {
  const n = a.length, m = b.length;
  const t: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const keep = new Set<string>();
  let i = 0, j = 0;
  while (i < n && j < m) { if (a[i] === b[j]) { keep.add(a[i]); i++; j++; } else if (t[i + 1][j] >= t[i][j + 1]) i++; else j++; }
  return keep;
}

const lessonLabel = (l: { title: string }) => `Lesson "${clip(l.title, 60)}"`;
const moduleLabel = (m: { title: string }) => `Module "${clip(m.title, 60)}"`;

// ---------------------------------------------------------------- diff
export function diffDocs(before: DiscoveryDoc, after: DiscoveryDoc): PlanChange[] {
  const out: PlanChange[] = [];
  let n = 0;
  const add = (c: Omit<PlanChange, 'id'>) => out.push({ id: `c${++n}`, ...c });

  for (const f of BRIEF_FIELDS) if (!eq(before.brief[f], after.brief[f])) add({ kind: 'changed', area: 'brief', key: f, field: f, label: `Brief: ${f}`, before: show(before.brief[f]), after: show(after.brief[f]), beforeRaw: before.brief[f], afterRaw: after.brief[f] });
  for (const f of REQ_FIELDS) if (!eq(before.requirements[f], after.requirements[f])) add({ kind: 'changed', area: 'requirements', key: f, field: f, label: `Requirements: ${f}`, before: show(before.requirements[f]), after: show(after.requirements[f]), beforeRaw: before.requirements[f], afterRaw: after.requirements[f] });

  const bw: any = before.world || {}, aw: any = after.world || {};
  for (const f of WORLD_FIELDS) if (!eq(bw[f], aw[f])) add({ kind: bw[f] === undefined ? 'added' : aw[f] === undefined ? 'removed' : 'changed', area: 'world', key: f, field: f, label: `Example world: ${WORLD_NAMES[f]}`, before: clip(showValue(f, bw[f])), after: clip(showValue(f, aw[f])), beforeRaw: bw[f], afterRaw: aw[f] });

  const bm = new Map(before.modules.map(m => [m.id, m])), am = new Map(after.modules.map(m => [m.id, m]));
  const bl = new Map<string, { l: DLesson; m: DModule }>(), al = new Map<string, { l: DLesson; m: DModule }>();
  for (const m of before.modules) for (const l of m.lessons) bl.set(l.id, { l, m });
  for (const m of after.modules) for (const l of m.lessons) al.set(l.id, { l, m });

  // modules: added, removed, order
  after.modules.forEach((m, i) => {
    if (bm.has(m.id)) return;
    const fresh = { ...clone(m), lessons: clone(m.lessons.filter(l => !bl.has(l.id))) };
    add({ kind: 'added', area: 'module', key: m.id, field: '', label: moduleLabel(m), before: '(not in the plan)', after: `${moduleLabel(m)} with ${m.lessons.length} lesson${m.lessons.length === 1 ? '' : 's'}`, afterRaw: fresh, afterSibling: i ? after.modules[i - 1].id : null });
  });
  const keepMods = stable(before.modules.filter(m => am.has(m.id)).map(m => m.id), after.modules.filter(m => bm.has(m.id)).map(m => m.id));
  after.modules.forEach((m, i) => {
    if (!bm.has(m.id) || keepMods.has(m.id)) return;
    add({ kind: 'moved', area: 'module', key: m.id, field: '', label: moduleLabel(m), before: `position ${before.modules.findIndex(x => x.id === m.id) + 1}`, after: `position ${i + 1}`, afterSibling: i ? after.modules[i - 1].id : null });
  });
  for (const m of before.modules) if (!am.has(m.id)) add({ kind: 'removed', area: 'module', key: m.id, field: '', label: moduleLabel(m), before: `${moduleLabel(m)} with ${m.lessons.length} lesson${m.lessons.length === 1 ? '' : 's'}`, after: '(removed)', beforeRaw: clone(m) });
  for (const m of after.modules) {
    const was = bm.get(m.id); if (!was) continue;
    for (const f of MODULE_FIELDS) if (!eq(was[f], m[f])) add({ kind: 'changed', area: 'module', key: m.id, field: f, label: `${moduleLabel(m)}: ${f}`, before: show(was[f]), after: show(m[f]), beforeRaw: was[f], afterRaw: m[f] });
  }

  // lessons: added, removed, moved (to another module, or out of order inside one)
  for (const m of after.modules) {
    m.lessons.forEach((l, i) => {
      if (bl.has(l.id)) return;
      add({ kind: 'added', area: 'lesson', key: l.id, field: '', label: `${lessonLabel(l)} in ${moduleLabel(m)}`, before: '(not in the plan)', after: lessonLabel(l), afterRaw: clone(l), toModule: m.id, afterSibling: i ? m.lessons[i - 1].id : null });
    });
  }
  for (const [id, { l, m }] of bl) if (!al.has(id)) add({ kind: 'removed', area: 'lesson', key: id, field: '', label: `${lessonLabel(l)} in ${moduleLabel(m)}`, before: lessonLabel(l), after: '(removed)', beforeRaw: clone(l), toModule: m.id });
  for (const m of after.modules) {
    const was = bm.get(m.id);
    const stay = stable((was ? was.lessons : []).filter(l => al.get(l.id)?.m.id === m.id).map(l => l.id), m.lessons.filter(l => bl.get(l.id)?.m.id === m.id).map(l => l.id));
    m.lessons.forEach((l, i) => {
      const b = bl.get(l.id); if (!b) return;
      const sameModule = b.m.id === m.id;
      if (sameModule && stay.has(l.id)) return;
      add({ kind: 'moved', area: 'lesson', key: l.id, field: '', label: lessonLabel(l), before: `${moduleLabel(b.m)}, position ${b.m.lessons.findIndex(x => x.id === l.id) + 1}`, after: `${moduleLabel(m)}, position ${i + 1}`, toModule: m.id, afterSibling: i ? m.lessons[i - 1].id : null });
    });
  }
  for (const [id, { l }] of al) {
    const was = bl.get(id); if (!was) continue;
    for (const f of LESSON_FIELDS) if (!eq(was.l[f], l[f])) add({ kind: 'changed', area: 'lesson', key: id, field: f, label: `${lessonLabel(l)}: ${f === 'longer' ? 'longer video' : f}`, before: showValue(f, was.l[f]), after: showValue(f, l[f]), beforeRaw: was.l[f], afterRaw: l[f] });
  }

  // the permanent template sections (D11)
  const bc = before.custom || {}, ac = after.custom || {};
  for (const k of [...new Set([...Object.keys(bc), ...Object.keys(ac)])]) {
    if (eq(bc[k], ac[k])) continue;
    add({ kind: bc[k] === undefined ? 'added' : ac[k] === undefined ? 'removed' : 'changed', area: 'custom', key: k, field: k, label: `Section "${k}"`, before: show(bc[k]), after: show(ac[k]), beforeRaw: bc[k], afterRaw: ac[k] });
  }

  // glossary and notes
  const bg = new Map(before.glossary.map(g => [g.term.toLowerCase(), g])), ag = new Map(after.glossary.map(g => [g.term.toLowerCase(), g]));
  for (const [k, g] of ag) { const w = bg.get(k); if (!w) add({ kind: 'added', area: 'glossary', key: k, field: '', label: `Term "${g.term}"`, before: '(not in the glossary)', after: g.definition, afterRaw: g }); else if (w.definition !== g.definition) add({ kind: 'changed', area: 'glossary', key: k, field: 'definition', label: `Term "${g.term}"`, before: w.definition, after: g.definition, beforeRaw: w.definition, afterRaw: g.definition }); }
  for (const [k, g] of bg) if (!ag.has(k)) add({ kind: 'removed', area: 'glossary', key: k, field: '', label: `Term "${g.term}"`, before: g.definition, after: '(removed)', beforeRaw: g });
  const bn = new Map(before.notes.map(x => [x.id, x])), an = new Map(after.notes.map(x => [x.id, x]));
  for (const [k, x] of an) { const w = bn.get(k); if (!w) add({ kind: 'added', area: 'note', key: k, field: '', label: `Note "${clip(x.title, 60)}"`, before: '(no such note)', after: clip(x.text), afterRaw: x }); else for (const f of ['title', 'text'] as const) if (w[f] !== x[f]) add({ kind: 'changed', area: 'note', key: k, field: f, label: `Note "${clip(x.title, 60)}": ${f}`, before: clip(w[f]), after: clip(x[f]), beforeRaw: w[f], afterRaw: x[f] }); }
  for (const [k, x] of bn) if (!an.has(k)) add({ kind: 'removed', area: 'note', key: k, field: '', label: `Note "${clip(x.title, 60)}"`, before: clip(x.text), after: '(removed)', beforeRaw: x });
  return out;
}

// ---------------------------------------------------------------- apply (three-way, by id)
export interface ApplyResult { doc: DiscoveryDoc; applied: string[]; conflicts: { id: string; label: string; why: string }[] }

function findLesson(doc: DiscoveryDoc, id: string) {
  for (const m of doc.modules) { const i = m.lessons.findIndex(l => l.id === id); if (i >= 0) return { m, i, l: m.lessons[i] }; }
  return null;
}
function insertAfter<T extends { id: string }>(list: T[], item: T, siblingId: string | null | undefined) {
  const at = siblingId ? list.findIndex(x => x.id === siblingId) : -1;
  list.splice(at >= 0 ? at + 1 : 0, 0, item);
}

/** Applies the chosen items to the plan as it is NOW. An item that no longer fits is returned as a conflict and changes nothing. */
export function applyChanges(current: DiscoveryDoc, changes: PlanChange[]): ApplyResult {
  const doc = clone(current);
  const applied: string[] = [], conflicts: ApplyResult['conflicts'] = [];
  const bad = (c: PlanChange, why: string) => conflicts.push({ id: c.id, label: c.label, why });
  const rank = (c: PlanChange) => (c.area === 'module' && c.kind === 'added' ? 0 : c.area === 'module' && c.kind === 'moved' ? 1 : c.area === 'lesson' && c.kind !== 'removed' ? 2 : c.kind === 'removed' && c.area === 'lesson' ? 3 : c.kind === 'removed' && c.area === 'module' ? 4 : 5);
  const ordered = [...changes].sort((a, b) => rank(a) - rank(b));

  for (const c of ordered) {
    try {
      if (c.area === 'brief') {
        if (!eq((doc.brief as any)[c.key], c.beforeRaw) && !eq((doc.brief as any)[c.key], c.afterRaw)) { bad(c, 'It was edited in the plan after this change was proposed.'); continue; }
        (doc.brief as any)[c.key] = c.afterRaw; applied.push(c.id); continue;
      }
      if (c.area === 'custom') {
        const cur = doc.custom?.[c.key];
        if (!eq(cur, c.beforeRaw) && !eq(cur, c.afterRaw)) { bad(c, 'It was edited in the plan after this change was proposed.'); continue; }
        const next = { ...(doc.custom || {}) };
        if (c.afterRaw === undefined || c.afterRaw === null || c.afterRaw === '') delete next[c.key]; else next[c.key] = String(c.afterRaw);
        if (Object.keys(next).length) doc.custom = next; else delete doc.custom;
        applied.push(c.id); continue;
      }
      if (c.area === 'requirements') {
        if (!eq((doc.requirements as any)[c.key], c.beforeRaw) && !eq((doc.requirements as any)[c.key], c.afterRaw)) { bad(c, 'It was edited in the plan after this change was proposed.'); continue; }
        (doc.requirements as any)[c.key] = c.afterRaw; applied.push(c.id); continue;
      }
      if (c.area === 'world') {
        const w: any = doc.world || {};
        // a part that is missing and one left at its empty default are the same thing (adding a whole world fills the defaults on its first part)
        const blank = (v: unknown) => v === undefined || v === null || (Array.isArray(v) && !v.length);
        const was = eq(w[c.key], c.beforeRaw) || (blank(w[c.key]) && blank(c.beforeRaw));
        if (!was && !eq(w[c.key], c.afterRaw)) { bad(c, 'It was edited in the plan after this change was proposed.'); continue; }
        const next: any = { companies: [], people: [], asker: null, running: [], blocklist: [], ...w };
        if (c.afterRaw === undefined) delete next[c.key]; else next[c.key] = clone(c.afterRaw);
        doc.world = next; applied.push(c.id); continue;
      }
      if (c.area === 'module') {
        const m = doc.modules.find(x => x.id === c.key);
        if (c.kind === 'added') { if (m) { applied.push(c.id); continue; } insertAfter(doc.modules, clone(c.afterRaw as DModule), c.afterSibling); applied.push(c.id); continue; }
        if (!m) { if (c.kind === 'removed') { applied.push(c.id); continue; } bad(c, 'This module is no longer in the plan.'); continue; }
        if (c.kind === 'removed') { doc.modules = doc.modules.filter(x => x.id !== c.key); applied.push(c.id); continue; }
        if (c.kind === 'moved') { doc.modules = doc.modules.filter(x => x.id !== c.key); insertAfter(doc.modules, m, c.afterSibling); applied.push(c.id); continue; }
        if (!eq((m as any)[c.field], c.beforeRaw) && !eq((m as any)[c.field], c.afterRaw)) { bad(c, 'It was edited in the plan after this change was proposed.'); continue; }
        (m as any)[c.field] = c.afterRaw; applied.push(c.id); continue;
      }
      if (c.area === 'lesson') {
        const hit = findLesson(doc, c.key);
        if (c.kind === 'added') {
          if (hit) { applied.push(c.id); continue; }
          const target = doc.modules.find(x => x.id === c.toModule);
          if (!target) { bad(c, 'The module it goes into is no longer in the plan.'); continue; }
          insertAfter(target.lessons, clone(c.afterRaw as DLesson), c.afterSibling); applied.push(c.id); continue;
        }
        if (!hit) { if (c.kind === 'removed') { applied.push(c.id); continue; } bad(c, 'This lesson is no longer in the plan.'); continue; }
        if (c.kind === 'removed') { hit.m.lessons.splice(hit.i, 1); applied.push(c.id); continue; }
        if (c.kind === 'moved') {
          const target = doc.modules.find(x => x.id === c.toModule);
          if (!target) { bad(c, 'The module it moves to is no longer in the plan.'); continue; }
          hit.m.lessons.splice(hit.i, 1); insertAfter(target.lessons, hit.l, c.afterSibling); applied.push(c.id); continue;
        }
        if (!eq((hit.l as any)[c.field], c.beforeRaw) && !eq((hit.l as any)[c.field], c.afterRaw)) { bad(c, 'It was edited in the plan after this change was proposed.'); continue; }
        if (c.afterRaw === undefined) delete (hit.l as any)[c.field]; else (hit.l as any)[c.field] = c.afterRaw;
        applied.push(c.id); continue;
      }
      if (c.area === 'glossary') {
        const i = doc.glossary.findIndex(g => g.term.toLowerCase() === c.key);
        if (c.kind === 'added') { if (i < 0) doc.glossary.push(clone(c.afterRaw as any)); applied.push(c.id); continue; }
        if (i < 0) { if (c.kind === 'removed') { applied.push(c.id); continue; } bad(c, 'This term is no longer in the glossary.'); continue; }
        if (c.kind === 'removed') doc.glossary.splice(i, 1); else doc.glossary[i].definition = String(c.afterRaw);
        applied.push(c.id); continue;
      }
      if (c.area === 'note') {
        const i = doc.notes.findIndex(x => x.id === c.key);
        if (c.kind === 'added') { if (i < 0) doc.notes.push(clone(c.afterRaw as any)); applied.push(c.id); continue; }
        if (i < 0) { if (c.kind === 'removed') { applied.push(c.id); continue; } bad(c, 'This note is no longer in the plan.'); continue; }
        if (c.kind === 'removed') doc.notes.splice(i, 1); else (doc.notes[i] as any)[c.field] = c.afterRaw;
        applied.push(c.id); continue;
      }
    } catch { bad(c, 'It could not be applied.'); }
  }
  return { doc, applied, conflicts };
}

// ---------------------------------------------------------------- what a change affects (T9)
export interface AffectedLesson { planLessonId: string; lessonId: string; title: string; reasons: string[]; text: boolean; script: boolean; video: boolean }
export interface Affects {
  lessons: AffectedLesson[];
  quizzes: { moduleId: string; title: string; count: number }[];
  totals: { text: number; scripts: number; videos: number; quizzes: number };
}

/**
 * Lesson text, scripts, videos and quizzes that were built on something this change rewrites or removes. Order changes and wishes (video yes/no)
 * do not outdate anything. `before` is the plan the work was built on; `facts` is the real course (null while no course exists yet).
 */
export function affectsOf(changes: PlanChange[], before: DiscoveryDoc, facts: PlanFacts | null): Affects {
  const empty: Affects = { lessons: [], quizzes: [], totals: { text: 0, scripts: 0, videos: 0, quizzes: 0 } };
  if (!facts) return empty;
  const fact = new Map(facts.modules.flatMap(m => m.lessons.map(l => [l.id, l] as const)));
  const modFact = new Map(facts.modules.map(m => [m.id, m]));
  const hit = new Map<string, AffectedLesson>();
  const mark = (l: DLesson, why: string) => {
    if (!l.lessonId) return;
    const f = fact.get(l.lessonId); if (!f) return;
    const text = f.textChars >= MIN_LESSON_TEXT, script = !!f.draft, video = f.hasVideo;
    if (!text && !script && !video) return;
    const cur = hit.get(l.id) || { planLessonId: l.id, lessonId: l.lessonId, title: l.title, reasons: [], text, script, video };
    if (!cur.reasons.includes(why)) cur.reasons.push(why);
    hit.set(l.id, cur);
  };
  const lessonOf = new Map<string, DLesson>(); const moduleOf = new Map<string, DModule>();
  for (const m of before.modules) { moduleOf.set(m.id, m); for (const l of m.lessons) lessonOf.set(l.id, l); }
  const quizMods = new Map<string, { moduleId: string; title: string; count: number }>();
  const quiz = (m: DModule) => { const mf = m.moduleId ? modFact.get(m.moduleId) : undefined; if (mf && mf.quizzes > 0) quizMods.set(m.id, { moduleId: mf.id, title: m.title, count: mf.quizzes }); };

  for (const c of changes) {
    if (c.area === 'lesson') {
      const l = lessonOf.get(c.key); if (!l) continue;
      if (c.kind === 'removed') mark(l, 'the lesson is removed');
      else if (c.kind === 'changed' && CONTENT_FIELDS.has(c.field)) mark(l, `${c.field} changed`);
    } else if (c.area === 'module') {
      const m = moduleOf.get(c.key); if (!m) continue;
      if (c.kind === 'removed') { for (const l of m.lessons) mark(l, 'its module is removed'); quiz(m); }
      else if (c.kind === 'changed' && CONTENT_FIELDS.has(c.field)) { for (const l of m.lessons) mark(l, `the module ${c.field} changed`); quiz(m); }
    }
  }
  const lessons = [...hit.values()];
  const quizzes = [...quizMods.values()];
  return { lessons, quizzes, totals: { text: lessons.filter(l => l.text).length, scripts: lessons.filter(l => l.script).length, videos: lessons.filter(l => l.video).length, quizzes: quizzes.reduce((n, q) => n + q.count, 0) } };
}

// ---------------------------------------------------------------- a short fingerprint, so a rejected proposal is recognised when it comes again (T10)
export function fingerprint(changes: PlanChange[]): string {
  const s = JSON.stringify(changes.map(c => [c.kind, c.area, c.key, c.field, c.afterRaw ?? c.after, c.toModule ?? '', c.afterSibling ?? '']).sort());
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16).padStart(8, '0') + s.length.toString(16);
}

/** One line for the change log: "3 changed, 1 added". */
export function summarize(changes: PlanChange[]): string {
  if (!changes.length) return 'No changes';
  const by: Record<string, number> = {};
  for (const c of changes) by[c.kind] = (by[c.kind] || 0) + 1;
  return (['changed', 'added', 'removed', 'moved'] as const).filter(k => by[k]).map(k => `${by[k]} ${k}`).join(', ');
}

export type ChangeSource = 'sync-pull' | 'import' | 'ai' | 'lesson' | 'video' | 'mcp' | 'edit' | 'template' | 'extra';
export const SOURCE_NAMES: Record<ChangeSource, string> = { 'sync-pull': 'The course builder', import: 'An import', ai: 'The AI', lesson: 'A lesson edit', video: 'The video questions', mcp: 'An outside AI (MCP)', edit: 'A direct edit in the plan', template: 'A filled discovery template', extra: 'A decision on an extra section' };

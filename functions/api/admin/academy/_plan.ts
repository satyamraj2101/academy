// The discovery is the project plan of a course. This file compares the plan with the real course, works out what is done and what is not,
// and works out what must change to bring the course (or the plan) in line. Pure functions only (no database, no network), so every rule
// is unit-tested; discovery.ts collects the facts (_planDb.ts) and applies the result.
//
// How things are tied together: the plan holds the real ids (module.moduleId, lesson.lessonId). A quiz belongs to a module, an assignment
// and a video draft belong to a lesson, so everything else in the course reaches the plan through those two ids. Nothing is copied.

import { MIN_LESSON_TEXT, type ReviewState } from './_courseChecklist';
import { newId, lessonBody, type DiscoveryDoc, type DModule, type DLesson } from './_discovery';

// ---------------------------------------------------------------- what the course looks like (collected by _planDb.ts)
export interface LessonFact {
  id: string; title: string; sort: number; textChars: number; review: ReviewState;
  hasVideo: boolean; draft: string | null;           // newest video draft status for the lesson, if any
  assignments: number;
}
export interface ModuleFact { id: string; title: string; description: string; sort: number; quizzes: number; lessons: LessonFact[] }
export interface PlanFacts {
  course: { id: string; title: string; description: string; level: string; duration: string };
  modules: ModuleFact[];
}

// ---------------------------------------------------------------- defaults for what a lesson or module should have
export const wantsVideo = (l: DLesson) => l.wantVideo !== false;
export const wantsAssignment = (l: DLesson) => l.wantAssignment === true;
export const wantsQuiz = (m: DModule) => m.wantQuiz !== false;

// ---------------------------------------------------------------- the comparison
export type Stage = 'planned' | 'created' | 'written' | 'reviewed' | 'scripted' | 'video';
export type Drift = { field: 'title' | 'description' | 'order' | 'module'; plan: string; course: string };

export interface PlanLessonStatus {
  itemId: string; title: string; lessonId: string | null; stage: Stage; missing: string[]; complete: boolean; drift: Drift[];
  orphan: boolean;                                      // the plan points to a lesson that no longer exists
}
export interface PlanModuleStatus {
  itemId: string; title: string; moduleId: string | null; stage: 'planned' | 'building' | 'complete'; missing: string[]; complete: boolean; drift: Drift[];
  orphan: boolean; lessons: PlanLessonStatus[];
}
export interface ExtraItem { kind: 'module' | 'lesson'; id: string; title: string; moduleTitle?: string }
export interface PlanCompare {
  modules: PlanModuleStatus[]; extra: ExtraItem[];
  summary: { lessons: number; complete: number; percent: number; planned: number; drift: number; extra: number; orphans: number };
}

const ACTIVE_DRAFT = new Set(['review', 'approved', 'rendering', 'published']);

export function lessonStage(f: LessonFact | undefined): Stage {
  if (!f) return 'planned';
  if (f.hasVideo) return 'video';
  if (f.draft && ACTIVE_DRAFT.has(f.draft)) return 'scripted';
  if (f.textChars >= MIN_LESSON_TEXT && f.review === 'reviewed') return 'reviewed';
  if (f.textChars >= MIN_LESSON_TEXT) return 'written';
  return 'created';
}

const clip = (s: string, n = 60) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const same = (a: string, b: string) => (a || '').trim() === (b || '').trim();

export function comparePlan(doc: DiscoveryDoc, facts: PlanFacts): PlanCompare {
  const modFact = new Map(facts.modules.map(m => [m.id, m]));
  const lessonFact = new Map<string, { f: LessonFact; moduleId: string }>();
  for (const m of facts.modules) for (const l of m.lessons) lessonFact.set(l.id, { f: l, moduleId: m.id });

  // the order the course already has, among the modules the plan knows about
  const linkedMods = doc.modules.filter(m => m.moduleId && modFact.has(m.moduleId));
  const courseRank = new Map([...linkedMods].sort((a, b) => modFact.get(a.moduleId!)!.sort - modFact.get(b.moduleId!)!.sort).map((m, i) => [m.id, i]));
  const planRank = new Map(linkedMods.map((m, i) => [m.id, i]));

  const knownMods = new Set(doc.modules.map(m => m.moduleId).filter(Boolean) as string[]);
  const knownLessons = new Set(doc.modules.flatMap(m => m.lessons.map(l => l.lessonId)).filter(Boolean) as string[]);

  const modules: PlanModuleStatus[] = doc.modules.map(m => {
    const mf = m.moduleId ? modFact.get(m.moduleId) : undefined;
    const orphan = !!m.moduleId && !mf;
    const drift: Drift[] = [];
    if (mf) {
      if (!same(m.title, mf.title)) drift.push({ field: 'title', plan: clip(m.title), course: clip(mf.title) });
      if (!same(m.description, mf.description)) drift.push({ field: 'description', plan: clip(m.description), course: clip(mf.description) });
      if (planRank.get(m.id) !== courseRank.get(m.id)) drift.push({ field: 'order', plan: String((planRank.get(m.id) ?? 0) + 1), course: String((courseRank.get(m.id) ?? 0) + 1) });
    }

    const inModule = m.lessons.filter(l => l.lessonId && lessonFact.get(l.lessonId)?.moduleId === mf?.id);
    const lcRank = new Map([...inModule].sort((a, b) => lessonFact.get(a.lessonId!)!.f.sort - lessonFact.get(b.lessonId!)!.f.sort).map((l, i) => [l.id, i]));
    const lpRank = new Map(inModule.map((l, i) => [l.id, i]));

    const lessons: PlanLessonStatus[] = m.lessons.map(l => {
      const hit = l.lessonId ? lessonFact.get(l.lessonId) : undefined;
      const lorphan = !!l.lessonId && !hit;
      const ldrift: Drift[] = [];
      if (hit) {
        if (!same(l.title, hit.f.title)) ldrift.push({ field: 'title', plan: clip(l.title), course: clip(hit.f.title) });
        if (mf && hit.moduleId !== mf.id) ldrift.push({ field: 'module', plan: clip(m.title), course: clip(modFact.get(hit.moduleId)?.title || '') });
        else if (lpRank.get(l.id) !== lcRank.get(l.id)) ldrift.push({ field: 'order', plan: String((lpRank.get(l.id) ?? 0) + 1), course: String((lcRank.get(l.id) ?? 0) + 1) });
      }
      const f = hit?.f;
      const stage = lessonStage(f);
      const missing: string[] = [];
      if (!f) missing.push('lesson');
      else {
        if (f.textChars < MIN_LESSON_TEXT) missing.push('text');
        if (f.review !== 'reviewed') missing.push(f.review === 'stale' ? 'review again' : 'review');
        if (wantsVideo(l) && !f.hasVideo) missing.push('video');
        if (wantsAssignment(l) && f.assignments === 0) missing.push('assignment');
      }
      return { itemId: l.id, title: l.title, lessonId: hit ? l.lessonId! : null, stage, missing, complete: missing.length === 0, drift: ldrift, orphan: lorphan };
    });

    const missing: string[] = [];
    if (!mf) missing.push('module');
    else if (wantsQuiz(m) && mf.quizzes === 0) missing.push('quiz');
    const allDone = lessons.length > 0 && lessons.every(x => x.complete);
    const complete = !!mf && allDone && missing.length === 0;
    const stage = !mf ? 'planned' : complete ? 'complete' : 'building';
    return { itemId: m.id, title: m.title, moduleId: mf ? m.moduleId! : null, stage, missing, complete, drift, orphan, lessons };
  });

  const extra: ExtraItem[] = [];
  for (const mf of facts.modules) {
    if (!knownMods.has(mf.id)) extra.push({ kind: 'module', id: mf.id, title: mf.title });
    for (const lf of mf.lessons) if (!knownLessons.has(lf.id)) extra.push({ kind: 'lesson', id: lf.id, title: lf.title, moduleTitle: mf.title });
  }

  const all = modules.flatMap(m => m.lessons);
  const complete = all.filter(l => l.complete).length;
  return {
    modules, extra,
    summary: {
      lessons: all.length, complete, percent: all.length ? Math.round((complete / all.length) * 100) : 0,
      planned: all.filter(l => l.stage === 'planned').length,
      drift: modules.reduce((n, m) => n + m.drift.length + m.lessons.reduce((k, l) => k + l.drift.length, 0), 0),
      extra: extra.length,
      orphans: modules.filter(m => m.orphan).length + all.filter(l => l.orphan).length,
    },
  };
}

// ---------------------------------------------------------------- plan -> course
export type SyncOp =
  | { t: 'module.insert'; id: string; title: string; description: string; sort: number }
  | { t: 'module.update'; id: string; title: string; description: string; sort: number }
  | { t: 'lesson.insert'; id: string; moduleId: string; title: string; sort: number; body: string }
  | { t: 'lesson.update'; id: string; moduleId: string; title: string; sort: number };

export interface SyncResult { ops: SyncOp[]; doc: DiscoveryDoc; created: { modules: number; lessons: number }; updated: { modules: number; lessons: number }; notes: string[] }

/**
 * What must be written so the course matches the plan. Missing modules and lessons are created (with the same starter text a new course gets),
 * titles, descriptions and the order are updated, a lesson that was moved is moved back. Lesson text is never touched and nothing is deleted:
 * items that exist only in the course are reported as `extra` by comparePlan.
 */
export function planToCourse(doc: DiscoveryDoc, facts: PlanFacts, makeId: () => string = () => crypto.randomUUID()): SyncResult {
  const modFact = new Map(facts.modules.map(m => [m.id, m]));
  const lessonFact = new Map<string, LessonFact>();
  for (const m of facts.modules) for (const l of m.lessons) lessonFact.set(l.id, l);

  const next: DiscoveryDoc = JSON.parse(JSON.stringify(doc));
  const ops: SyncOp[] = [], notes: string[] = [];
  const created = { modules: 0, lessons: 0 }, updated = { modules: 0, lessons: 0 };

  next.modules.forEach((m, mi) => {
    let mf = m.moduleId ? modFact.get(m.moduleId) : undefined;
    if (m.moduleId && !mf) { notes.push(`"${m.title}" pointed to a module that no longer exists; it was created again.`); delete m.moduleId; }
    if (!mf) {
      const id = makeId(); m.moduleId = id; created.modules++;
      ops.push({ t: 'module.insert', id, title: m.title, description: m.description, sort: mi + 1 });
    } else if (!same(m.title, mf.title) || !same(m.description, mf.description) || mf.sort !== mi + 1) {
      updated.modules++;
      ops.push({ t: 'module.update', id: mf.id, title: m.title, description: m.description, sort: mi + 1 });
    }
    const moduleId = m.moduleId!;
    m.lessons.forEach((l, li) => {
      const lf = l.lessonId ? lessonFact.get(l.lessonId) : undefined;
      if (l.lessonId && !lf) { notes.push(`"${l.title}" pointed to a lesson that no longer exists; it was created again.`); delete l.lessonId; }
      if (!lf) {
        const id = makeId(); l.lessonId = id; created.lessons++;
        ops.push({ t: 'lesson.insert', id, moduleId, title: l.title, sort: li + 1, body: lessonBody(l, m) });
      } else {
        const where = facts.modules.find(x => x.lessons.some(y => y.id === lf.id));
        if (!same(l.title, lf.title) || lf.sort !== li + 1 || where?.id !== moduleId) {
          updated.lessons++;
          ops.push({ t: 'lesson.update', id: lf.id, moduleId, title: l.title, sort: li + 1 });
        }
      }
    });
  });
  return { ops, doc: next, created, updated, notes };
}

// ---------------------------------------------------------------- course -> plan
export interface PullResult { doc: DiscoveryDoc; added: { modules: number; lessons: number }; updated: number; notes: string[] }

/**
 * Brings the plan in line with the course: modules and lessons that exist only in the course are added to the plan (so the plan never hides
 * work), titles, descriptions and the order follow the course, and links to deleted things are removed. Used to give a course that was made
 * without a discovery its plan, and to accept changes someone made in the course builder.
 */
export function courseToPlan(doc: DiscoveryDoc, facts: PlanFacts): PullResult {
  const next: DiscoveryDoc = JSON.parse(JSON.stringify(doc));
  const notes: string[] = [];
  const added = { modules: 0, lessons: 0 };
  let updated = 0;
  const modFact = new Map(facts.modules.map(m => [m.id, m]));
  const where = new Map<string, string>();                    // lessonId -> module fact id
  for (const m of facts.modules) for (const l of m.lessons) where.set(l.id, m.id);

  // 1. unlink what no longer exists
  for (const m of next.modules) {
    if (m.moduleId && !modFact.has(m.moduleId)) { delete m.moduleId; notes.push(`"${m.title}" no longer exists in the course; it is kept in the plan, unlinked.`); }
    for (const l of m.lessons) if (l.lessonId && !where.has(l.lessonId)) { delete l.lessonId; notes.push(`"${l.title}" no longer exists in the course; it is kept in the plan, unlinked.`); }
  }

  // 2. take titles and descriptions from the course; move lessons to the module they are in now
  const byModule = new Map(next.modules.filter(m => m.moduleId).map(m => [m.moduleId!, m]));
  const planLessons = new Map<string, DLesson>();
  for (const m of next.modules) for (const l of m.lessons) if (l.lessonId) planLessons.set(l.lessonId, l);
  for (const m of next.modules) {
    const mf = m.moduleId ? modFact.get(m.moduleId) : undefined;
    if (!mf) continue;
    if (!same(m.title, mf.title)) { m.title = mf.title; updated++; }
    if (mf.description && !same(m.description, mf.description)) { m.description = mf.description; updated++; }
  }
  for (const m of next.modules) m.lessons = m.lessons.filter(l => {
    const w = l.lessonId ? where.get(l.lessonId) : undefined;
    return !(w && m.moduleId && w !== m.moduleId && byModule.has(w));      // moved: it is re-added under its new module below
  });
  for (const mf of facts.modules) {
    let m = byModule.get(mf.id);
    if (!m) {
      m = { id: newId('mod'), moduleId: mf.id, title: mf.title, description: mf.description || '', objectives: [], lessons: [] };
      next.modules.push(m); byModule.set(mf.id, m); added.modules++;
    }
    for (const lf of mf.lessons) {
      const have = planLessons.get(lf.id);
      if (have) {
        if (!same(have.title, lf.title)) { have.title = lf.title; updated++; }
        if (!m.lessons.includes(have)) m.lessons.push(have);
      } else {
        const nl: DLesson = { id: newId('les'), lessonId: lf.id, title: lf.title, summary: '', objectives: [], keyPoints: [], mistake: '', example: '', include: '', notes: '', resourceIds: [] };
        m.lessons.push(nl); planLessons.set(lf.id, nl); added.lessons++;
      }
    }
    // the course decides the order
    const rank = new Map(mf.lessons.map((l, i) => [l.id, i]));
    m.lessons.sort((a, b) => (rank.get(a.lessonId || '') ?? 1e6) - (rank.get(b.lessonId || '') ?? 1e6));
  }
  const mrank = new Map(facts.modules.map((m, i) => [m.id, i]));
  next.modules.sort((a, b) => (mrank.get(a.moduleId || '') ?? 1e6) - (mrank.get(b.moduleId || '') ?? 1e6));

  // 3. a plan made from a course that has no brief yet takes the basics from the course
  const c = facts.course, b = next.brief;
  if (!b.topic && c.title) { b.topic = c.title.slice(0, 200); }
  if (!b.goal && c.description) { b.goal = c.description.slice(0, 1500); }
  if (!b.duration && c.duration) { b.duration = c.duration.slice(0, 60); }
  if (c.level && (b.level === 'Beginner' || !b.level) && c.level !== b.level) b.level = c.level;
  return { doc: next, added, updated, notes };
}

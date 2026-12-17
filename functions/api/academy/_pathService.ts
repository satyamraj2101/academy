// "Your path": loads the student's answers, the live courses and their progress, builds the order with the rules, and attaches the
// one-line reason to each course. The reason is written by a model once per student per set of answers and kept in the database;
// when no model answers, the rules write a plain sentence instead. Nothing here reorders lessons inside a course.
import { courseProgress } from './_courseCompletion';
import { liveCourseSql } from './_courseVisibility';
import { answersOf, type OnboardingState } from './_onboardingState';
import { PATH_VERSION } from './_pathConfig';
import { answersKey, buildPath, fallbackReason, parseReasons, reasonPrompt, studentLevel, type PathAnswers, type PathCourse, type PathItem } from './_pathRules';

export type ReasonWriter = (prompt: string) => Promise<string>;

/** Reasons a model may write for one student in one day (a stray loop must not spend the free tier). */
export const REASON_DAILY_CAP = 3;
/** A sentence written by the rules is offered to a model again after this long. */
const RETRY_AFTER_MS = 24 * 3600 * 1000;
/** How many courses get a written reason: the ones the card shows. */
export const REASON_COUNT = 3;

export async function loadOnboarding(db: D1Database, userId: string): Promise<OnboardingState | null> {
  const row = await db.prepare('SELECT status, step, role, goal, experience, diagnostic_json FROM academy_onboarding WHERE user_id = ?').bind(userId).first() as any;
  if (!row) return null;
  let diagnostic: Record<string, number> | null = null;
  try { diagnostic = row.diagnostic_json ? JSON.parse(row.diagnostic_json) : null; } catch { diagnostic = null; }
  return { status: row.status, step: row.step, role: row.role, goal: row.goal, experience: row.experience, diagnostic };
}

export async function saveOnboarding(db: D1Database, userId: string, s: OnboardingState): Promise<void> {
  const now = new Date().toISOString();
  await db.prepare(`
    INSERT INTO academy_onboarding (user_id, status, step, role, goal, experience, diagnostic_json, started_at, updated_at, completed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET status = excluded.status, step = excluded.step, role = excluded.role, goal = excluded.goal,
      experience = excluded.experience, diagnostic_json = excluded.diagnostic_json, updated_at = excluded.updated_at,
      completed_at = CASE WHEN excluded.status = 'done' THEN COALESCE(academy_onboarding.completed_at, excluded.updated_at) ELSE academy_onboarding.completed_at END
  `).bind(userId, s.status, s.step, s.role, s.goal, s.experience, s.diagnostic ? JSON.stringify(s.diagnostic) : null, now, now, s.status === 'done' ? now : null).run();
}

export async function countEnrollments(db: D1Database, userId: string): Promise<number> {
  const r = await db.prepare(`SELECT COUNT(*) AS n FROM academy_enrollments WHERE user_id = ? AND status = 'active'`).bind(userId).first() as any;
  return Number(r?.n) || 0;
}

interface Loaded { courses: (PathCourse & { image: string | null; duration: string | null; level: string | null; lesson_count: number })[]; completed: Set<string>; progress: Map<string, { done: number; total: number; percent: number; enrolled: boolean }>; curated: Record<string, number> }

export async function loadPathData(db: D1Database, userId: string): Promise<Loaded> {
  const { results } = await db.prepare(`
    SELECT c.id, c.title, c.subtitle, c.category, c.level, c.duration, c.price_usd, c.image_url AS image,
           (SELECT COUNT(*) FROM academy_lessons l JOIN academy_modules m ON l.module_id = m.id WHERE m.course_id = c.id AND m.is_published = 1 AND l.is_published = 1) AS lesson_count,
           (SELECT json_group_array(json_object('courseId', p.prerequisite_course_id, 'enforcement', p.enforcement)) FROM academy_course_prerequisites p WHERE p.course_id = c.id) AS prereq_json
    FROM academy_courses c WHERE ${liveCourseSql('c')}
  `).all() as any;
  const courses = (results as any[]).map(r => ({
    id: r.id, title: r.title, subtitle: r.subtitle, category: r.category, level: r.level, duration: r.duration, price_usd: r.price_usd, image: r.image,
    lesson_count: Number(r.lesson_count) || 0,
    prerequisites: r.prereq_json ? JSON.parse(r.prereq_json) : [],
  }));
  // Only courses that have lessons can be a step.
  const usable = courses.filter(c => c.lesson_count > 0);

  const { results: enr } = await db.prepare(`
    SELECT e.course_id,
      (SELECT COUNT(*) FROM academy_lessons l JOIN academy_modules m ON l.module_id = m.id WHERE m.course_id = e.course_id AND l.is_published = 1 AND m.is_published = 1) AS total,
      (SELECT COUNT(*) FROM academy_lessons l JOIN academy_modules m ON l.module_id = m.id
         JOIN academy_lesson_progress p ON p.lesson_id = l.id AND p.user_id = e.user_id AND p.completed = 1
         WHERE m.course_id = e.course_id AND l.is_published = 1 AND m.is_published = 1) AS done
    FROM academy_enrollments e WHERE e.user_id = ? AND e.status = 'active'
  `).bind(userId).all() as any;
  const progress = new Map<string, { done: number; total: number; percent: number; enrolled: boolean }>();
  const completed = new Set<string>();
  for (const e of enr as any[]) {
    const p = courseProgress({ total: Number(e.total) || 0, done: Number(e.done) || 0 });
    progress.set(e.course_id, { done: p.done, total: p.total, percent: p.percent, enrolled: true });
    if (p.status === 'complete') completed.add(e.course_id);
  }

  // The curated learning paths (academy_learning_paths) only settle ties: courses an admin put in a path keep that order among themselves.
  const curated: Record<string, number> = {};
  try {
    const { results: lp } = await db.prepare('SELECT course_id, sequence_order FROM academy_learning_path_courses ORDER BY sequence_order').all() as any;
    for (const r of lp as any[]) if (curated[r.course_id] === undefined) curated[r.course_id] = Number(r.sequence_order) || 0;
  } catch { /* the table is optional */ }
  return { courses: usable, completed, progress, curated };
}

async function storedReasons(db: D1Database, userId: string, key: string): Promise<Map<string, { reason: string; source: string; created_at: string }>> {
  const { results } = await db.prepare('SELECT course_id, reason, source, created_at FROM academy_path_reasons WHERE user_id = ? AND answers_key = ?').bind(userId, key).all() as any;
  return new Map((results as any[]).map(r => [r.course_id, r]));
}

async function saveReason(db: D1Database, userId: string, courseId: string, key: string, reason: string, source: 'model' | 'rules') {
  await db.prepare(`
    INSERT INTO academy_path_reasons (user_id, course_id, answers_key, reason, source, created_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, course_id) DO UPDATE SET answers_key = excluded.answers_key, reason = excluded.reason, source = excluded.source, created_at = excluded.created_at
  `).bind(userId, courseId, key, reason, source, new Date().toISOString()).run();
}

export interface PathCard {
  courseId: string; title: string; level: string | null; duration: string | null; image: string | null; free: boolean;
  position: number; state: PathItem['state']; reason: string; reasonSource: 'model' | 'rules';
  enrolled: boolean; percent: number; lessonsDone: number; lessonsTotal: number;
}

export interface YourPath {
  hasPath: boolean;
  /** 'in_progress' | 'skipped' | 'done' | 'none' */
  onboarding: OnboardingState['status'] | 'none';
  answers: PathAnswers | null;
  version: number;
  level: number | null;
  items: PathCard[];
  /** The next step, or null when every course on the path is done. */
  next: PathCard | null;
  doneCount: number;
}

export interface PathDeps {
  writeReasons?: ReasonWriter;
  /** Counts the model tries per student per day. Without it the cap is not enforced (tests). */
  quota?: { used: () => Promise<number>; bump: () => Promise<void> };
  now?: () => number;
}

/** Builds the student's path. The one-line reasons are the only thing that may call a model, and only for the first few courses. */
export async function getYourPath(db: D1Database, userId: string, deps: PathDeps = {}): Promise<YourPath> {
  const state = await loadOnboarding(db, userId);
  const answers = state ? answersOf(state) : null;
  const base: YourPath = { hasPath: false, onboarding: state?.status ?? 'none', answers, version: PATH_VERSION, level: null, items: [], next: null, doneCount: 0 };
  if (!answers) return base;

  const data = await loadPathData(db, userId);
  const path = buildPath({ answers, courses: data.courses, completedIds: data.completed, curated: data.curated });
  if (!path.length) return { ...base, hasPath: false, level: studentLevel(answers) };

  const key = answersKey(answers);
  const byId = new Map(data.courses.map(c => [c.id, c]));
  const stored = await storedReasons(db, userId, key);
  const now = (deps.now ?? Date.now)();

  // Reasons for the first few courses: take the saved ones, write the missing ones (and retry old rules-written ones) in one model call.
  const top = path.slice(0, REASON_COUNT);
  const need = top.filter(it => { const s = stored.get(it.courseId); return !s || (s.source === 'rules' && now - Date.parse(s.created_at) > RETRY_AFTER_MS); });
  if (need.length) {
    let written: string[] | null = null;
    if (deps.writeReasons && (!deps.quota || (await deps.quota.used()) < REASON_DAILY_CAP)) {
      try {
        if (deps.quota) await deps.quota.bump();
        written = parseReasons(await deps.writeReasons(reasonPrompt(answers, top.map(it => byId.get(it.courseId)!))), top.length);
      } catch { written = null; }
    }
    for (const it of need) {
      const idx = top.indexOf(it);
      const c = byId.get(it.courseId)!;
      if (written) { await saveReason(db, userId, it.courseId, key, written[idx], 'model'); stored.set(it.courseId, { reason: written[idx], source: 'model', created_at: new Date(now).toISOString() }); }
      else if (!stored.get(it.courseId)) { const r = fallbackReason(answers, c, it.position); await saveReason(db, userId, it.courseId, key, r, 'rules'); stored.set(it.courseId, { reason: r, source: 'rules', created_at: new Date(now).toISOString() }); }
    }
  }

  const items: PathCard[] = path.map(it => {
    const c = byId.get(it.courseId)!;
    const pr = data.progress.get(it.courseId);
    const s = stored.get(it.courseId);
    return {
      courseId: it.courseId, title: c.title, level: c.level ?? null, duration: c.duration ?? null, image: c.image ?? null, free: !c.price_usd,
      position: it.position, state: it.state,
      reason: s?.reason || fallbackReason(answers, c, it.position), reasonSource: s?.source === 'model' ? 'model' : 'rules',
      enrolled: !!pr?.enrolled, percent: pr?.percent ?? 0, lessonsDone: pr?.done ?? 0, lessonsTotal: pr?.total ?? c.lesson_count,
    };
  });
  return { ...base, hasPath: true, level: studentLevel(answers), items, next: items.find(i => i.state === 'current') ?? null, doneCount: items.filter(i => i.state === 'done').length };
}

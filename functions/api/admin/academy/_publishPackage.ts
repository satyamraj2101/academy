// A course as a locked snapshot (P2) that moves from dev to prod (P1, P6): built from the database, checked, compared with what is live (P3) and
// applied on approval with ids kept (P9). This file ships in BOTH builds, so it must not import studio code and must only touch course tables.

export const PACKAGE_SCHEMA = 2;

export interface PkgMedia { key: string; size: number | null; sha256: string | null }
export interface CoursePackage {
  manifest: { schema: number; courseId: string; version: number; builtAt: string; builtBy: string; devCommit: string; requires: { blockTypes: string[] }; counts: { modules: number; lessons: number; blocks: number; quizzes: number; questions: number; media: number } };
  course: Record<string, any>;
  modules: Record<string, any>[];
  lessons: Record<string, any>[];
  blocks: Record<string, any>[];
  quizzes: (Record<string, any> & { questions: Record<string, any>[] })[];
  assignments: Record<string, any>[];
  prerequisites: Record<string, any>[];
  /** The approved asset pack (cover, text, share text), made on the creation side (A1-A6). */
  assets: Record<string, any>[];
  /** The AI study aids an author APPROVED (explanations, recaps, recall questions, hints). Drafts and rejected ones never travel. Absent in older packages. */
  studyAids?: Record<string, any>[];
  /** What dev attested when it was built: the plan version, the review state. Prod records it, it cannot verify it. */
  attest: Record<string, any>;
  media: PkgMedia[];
  checksum: string;
}

const COURSE_COLS = ['id', 'title', 'description', 'long_description', 'level', 'duration', 'price_usd', 'price_inr', 'image_url', 'category', 'platforms', 'instructor_id',
  'has_certification', 'certification_name', 'subtitle', 'keywords', 'language_tags', 'banner_url', 'thumbnail_url', 'promo_card_url', 'passing_score_overall', 'grading_policy_json', 'page_json'];
const MODULE_COLS = ['id', 'course_id', 'title', 'description', 'sort_order', 'drip_days', 'unlock_date'];
const LESSON_COLS = ['id', 'module_id', 'title', 'content_type', 'content_body', 'video_url', 'video_duration_minutes', 'pdf_url', 'sort_order', 'is_preview', 'drip_days', 'unlock_date'];
const BLOCK_COLS = ['id', 'lesson_id', 'section_type', 'sort_order', 'content', 'is_mandatory'];
const QUIZ_COLS = ['id', 'course_id', 'module_id', 'title', 'passing_score', 'max_attempts', 'time_limit_minutes', 'is_certification_exam'];
const QUESTION_COLS = ['id', 'quiz_id', 'question_text', 'question_type', 'options', 'correct_answer', 'explanation', 'points', 'sort_order'];
const ASSIGNMENT_COLS = ['id', 'lesson_id', 'prompt_text', 'submission_type', 'max_score'];
import { PACKAGE_COLS as STUDY_AID_COLS, APPROVED as STUDY_AID_APPROVED } from '../../academy/_studyAids';
export const COLS = { STUDY_AID_COLS, COURSE_COLS, MODULE_COLS, LESSON_COLS, BLOCK_COLS, QUIZ_COLS, QUESTION_COLS, ASSIGNMENT_COLS };

const pick = (row: any, cols: string[]) => Object.fromEntries(cols.map(c => [c, row?.[c] ?? null]));

/** JSON with keys in a fixed order, so the same content always gives the same checksum. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v as object).sort().map(k => `${JSON.stringify(k)}:${canonical((v as any)[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}
export async function sha256Hex(text: string | ArrayBuffer): Promise<string> {
  const data = typeof text === 'string' ? new TextEncoder().encode(text) : text;
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(b => b.toString(16).padStart(2, '0')).join('');
}
export const checksumOf = (pkg: Omit<CoursePackage, 'checksum'> | CoursePackage) => { const { checksum: _c, ...rest } = pkg as any; return sha256Hex(canonical(rest)); };

/** The files a course points to: every /api/assets/<key> in its fields and blocks. */
export function mediaKeysOf(parts: unknown[]): string[] {
  const keys = new Set<string>();
  const re = /\/api\/assets\/([A-Za-z0-9._~%\/-]+)/g;
  for (const p of parts) for (const m of JSON.stringify(p ?? '').matchAll(re)) keys.add(decodeURIComponent(m[1].replace(/\\+$/, '')));
  return [...keys].sort();
}

export interface BuildOptions {
  version: number; by: string; devCommit?: string;
  /** Size and hash of a stored file, when the caller can read the bucket. */
  mediaInfo?: (key: string) => Promise<{ size: number; sha256: string } | null>;
  assets?: Record<string, any>[]; attest?: Record<string, any>;
}

/** Builds the package of one course from the database (dev when publishing, prod before applying, to keep the state it replaces). Null when there is no such course. */
export async function buildPackage(db: D1Database, courseId: string, o: BuildOptions): Promise<CoursePackage | null> {
  const course = await db.prepare('SELECT * FROM academy_courses WHERE id = ?').bind(courseId).first() as any;
  if (!course) return null;
  const all = async (sql: string, ...b: unknown[]) => (((await db.prepare(sql).bind(...b).all()).results || []) as any[]);
  const modules = (await all('SELECT * FROM academy_modules WHERE course_id = ? AND COALESCE(is_published, 1) = 1 ORDER BY sort_order, id', courseId)).map(r => pick(r, MODULE_COLS));
  const lessons = (await all('SELECT l.* FROM academy_lessons l JOIN academy_modules m ON m.id = l.module_id WHERE m.course_id = ? AND COALESCE(l.is_published, 1) = 1 AND COALESCE(m.is_published, 1) = 1 ORDER BY m.sort_order, l.sort_order, l.id', courseId)).map(r => pick(r, LESSON_COLS));
  const lessonIds = new Set(lessons.map(l => l.id));
  const blocks = (await all('SELECT s.* FROM academy_lesson_sections s JOIN academy_lessons l ON l.id = s.lesson_id JOIN academy_modules m ON m.id = l.module_id WHERE m.course_id = ? ORDER BY s.lesson_id, s.sort_order, s.id', courseId)).filter(b => lessonIds.has(b.lesson_id)).map(r => pick(r, BLOCK_COLS));
  const quizRows = await all('SELECT * FROM academy_quizzes WHERE course_id = ? ORDER BY module_id, id', courseId);
  const quizzes: CoursePackage['quizzes'] = [];
  for (const q of quizRows) quizzes.push({ ...pick(q, QUIZ_COLS), questions: (await all('SELECT * FROM academy_quiz_questions WHERE quiz_id = ? ORDER BY sort_order, id', q.id)).map(r => pick(r, QUESTION_COLS)) });
  const assignments = (await all('SELECT a.* FROM academy_assignments a JOIN academy_lessons l ON l.id = a.lesson_id JOIN academy_modules m ON m.id = l.module_id WHERE m.course_id = ? ORDER BY a.id', courseId)).filter(a => lessonIds.has(a.lesson_id)).map(r => pick(r, ASSIGNMENT_COLS));
  const prerequisites = (await all('SELECT prerequisite_course_id, enforcement FROM academy_course_prerequisites WHERE course_id = ? ORDER BY prerequisite_course_id', courseId)).map(r => ({ prerequisite_course_id: r.prerequisite_course_id, enforcement: r.enforcement }));

  // approved study aids only; a database without the table yet (migration not applied) just has none
  let studyAids: Record<string, any>[] | null = null;
  try { studyAids = (await all('SELECT * FROM academy_study_aids WHERE course_id = ? AND status = ? ORDER BY lesson_id, kind, ref_id', courseId, STUDY_AID_APPROVED)).filter(a => lessonIds.has(a.lesson_id)).map(r => pick(r, [...STUDY_AID_COLS])); } catch { studyAids = null; }

  const courseOut = pick(course, COURSE_COLS);
  const keys = mediaKeysOf([courseOut, lessons, blocks, o.assets || []]);
  const media: PkgMedia[] = [];
  for (const key of keys) { const info = o.mediaInfo ? await o.mediaInfo(key).catch(() => null) : null; media.push({ key, size: info?.size ?? null, sha256: info?.sha256 ?? null }); }

  const body: Omit<CoursePackage, 'checksum'> = {
    manifest: {
      schema: PACKAGE_SCHEMA, courseId, version: o.version, builtAt: new Date().toISOString(), builtBy: o.by, devCommit: o.devCommit || '',
      requires: { blockTypes: [...new Set(blocks.map(b => String(b.section_type)))].sort() },
      counts: { modules: modules.length, lessons: lessons.length, blocks: blocks.length, quizzes: quizzes.length, questions: quizzes.reduce((n, q) => n + q.questions.length, 0), media: media.length },
    },
    course: courseOut, modules, lessons, blocks, quizzes, assignments, prerequisites, assets: o.assets || [], ...(studyAids ? { studyAids } : {}), attest: o.attest || {}, media,
  };
  return { ...body, checksum: await checksumOf(body) };
}

/** Is this a package this code can read, and is it intact? Returns the problems, empty when it is fine. */
export async function validatePackage(pkg: any, supported: { blockTypes?: Set<string> } = {}): Promise<string[]> {
  const out: string[] = [];
  if (!pkg || typeof pkg !== 'object') return ['The package could not be read.'];
  if (pkg.manifest?.schema !== PACKAGE_SCHEMA) return [`The package format is version ${pkg.manifest?.schema ?? 'unknown'}; this site reads version ${PACKAGE_SCHEMA}.`];
  for (const k of ['course', 'modules', 'lessons', 'blocks', 'quizzes', 'media'] as const) if (pkg[k] === undefined) out.push(`The package has no "${k}" part.`);
  if (out.length) return out;
  if (!pkg.course?.id || pkg.course.id !== pkg.manifest.courseId) out.push('The course in the package does not match its manifest.');
  if (!Array.isArray(pkg.modules) || !Array.isArray(pkg.lessons)) out.push('Modules and lessons must be lists.');
  if (typeof pkg.checksum !== 'string' || pkg.checksum !== await checksumOf(pkg)) out.push('The package was changed after it was built: its checksum does not match.');
  if (supported.blockTypes) {
    const unknown = (pkg.manifest.requires?.blockTypes || []).filter((t: string) => !supported.blockTypes!.has(t));
    if (unknown.length) out.push(`The course uses lesson block types this site cannot show yet: ${unknown.join(', ')}. Deploy the newer dev code to prod first.`);
  }
  const lessonIds = new Set((pkg.lessons || []).map((l: any) => l.id)), moduleIds = new Set((pkg.modules || []).map((m: any) => m.id));
  for (const l of pkg.lessons || []) if (!moduleIds.has(l.module_id)) out.push(`Lesson "${l.title}" points to a module that is not in the package.`);
  for (const b of pkg.blocks || []) if (!lessonIds.has(b.lesson_id)) out.push('A lesson block points to a lesson that is not in the package.');
  return out.slice(0, 10);
}

// ---------------------------------------------------------------- what changed against the live version (P3)
export interface PackageDiff {
  first: boolean;
  course: { field: string; before: string; after: string }[];
  modules: { added: string[]; removed: string[]; changed: string[] };
  lessons: { added: string[]; removed: string[]; changed: string[]; moved: string[] };
  quizzes: { added: string[]; removed: string[]; changed: string[] };
  media: { added: number; replaced: string[]; removed: number };
  /** Lessons whose video file was replaced: watch position in that video starts again, lesson completion is kept (P15). */
  replacedVideos: string[];
  empty: boolean;
}
const show = (v: unknown) => { const s = v === null || v === undefined ? '' : String(v); return s.length > 120 ? s.slice(0, 119) + '…' : s; };

export function diffPackages(live: CoursePackage | null, next: CoursePackage): PackageDiff {
  const d: PackageDiff = { first: !live, course: [], modules: { added: [], removed: [], changed: [] }, lessons: { added: [], removed: [], changed: [], moved: [] }, quizzes: { added: [], removed: [], changed: [] }, media: { added: 0, replaced: [], removed: 0 }, replacedVideos: [], empty: false };
  const byId = <T extends Record<string, any>>(l: T[]) => new Map<string, T>(l.map(x => [x.id as string, x]));
  if (!live) {
    d.modules.added = next.modules.map(m => m.title); d.lessons.added = next.lessons.map(l => l.title); d.quizzes.added = next.quizzes.map(q => q.title); d.media.added = next.media.length;
    return d;
  }
  for (const f of Object.keys(next.course)) if (canonical(live.course[f]) !== canonical(next.course[f])) d.course.push({ field: f, before: show(live.course[f]), after: show(next.course[f]) });
  const lm = byId(live.modules), nm = byId(next.modules);
  for (const [id, m] of nm) { const o = lm.get(id); if (!o) d.modules.added.push(m.title); else if (canonical(o) !== canonical(m)) d.modules.changed.push(m.title); }
  for (const [id, m] of lm) if (!nm.has(id)) d.modules.removed.push(m.title);
  const ll = byId(live.lessons), nl = byId(next.lessons);
  const blocksOf = (p: CoursePackage) => { const g = new Map<string, any[]>(); for (const b of p.blocks) (g.get(b.lesson_id) || g.set(b.lesson_id, []).get(b.lesson_id)!).push({ t: b.section_type, c: b.content, m: b.is_mandatory, i: b.id }); return g; };
  const lb = blocksOf(live), nb = blocksOf(next);
  for (const [id, l] of nl) {
    const o = ll.get(id);
    if (!o) { d.lessons.added.push(l.title); continue; }
    if (o.module_id !== l.module_id || o.sort_order !== l.sort_order) d.lessons.moved.push(l.title);
    const sameFields = canonical({ ...o, module_id: 0, sort_order: 0 }) === canonical({ ...l, module_id: 0, sort_order: 0 });
    if (!sameFields || canonical(lb.get(id) || []) !== canonical(nb.get(id) || [])) d.lessons.changed.push(l.title);
  }
  for (const [id, l] of ll) if (!nl.has(id)) d.lessons.removed.push(l.title);
  const lq = byId(live.quizzes), nq = byId(next.quizzes);
  for (const [id, q] of nq) { const o = lq.get(id); if (!o) d.quizzes.added.push(q.title); else if (canonical(o) !== canonical(q)) d.quizzes.changed.push(q.title); }
  for (const [id, q] of lq) if (!nq.has(id)) d.quizzes.removed.push(q.title);
  const liveKeys = new Map(live.media.map(m => [m.key, m])), nextKeys = new Map(next.media.map(m => [m.key, m]));
  for (const [k, m] of nextKeys) { const o = liveKeys.get(k); if (!o) d.media.added++; else if (o.sha256 && m.sha256 && o.sha256 !== m.sha256) d.media.replaced.push(k); }
  d.media.removed = [...liveKeys.keys()].filter(k => !nextKeys.has(k)).length;
  // a lesson whose video block now points to a different file
  const videoSrc = (p: CoursePackage) => { const g = new Map<string, string>(); for (const b of p.blocks) if (b.section_type === 'interactive_video') { try { g.set(b.lesson_id, String(JSON.parse(b.content)?.videoId || JSON.parse(b.content)?.src || '')); } catch { /* not readable */ } } return g; };
  const lv = videoSrc(live), nv = videoSrc(next);
  for (const [lid, src] of nv) if (lv.has(lid) && lv.get(lid) !== src) d.replacedVideos.push(nl.get(lid)?.title || lid);
  d.empty = !d.course.length && ![d.modules, d.lessons, d.quizzes].some(g => Object.values(g).some(a => (a as string[]).length)) && !d.media.added && !d.media.replaced.length && !d.media.removed;
  return d;
}

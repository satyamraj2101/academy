// Turns a student's answers into a course order. Pure functions and no model: the rules are the ones in _pathConfig.ts.
// The one-line reason shown next to a course is written by a model, but only from the facts built here (see reasonPrompt), and
// the rules write a plain sentence of their own when the model is missing or answers badly.
import {
  DIAGNOSTIC, DIAGNOSTIC_LEVEL_AT, EXPERIENCES, EXPERIENCE_LEVEL, FREE_FIRST_BONUS, GOALS, GOAL_WEIGHTS, LEVEL_FIT, PATH_LENGTH, PATH_VERSION,
  ROLES, ROLE_WEIGHTS, TOPIC_WORDS,
  type ExperienceId, type GoalId, type LevelId, type RoleId, type TopicId,
} from './_pathConfig';

export interface PathAnswers { role: RoleId; goal: GoalId; experience: ExperienceId; /** question id -> chosen option index */ diagnostic?: Record<string, number> | null }

export interface PathCourse {
  id: string; title: string; subtitle?: string | null; category?: string | null; level?: string | null; price_usd?: number | null;
  /** Courses that must be finished first. */
  prerequisites?: { courseId: string; enforcement?: string }[];
}

export interface PathItem {
  courseId: string; position: number; score: number; topics: TopicId[]; done: boolean;
  /** 'done' | 'current' (the next step) | 'upcoming' */
  state: 'done' | 'current' | 'upcoming';
}

const has = <T extends string>(list: { id: T }[], id: unknown): id is T => list.some(x => x.id === id);

/** Checks the three required answers (and the optional check) and returns clean ones, or the first problem in plain words. */
export function parseAnswers(input: any): { ok: true; answers: PathAnswers } | { ok: false; error: string } {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Answers are missing' };
  if (!has(ROLES, input.role)) return { ok: false, error: 'Pick the role that fits you best' };
  if (!has(GOALS, input.goal)) return { ok: false, error: 'Pick a goal' };
  if (!has(EXPERIENCES, input.experience)) return { ok: false, error: 'Pick your experience' };
  let diagnostic: Record<string, number> | null = null;
  if (input.diagnostic != null) {
    if (typeof input.diagnostic !== 'object') return { ok: false, error: 'The quick check answers are not valid' };
    diagnostic = {};
    for (const q of DIAGNOSTIC) {
      const v = (input.diagnostic as any)[q.id];
      if (v === undefined || v === null) continue;
      if (!Number.isInteger(v) || v < 0 || v >= q.options.length) return { ok: false, error: 'The quick check answers are not valid' };
      diagnostic[q.id] = v;
    }
    if (!Object.keys(diagnostic).length) diagnostic = null;
  }
  return { ok: true, answers: { role: input.role, goal: input.goal, experience: input.experience, diagnostic } };
}

/** How many of the five check questions were answered right, and out of how many were answered. */
export function scoreDiagnostic(diagnostic: Record<string, number> | null | undefined): { right: number; answered: number; total: number } {
  const total = DIAGNOSTIC.length;
  if (!diagnostic) return { right: 0, answered: 0, total };
  let right = 0, answered = 0;
  for (const q of DIAGNOSTIC) {
    if (diagnostic[q.id] === undefined) continue;
    answered++;
    if (diagnostic[q.id] === q.answer) right++;
  }
  return { right, answered, total };
}

/** The student's level: 0 beginner, 1 intermediate, 2 advanced. Experience, nudged by the check when all five were answered. */
export function studentLevel(a: PathAnswers): number {
  const base = EXPERIENCE_LEVEL[a.experience];
  const d = scoreDiagnostic(a.diagnostic);
  if (d.answered < d.total) return base;
  const fromCheck = d.right >= DIAGNOSTIC_LEVEL_AT.advanced ? 2 : d.right >= DIAGNOSTIC_LEVEL_AT.intermediate ? 1 : 0;
  return Math.max(0, Math.min(2, Math.round((base + fromCheck) / 2)));
}

/** The topics a course is about, from the words in its title, subtitle and category. */
export function courseTopics(c: Pick<PathCourse, 'title' | 'subtitle' | 'category'>): TopicId[] {
  const text = `${c.title || ''} ${c.subtitle || ''} ${c.category || ''}`.toLowerCase();
  return (Object.keys(TOPIC_WORDS) as TopicId[]).filter(t => TOPIC_WORDS[t].some(w => text.includes(w)));
}

const LEVEL_ORDER: Record<string, number> = { Beginner: 0, Intermediate: 1, Advanced: 2, Expert: 3 };
const levelOf = (c: PathCourse): LevelId => (c.level && c.level in LEVEL_ORDER ? c.level : 'Beginner') as LevelId;

/** What one course scores for these answers. Exposed so the card can say why a course is where it is. */
export function scoreCourse(c: PathCourse, a: PathAnswers): { score: number; topics: TopicId[] } {
  const topics = courseTopics(c);
  const role = ROLE_WEIGHTS[a.role], goal = GOAL_WEIGHTS[a.goal];
  let score = 0;
  for (const t of topics) score += (role[t] || 0) + (goal[t] || 0);
  const lvl = studentLevel(a);
  score += LEVEL_FIT[lvl][levelOf(c)];
  if (lvl === 0 && !c.price_usd) score += FREE_FIRST_BONUS;
  return { score, topics };
}

export interface BuildInput {
  answers: PathAnswers;
  /** Live courses. */
  courses: PathCourse[];
  /** Courses the student has finished. */
  completedIds: Iterable<string>;
  /** An optional curated order from the learning-path tables: course id -> position. Only used to break ties between courses. */
  curated?: Record<string, number>;
  length?: number;
}

/** The recommended order. Finished courses stay in the list, marked done; the first one not done is the current step. */
export function buildPath(input: BuildInput): PathItem[] {
  const done = new Set(input.completedIds);
  const byId = new Map(input.courses.map(c => [c.id, c]));
  const scored = input.courses.map(c => ({ c, ...scoreCourse(c, input.answers) }));
  scored.sort((x, y) =>
    y.score - x.score ||
    (input.curated?.[x.c.id] ?? 1e9) - (input.curated?.[y.c.id] ?? 1e9) ||
    LEVEL_ORDER[levelOf(x.c)] - LEVEL_ORDER[levelOf(y.c)] ||
    (x.c.price_usd || 0) - (y.c.price_usd || 0) ||
    String(x.c.title).localeCompare(String(y.c.title)));

  // The cut is made on the score order, then a course is moved after its prerequisites (which are pulled in if they are missing).
  const chosen = scored.slice(0, input.length ?? PATH_LENGTH).map(s => s.c.id);
  const placed: string[] = [];
  const visiting = new Set<string>();
  const place = (id: string) => {
    if (placed.includes(id) || visiting.has(id) || !byId.has(id)) return;
    visiting.add(id);
    for (const p of byId.get(id)!.prerequisites || []) place(p.courseId);
    visiting.delete(id);
    placed.push(id);
  };
  chosen.forEach(place);

  const scoreOf = new Map(scored.map(s => [s.c.id, s]));
  let currentSet = false;
  return placed.map((id, i) => {
    const s = scoreOf.get(id)!;
    const isDone = done.has(id);
    const state: PathItem['state'] = isDone ? 'done' : !currentSet ? 'current' : 'upcoming';
    if (!isDone) currentSet = true;
    return { courseId: id, position: i + 1, score: s.score, topics: s.topics, done: isDone, state };
  });
}

/** A short code for the answers: when it changes, the saved reasons are out of date. */
export function answersKey(a: PathAnswers): string {
  const d = a.diagnostic ? DIAGNOSTIC.map(q => (a.diagnostic![q.id] ?? '-')).join('') : 'none';
  return `v${PATH_VERSION}:${a.role}:${a.goal}:${a.experience}:${d}`;
}

const because = <T extends string>(list: { id: T; because: string }[], id: T) => list.find(x => x.id === id)?.because || '';

/** The sentence the rules write when no model is available. Always true to the answers, never invents anything about the course. */
export function fallbackReason(a: PathAnswers, course: Pick<PathCourse, 'title' | 'price_usd'>, position: number): string {
  const role = because(ROLES, a.role), goal = because(GOALS, a.goal);
  if (position === 1) return `Start here because ${role}.`;
  if (!course.price_usd && studentLevel(a) === 0) return `A free way in, because ${goal}.`;
  return `Next because ${goal}.`;
}

/** The facts the model gets for the reason. It must write one sentence from these and may not add others. */
export function reasonPrompt(a: PathAnswers, courses: { title: string; level?: string | null }[]): string {
  const lines = courses.map((c, i) => `${i + 1}. ${c.title} (${c.level || 'Beginner'})`).join('\n');
  return [
    'You write one-line reasons for a learning path in a contract lifecycle management (CLM) academy.',
    `The student: ${because(ROLES, a.role)}; ${because(GOALS, a.goal)}; ${because(EXPERIENCES, a.experience)}.`,
    'Courses in the order they are recommended:',
    lines,
    'For each course write ONE sentence of at most 16 words saying why it is at that place for this student, in plain words, second person ("you"). Start the first one with "Start here because". Do not promise results, do not mention prices, do not add facts about the course content.',
    'Answer with only a JSON array of strings, one per course, in the same order.',
  ].join('\n');
}

/** Reads the model's answer: a JSON array of short plain sentences, one per course. Anything else returns null (the rules' sentences are used). */
export function parseReasons(text: string, count: number): string[] | null {
  const m = String(text || '').match(/\[[\s\S]*\]/);
  if (!m) return null;
  let arr: unknown;
  try { arr = JSON.parse(m[0]); } catch { return null; }
  if (!Array.isArray(arr) || arr.length < count) return null;
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const s = cleanReason(arr[i]);
    if (!s) return null;
    out.push(s);
  }
  return out;
}

export function cleanReason(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').replace(/[*_`#<>]/g, '').trim();
  if (s.length < 8 || s.length > 140) return null;
  if (s.split(' ').length > 24) return null;
  return /[.!?]$/.test(s) ? s : `${s}.`;
}

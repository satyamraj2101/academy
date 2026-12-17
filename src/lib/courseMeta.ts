// What the storefront says about a course, worked out in one place so the home page, the catalogue, the cards and the course page agree:
// how many courses there are, how long a course takes, whether a student already owns it, what a course includes, which platforms are real,
// and the address of its page. Pure functions, no React, so they are unit-tested.
import { slugify, looksLikeUuid } from '../../functions/api/academy/_courseVisibility';

export { slugify, looksLikeUuid };

/** "1 student", "4 students". */
export const pluralise = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** The address of a course page: its id, or for a course whose id is a UUID, the slug of its title. */
export function courseHref(course: { id: string; title?: string | null }): string {
  if (looksLikeUuid(course.id)) { const slug = slugify(course.title || ''); if (slug) return `/courses/${slug}`; }
  return `/courses/${encodeURIComponent(course.id)}`;
}

/** The address a UUID link should be replaced by (null when the address is already fine). */
export function canonicalCourseHref(param: string, course: { id: string; title?: string | null }): string | null {
  const want = courseHref(course);
  return want !== `/courses/${encodeURIComponent(param)}` && (looksLikeUuid(param) || param === course.id) ? want : null;
}

/**
 * One duration format: "2 hours", "1 hour", "4 weeks", "30 minutes". Text with no number in it ("Welcome unit") has no duration to show, so it
 * returns null and the card leaves the clock out rather than showing a word that cannot be compared.
 */
export function formatDuration(raw: unknown): string | null {
  const text = String(raw ?? '').trim().toLowerCase().replace(/^[~≈]\s*/, '');
  const m = /(\d+(?:[.,]\d+)?)\s*[-–]?\s*(weeks?|wks?|w|hours?|hrs?|h|minutes?|mins?|m|days?|d|months?)\b/.exec(text);
  if (!m) return null;
  const n = parseFloat(m[1].replace(',', '.'));
  if (!(n > 0)) return null;
  const u = m[2][0] === 'w' ? 'week' : m[2][0] === 'h' ? 'hour' : m[2].startsWith('mo') ? 'month' : m[2][0] === 'd' ? 'day' : 'minute';
  return `${n} ${u}${n === 1 ? '' : 's'}`;
}

const NOT_CLM_PLATFORM = /^(?:all platforms?|anthropic|openai|claude|chatgpt|gemini|google|microsoft copilot|llm|ai)$/i;
/** A platform name as a student should see it, or null when it is not a CLM platform (AI vendors, "All platforms"). A product release label is shown as its product. */
export function normalizePlatform(name: unknown): string | null {
  const p = String(name ?? '').trim();
  if (!p || NOT_CLM_PLATFORM.test(p)) return null;
  if (/^cloud\s*\d+(?:\.\d+)*$/i.test(p)) return 'ContractPodAi';
  return p;
}
/** The CLM platforms a course teaches, as students should see them, each once. */
export const clmPlatforms = (platforms: unknown): string[] => [...new Set((Array.isArray(platforms) ? platforms : []).map(normalizePlatform).filter((p): p is string => !!p))];

/** How a student relates to a course they have enrolled in. */
export type Ownership = { kind: 'review' | 'continue' | 'start'; percent: number };
export function ownership(enrollment: { progress_percent?: number | null } | null | undefined): Ownership | null {
  if (!enrollment) return null;
  const percent = Math.max(0, Math.min(100, Math.round(Number(enrollment.progress_percent) || 0)));
  return { kind: percent >= 100 ? 'review' : percent > 0 ? 'continue' : 'start', percent };
}
/** The button label for an owned course. Never "Enroll now" for something already paid for. */
export const ownershipLabel = (o: Ownership) => (o.kind === 'review' ? 'Review course' : o.kind === 'continue' ? 'Continue' : 'Start course');

/** The counts that headline the home page and the catalogue, from the same list of live courses. */
export function catalogCounts(courses: { category?: string | null }[]) {
  const tracks = new Set(courses.map(c => String(c.category || '').trim().toLowerCase()).filter(Boolean));
  return { courses: courses.length, tracks: tracks.size };
}
/** "17 courses across 11 tracks", or when the student's own courses are left out: "6 more to explore". */
export function catalogSummary(shown: number, tracks: number, owned = 0): string {
  if (owned > 0) return `${shown} more to explore`;
  return `${pluralise(shown, 'course')} across ${pluralise(tracks, 'track')}`;
}

/** What a course really includes, from its content. A quiz is listed only when there is one, a certificate only when it is issued. */
export function courseIncludes(c: { lesson_count?: number; quiz_count?: number; has_certification?: unknown; duration?: unknown; hasVideo?: boolean }): string[] {
  const out: string[] = [];
  const lessons = Number(c.lesson_count) || 0;
  if (lessons > 0) out.push(`${pluralise(lessons, 'lesson')}${c.hasVideo === false ? '' : ' with video and readings'}`);
  if ((Number(c.quiz_count) || 0) > 0) out.push(`${pluralise(Number(c.quiz_count), 'quiz', 'quizzes')} to check what you have learned`);
  const d = formatDuration(c.duration);
  if (d) out.push(`About ${d} of study, at your own pace`);
  if (c.has_certification) out.push('A certificate anyone can verify');
  return out;
}

/** The first lessons that carry real content, for the curriculum summary and the "unfinished" message. */
export const lessonCount = (modules: { lessons?: unknown[] }[]) => modules.reduce((n, m) => n + (m.lessons?.length || 0), 0);
/** A curriculum is finished when it has modules with lessons in every one. Until then the course is shown as "in preparation" and cannot be bought. */
export const curriculumReady = (modules: { lessons?: unknown[] }[]) => modules.length > 0 && modules.every(m => (m.lessons?.length || 0) > 0);

/** A module title without a leading "Module 3:" (the page already prints "Module 3" above it). */
export const stripModulePrefix = (title: unknown) => String(title ?? '').replace(/^\s*(?:module|unit|part)\s*\d+\s*[:.\-–—]\s*/i, '').trim() || String(title ?? '').trim();

/** The courses to start with: the free ones first, then the cheapest, never one the student already owns. */
export function starterCourses<T extends { id: string; price_usd?: number | null; level?: string | null }>(courses: T[], ownedIds: ReadonlySet<string> = new Set(), n = 4): T[] {
  const rank = (c: T) => (c.price_usd ? 1 : 0) * 1e9 + (c.level === 'Beginner' || !c.level ? 0 : 1) * 1e8 + (c.price_usd || 0);
  return courses.filter(c => !ownedIds.has(c.id)).slice().sort((a, b) => rank(a) - rank(b)).slice(0, n);
}

/** The course a signed-in student should pick up: furthest along, not finished. */
export function resumeCandidate<T extends { progress_percent?: number | null }>(enrollments: T[]): T | null {
  const open = enrollments.filter(e => (Number(e.progress_percent) || 0) < 100);
  return open.slice().sort((a, b) => (Number(b.progress_percent) || 0) - (Number(a.progress_percent) || 0))[0] ?? null;
}

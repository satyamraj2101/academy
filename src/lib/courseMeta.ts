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

// ---- course landing page ----------------------------------------------------------------------------------------------------------

/** Reviews needed before a rating is shown as a number. One or two reviews say nothing about a course, so the page says nothing about them. */
export const MIN_REVIEWS_FOR_RATING = 3;
export const ratingShown = (c: { review_count?: number | null; avg_rating?: number | null }) =>
  (Number(c.review_count) || 0) >= MIN_REVIEWS_FOR_RATING && Number(c.avg_rating) > 0;

/** "Updated March 2026", or null when the course has no usable date. */
export function lastUpdatedLabel(raw: unknown): string | null {
  const t = typeof raw === 'string' || typeof raw === 'number' ? new Date(raw) : null;
  if (!t || Number.isNaN(t.getTime())) return null;
  return `Updated ${t.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })}`;
}

export type LessonKind = 'video' | 'reading' | 'interactive';
/** What kind of lesson a row is, for its icon and its label. Video lessons play, "blocks" lessons are built from sections, the rest are readings. */
export function lessonKind(lesson: { content_type?: string | null }): { kind: LessonKind; label: string } {
  const t = String(lesson.content_type || '').toLowerCase();
  if (t === 'video') return { kind: 'video', label: 'Video' };
  if (t === 'blocks' || t === 'interactive') return { kind: 'interactive', label: 'Interactive' };
  return { kind: 'reading', label: 'Reading' };
}

/** "8 min", "1 h 5 min"; null when the lesson has no length to show. */
export function lessonLength(minutes: unknown): string | null {
  const m = Math.round(Number(minutes));
  if (!(m > 0)) return null;
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

export type CurriculumLesson = { id: string; title?: string; content_type?: string | null; video_duration_minutes?: number | null; is_preview?: number | boolean | null; completed?: boolean };
export type CurriculumModule = { id: string; title?: string; lessons?: CurriculumLesson[] };
export type LessonAccess =
  | { state: 'open'; note?: string }
  | { state: 'preview'; note: string }
  | { state: 'locked'; reason: string }
  | { state: 'done' };

/**
 * What a visitor can do with each lesson, with the reason when they cannot. Lessons open in order for an enrolled student (the server
 * refuses a lesson until every one before it is done), so the reason names the lesson to finish. Someone who has not enrolled sees a free
 * preview as open and everything else locked behind enrolling.
 */
export function lessonAccess(modules: CurriculumModule[], enrolled: boolean): Map<string, LessonAccess> {
  const out = new Map<string, LessonAccess>();
  const flat = modules.flatMap(m => m.lessons || []);
  const firstOpen = flat.findIndex(l => !l.completed);
  flat.forEach((l, i) => {
    if (enrolled) {
      if (l.completed) out.set(l.id, { state: 'done' });
      else if (i === firstOpen) out.set(l.id, { state: 'open', note: 'Up next' });
      else out.set(l.id, { state: 'locked', reason: `Finish lesson ${firstOpen + 1} to unlock` });
    } else if (l.is_preview) out.set(l.id, { state: 'preview', note: 'Free preview' });
    else out.set(l.id, { state: 'locked', reason: 'Enroll to unlock' });
  });
  return out;
}

/** The lesson number (1-based) an enrolled student should open next: the first one not done. */
export function nextLessonNumber(modules: CurriculumModule[]): number | null {
  const flat = modules.flatMap(m => m.lessons || []);
  const i = flat.findIndex(l => !l.completed);
  return i < 0 ? null : i + 1;
}

/** The lesson a signed-out visitor can try: the first lesson marked as a free preview, with its number. */
export function previewLesson(modules: CurriculumModule[]): { lesson: CurriculumLesson; number: number } | null {
  const flat = modules.flatMap(m => m.lessons || []);
  const i = flat.findIndex(l => l.is_preview);
  return i < 0 ? null : { lesson: flat[i], number: i + 1 };
}

/** Total minutes of video in a list of lessons (the only lessons that carry a length). */
export const totalMinutes = (lessons: CurriculumLesson[]) => lessons.reduce((n, l) => n + (Number(l.video_duration_minutes) > 0 ? Number(l.video_duration_minutes) : 0), 0);

/** The one-line "Continue, lesson 3" label for an owned course, or the plain one when the next lesson is not known. */
export function continueLabel(o: Ownership, lessonNo?: number | null): string {
  if (o.kind === 'review') return 'Review';
  if (o.kind === 'continue' && lessonNo && lessonNo > 0) return `Continue, lesson ${lessonNo}`;
  return ownershipLabel(o);
}

/** Questions every course page answers, from what the course really has. Nothing here is invented: each answer comes from course data or points to Help. */
export function courseFaq(c: { has_certification?: unknown; certification_name?: string | null; duration?: unknown; price_usd?: number | null; level?: string | null }, o: { prerequisites?: number; lessons?: number } = {}): { q: string; a: string }[] {
  const d = formatDuration(c.duration);
  const faq: { q: string; a: string }[] = [
    { q: 'How long do I have access?', a: 'Once you enroll, the course stays in your account and you learn at your own pace, on any device.' },
    { q: 'How long does it take?', a: d ? `Plan on about ${d}${o.lessons ? ` across ${pluralise(o.lessons, 'lesson')}` : ''}. You can stop and pick up where you left off.` : `${o.lessons ? `There are ${pluralise(o.lessons, 'lesson')}. ` : ''}You can stop and pick up where you left off.` },
    { q: 'Do I get a certificate?', a: c.has_certification ? `Yes. Finish every lesson to earn "${c.certification_name || 'a certificate of completion'}". Anyone can check it with its credential code.` : 'This course does not issue a certificate.' },
    { q: 'What do I need to know first?', a: o.prerequisites ? 'Another course is listed under "Before you start". Finish it first.' : `No other course is needed first.${c.level === 'Beginner' ? ' This course starts from the basics.' : ''}` },
    { q: 'Can I ask for a refund?', a: 'Ask on the Help page before you pay and we will answer.' },
  ];
  return faq;
}

/** The one-sentence promise under the title: the course's subtitle, or the first sentence of its description, cut at a word if it runs long. */
export function promiseLine(c: { subtitle?: string | null; description?: string | null }, max = 170): string {
  const text = String(c.subtitle || c.description || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const first = /^.+?[.!?](?=\s|$)/.exec(text)?.[0] ?? text;
  if (first.length <= max) return first;
  return `${first.slice(0, max).replace(/\s+\S*$/, '')}…`;
}

/** "What you'll learn": the course's own outcomes (at most six); when it has none yet, the module titles, which is what the student works through. */
export function learnPoints(outcomes: string[] | undefined, modules: { title?: string }[]): string[] {
  const own = (outcomes || []).map(o => o.trim()).filter(Boolean);
  if (own.length > 0) return own.slice(0, 6);
  return modules.map(m => stripModulePrefix(m.title)).filter(Boolean).slice(0, 6);
}

/** The label on the main button of the course page and its sticky copies. */
export function enrollCtaLabel(s: { signedIn: boolean; enrollment: { progress_percent?: number | null } | null | undefined; nextLesson?: number | null; hardBlocked?: boolean; priceCents: number }): string {
  const o = ownership(s.enrollment);
  if (o) return continueLabel(o, s.nextLesson);
  if (s.hardBlocked) return 'Finish the required course first';
  if (!s.signedIn) return s.priceCents > 0 ? 'Sign up to enroll' : 'Sign up to start free';
  return s.priceCents > 0 ? 'Enroll now' : 'Enroll for free';
}

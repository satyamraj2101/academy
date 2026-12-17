// One rule for "may a student see this course": its status is 'published'. The older `OR is_published = 1` let a course that was moved
// back to draft stay on the shop floor, because the flag was never cleared. Every student-facing query uses this, so the catalogue,
// course page, dashboard, home page, search, checkout and notifications cannot disagree. Pure strings and functions, shared by both builds.

/** SQL for a student-facing query. `alias` is the table alias of academy_courses. */
export const liveCourseSql = (alias = 'c') => `${alias}.status = 'published'`;

/** The address a notification points at, when it points at a course page (`/courses/<id>` or the player). */
export function courseIdOfActionUrl(url: string | null | undefined): string | null {
  const m = /^\/(?:courses|course-player|checkout)\/([^/?#]+)/.exec(String(url || ''));
  return m ? decodeURIComponent(m[1]) : null;
}

/**
 * Keeps the notifications a student should see: drops the ones that point at a course that is not live, and the repeats
 * (the same title and message sent twice, as happened with the "Introduction to CLM World" announcement). Newest first, as given.
 */
export function visibleNotifications<T extends { title?: string; message?: string; action_url?: string | null }>(rows: T[], liveCourseIds: ReadonlySet<string>): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const n of rows) {
    const cid = courseIdOfActionUrl(n.action_url);
    if (cid && !liveCourseIds.has(cid)) continue;
    const key = `${String(n.title || '').trim().toLowerCase()}|${String(n.message || '').trim().toLowerCase()}|${n.action_url || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(n);
  }
  return out;
}

/** A course address the way students see it: lower-case words joined with dashes. Used for readable links. */
export function slugify(title: string): string {
  return String(title || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}
export const looksLikeUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s) || /^[0-9a-f]{32}$/i.test(s);

/** Finds a live course by id, or by the slug of its title when the id is not the address (ids that are UUIDs are shown as slugs). */
export function resolveCourseKey(key: string, courses: { id: string; title: string }[]): string | null {
  const byId = courses.find(c => c.id === key);
  if (byId) return byId.id;
  const slug = slugify(key);
  const hits = courses.filter(c => slugify(c.title) === slug);
  return hits.length === 1 ? hits[0].id : null;
}

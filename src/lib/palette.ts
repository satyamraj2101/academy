// The matching behind the Ctrl+K palette. Pure functions (no DOM, no network), so the rules are tested on their own:
// what is listed (courses, open lessons, pages), how it is ranked (the catalogue's typo-forgiving search), and what "recent" means.
// What a student may see is decided by the server (functions/api/academy/search.ts): this file only ranks what it was given.
import { searchDoc, searchScore, words } from './fuzzy';
import { courseHref } from './courseMeta';

export type Kind = 'course' | 'lesson' | 'page';
export interface PaletteItem { id: string; kind: Kind; title: string; subtitle?: string; to: string; keywords?: string; needsSignIn?: boolean }
export interface SearchIndex { signedIn: boolean; courses: { id: string; title: string; subtitle?: string | null; category?: string | null; enrolled?: boolean }[]; lessons: { id: string; title: string; moduleTitle?: string; courseId: string; courseTitle: string; preview?: boolean }[] }

export const PAGES: PaletteItem[] = [
  { id: 'page:home', kind: 'page', title: 'Home', to: '/', keywords: 'start academy' },
  { id: 'page:catalogue', kind: 'page', title: 'Catalogue', subtitle: 'Every course', to: '/courses', keywords: 'courses browse all' },
  { id: 'page:learning', kind: 'page', title: 'My learning', subtitle: 'Your courses and progress', to: '/dashboard', keywords: 'dashboard continue progress', needsSignIn: true },
  { id: 'page:certs', kind: 'page', title: 'Certifications', subtitle: 'Certificates you can earn', to: '/certifications', keywords: 'certificate verify' },
  { id: 'page:profile', kind: 'page', title: 'Settings: profile', subtitle: 'Your name and details', to: '/settings?tab=profile', keywords: 'account name email settings', needsSignIn: true },
  { id: 'page:security', kind: 'page', title: 'Settings: password and security', subtitle: 'Password, two-step sign-in', to: '/settings?tab=security', keywords: 'password 2fa two factor settings', needsSignIn: true },
  { id: 'page:prefs', kind: 'page', title: 'Settings: preferences', subtitle: 'Notifications and display', to: '/settings?tab=preferences', keywords: 'notifications theme dark settings', needsSignIn: true },
  { id: 'page:leaderboard', kind: 'page', title: 'Leaderboard', to: '/leaderboard', keywords: 'points ranking', needsSignIn: true },
  { id: 'page:peer', kind: 'page', title: 'Peer reviews', to: '/peer-reviews', keywords: 'assignments review feedback', needsSignIn: true },
  { id: 'page:help', kind: 'page', title: 'Help and contact', subtitle: 'Answers and how to reach us', to: '/help', keywords: 'support refund contact faq' },
];

/** Everything the palette can list for this student. Pages that need an account are left out for visitors. */
export function buildItems(index: SearchIndex | null | undefined, signedIn: boolean): PaletteItem[] {
  const pages = PAGES.filter(p => signedIn || !p.needsSignIn);
  const courses: PaletteItem[] = (index?.courses || []).map(c => ({ id: `course:${c.id}`, kind: 'course', title: c.title, subtitle: c.category || c.subtitle || undefined, to: courseHref(c), keywords: `${c.subtitle || ''} ${c.category || ''}` }));
  const lessons: PaletteItem[] = (index?.lessons || []).map(l => ({ id: `lesson:${l.id}`, kind: 'lesson', title: l.title, subtitle: l.courseTitle, to: `/course-player/${l.courseId}/lesson/${l.id}`, keywords: `${l.moduleTitle || ''} ${l.courseTitle}` }));
  return [...courses, ...lessons, ...pages];
}

const GROUP_ORDER: Kind[] = ['course', 'lesson', 'page'];
export const GROUP_LABEL: Record<Kind | 'recent', string> = { recent: 'Recent', course: 'Courses', lesson: 'Lessons', page: 'Pages and settings' };
const GROUP_LIMIT: Record<Kind, number> = { course: 5, lesson: 6, page: 4 };

export interface Group { key: Kind | 'recent'; label: string; items: PaletteItem[] }

/** With no query: recent items first, then the pages. With a query: matches grouped as courses, lessons, pages, best first inside each. */
export function rank(items: PaletteItem[], query: string, recentIds: string[] = []): Group[] {
  const q = query.trim();
  if (!q) {
    const byId = new Map(items.map(i => [i.id, i]));
    const recent = recentIds.map(id => byId.get(id)).filter((i): i is PaletteItem => !!i).slice(0, 5);
    const rest = items.filter(i => i.kind === 'page' && !recent.includes(i)).slice(0, 6);
    return [{ key: 'recent' as const, label: GROUP_LABEL.recent, items: recent }, { key: 'page' as const, label: GROUP_LABEL.page, items: rest }].filter(g => g.items.length);
  }
  const scored = items.map(item => {
    const doc = searchDoc({ title: item.title, description: item.keywords, category: item.subtitle });
    const s = searchScore(doc, q);
    // a title that starts with what was typed beats a title that merely contains it
    const starts = item.title.toLowerCase().startsWith(q.toLowerCase()) ? 6 : 0;
    return { item, score: s > 0 ? s + starts : 0 };
  }).filter(x => x.score > 0);
  const groups: Group[] = [];
  for (const kind of GROUP_ORDER) {
    const list = scored.filter(x => x.item.kind === kind).sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title)).slice(0, GROUP_LIMIT[kind]).map(x => x.item);
    if (list.length) groups.push({ key: kind, label: GROUP_LABEL[kind], items: list });
  }
  return groups;
}

export const flatten = (groups: Group[]): PaletteItem[] => groups.flatMap(g => g.items);

/** A sentence-like query is offered to "Ask the course": a question mark, or four words or more, or a question word first. */
export function looksLikeQuestion(q: string): boolean {
  const t = q.trim();
  if (t.length < 8) return false;
  return t.includes('?') || words(t).length >= 4 || /^(what|why|how|when|where|who|which|can|does|do|is|are|should)\b/i.test(t);
}

// ---- recent items (kept in this browser only) ------------------------------------------------------------------------------------
export const RECENT_KEY = 'academy.palette.recent';
export function parseRecent(raw: string | null): string[] {
  try { const v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 8) : []; } catch { return []; }
}
export const pushRecent = (list: string[], id: string): string[] => [id, ...list.filter(x => x !== id)].slice(0, 8);

/** Moves the highlighted row with the arrow keys, wrapping at both ends. */
export const stepIndex = (current: number, delta: 1 | -1, count: number): number => count <= 0 ? 0 : (current + delta + count) % count;

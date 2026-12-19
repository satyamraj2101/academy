import { matchPath } from 'react-router-dom';
import { queryClient } from './queryClient';
import { academyAPI } from '../academy/api';

// The dynamic imports for every student route, in one place: App.tsx wraps them in React.lazy, and the prefetcher below calls the same
// functions early. A second import() of the same module is free, so a hover that finishes before the click makes the click instant.
export const routeModules = {
  home: () => import('../pages/academy/AcademyHome'),
  courses: () => import('../pages/academy/Courses'),
  courseDetail: () => import('../pages/academy/CourseDetail'),
  coursePlayer: () => import('../pages/academy/CoursePlayer'),
  previewLesson: () => import('../pages/academy/PreviewLesson'),
  quizPlayer: () => import('../pages/academy/QuizPlayer'),
  certifications: () => import('../pages/academy/Certifications'),
  dashboard: () => import('../pages/academy/Dashboard'),
  leaderboard: () => import('../pages/academy/Leaderboard'),
  peerReviews: () => import('../pages/academy/PeerReviews'),
  settings: () => import('../pages/academy/Settings'),
  support: () => import('../pages/academy/Support'),
  checkout: () => import('../pages/academy/Checkout'),
  practice: () => import('../pages/academy/sims/PracticeLobby'),
  redlineDesk: () => import('../pages/academy/sims/RedlineDesk'),
};

/** The shared course-list query: the home page, the catalog and the hover prefetch all read the same cache entry. */
export const courseListQuery = {
  queryKey: ['courses', 'list'] as const,
  queryFn: () => academyAPI.courses.list(),
  staleTime: 60_000,
};
/** The shared course query (also the key the lesson player uses). */
export const courseQuery = (id: string) => ({
  queryKey: ['course', id] as const,
  queryFn: () => academyAPI.courses.get(id),
  staleTime: 15_000,
});
export const lessonQuery = (id: string) => ({
  queryKey: ['lesson', id] as const,
  queryFn: () => academyAPI.lessons.get(id),
  staleTime: 15_000,
});

interface Entry { pattern: string; load: () => Promise<unknown>; data?: (params: Record<string, string | undefined>) => Promise<unknown> | void }

const noop = () => undefined;

export const PREFETCH_TABLE: Entry[] = [
  { pattern: '/', load: routeModules.home, data: () => queryClient.prefetchQuery(courseListQuery) },
  { pattern: '/courses', load: routeModules.courses, data: () => queryClient.prefetchQuery(courseListQuery) },
  { pattern: '/courses/:id', load: routeModules.courseDetail, data: p => (p.id ? queryClient.prefetchQuery(courseQuery(p.id)) : undefined) },
  { pattern: '/course-player/:courseId/lesson/:lessonId', load: routeModules.coursePlayer, data: p => {
    if (p.courseId) void queryClient.prefetchQuery(courseQuery(p.courseId));
    if (p.lessonId) void queryClient.prefetchQuery(lessonQuery(p.lessonId));
  } },
  { pattern: '/dashboard', load: routeModules.dashboard, data: noop },
  { pattern: '/certifications', load: routeModules.certifications },
  { pattern: '/help', load: routeModules.support },
  { pattern: '/settings', load: routeModules.settings },
  { pattern: '/leaderboard', load: routeModules.leaderboard },
  { pattern: '/peer-reviews', load: routeModules.peerReviews },
  { pattern: '/checkout/:id', load: routeModules.checkout },
  { pattern: '/quiz-player/:id', load: routeModules.quizPlayer },
  { pattern: '/preview/:lessonId', load: routeModules.previewLesson },
];

const done = new Set<string>();

/** Starts loading a route's code (and, where cheap and public, its data). Safe to call again; each address is only done once a minute. */
export function prefetchRoute(to: string): void {
  let pathname = to;
  try { pathname = new URL(to, window.location.origin).pathname; } catch { /* keep as given */ }
  if (pathname.length > 1 && pathname.endsWith('/')) pathname = pathname.slice(0, -1);
  if (done.has(pathname)) return;
  for (const entry of PREFETCH_TABLE) {
    const m = matchPath(entry.pattern, pathname);
    if (!m) continue;
    done.add(pathname);
    setTimeout(() => done.delete(pathname), 60_000);
    entry.load().catch(() => done.delete(pathname));
    try { void Promise.resolve(entry.data?.(m.params)).catch(() => undefined); } catch { /* prefetch is best effort */ }
    return;
  }
}

/** Link hover, keyboard focus and touch-start on any in-app <a> prefetch its route. One delegated listener covers every link on the site. */
export function installPrefetchOnIntent(): () => void {
  const handler = (e: Event) => {
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || a.target === '_blank' || a.origin !== window.location.origin) return;
    prefetchRoute(a.pathname);
  };
  const events = ['pointerover', 'focusin', 'touchstart'] as const;
  events.forEach(ev => document.addEventListener(ev, handler, { passive: true, capture: true }));
  return () => events.forEach(ev => document.removeEventListener(ev, handler, { capture: true } as EventListenerOptions));
}

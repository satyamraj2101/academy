import { Helmet } from 'react-helmet-async';
import { useLocation, matchPath } from 'react-router-dom';
import { useEffect } from 'react';
import { beginRoutePending } from '../../lib/routeProgress';

/**
 * Placeholders for slow content. Each one reserves the same space as the thing it stands in for (same grid, same aspect ratios, same
 * fixed heights), so the footer and the team banner underneath never render first and then jump when the real content arrives.
 */

export function Bone({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`rounded-control bg-slate-200 motion-safe:animate-pulse dark:bg-slate-800 ${className}`} />;
}

/** The avatar circle the header shows while it does not yet know whether anyone is signed in. */
export function AvatarBone({ className = 'h-9 w-9' }: { className?: string }) {
  return <div aria-hidden="true" data-testid="auth-unknown" className={`rounded-full bg-slate-200 motion-safe:animate-pulse dark:bg-slate-800 ${className}`} />;
}

/** One catalog card: 16:9 cover, then category, two-line title, two-line description, meta row and the price/enroll row. */
export function CourseCardSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col overflow-hidden rounded-card border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="aspect-[16/9] bg-slate-100 motion-safe:animate-pulse dark:bg-slate-800" />
      <div className="flex flex-1 flex-col p-5">
        <Bone className="h-4 w-1/3" />
        <Bone className="mt-1.5 h-[55px] w-full" />
        <Bone className="mt-3 h-[46px] w-full" />
        <Bone className="mt-4 h-4 w-2/3" />
        <div className="mt-auto flex items-center justify-between pt-5">
          <Bone className="h-7 w-20" />
          <Bone className="h-10 w-28" />
        </div>
      </div>
    </div>
  );
}

/** The catalog under the navy band: sticky toolbar, filter column (desktop) and a grid of cards. */
export function CatalogBodySkeleton({ panelOpen = true, count = 8 }: { panelOpen?: boolean; count?: number }) {
  return (
    <div role="status" aria-label="Loading courses">
      <div className="border-b border-slate-200 dark:border-slate-800">
        <div className="page-frame flex items-center gap-3 py-3">
          <Bone className="h-10 w-24 shrink-0" />
          <div className="flex min-w-0 flex-1 gap-2 overflow-hidden">
            {[0, 1, 2, 3, 4].map(i => <Bone key={i} className="h-10 w-24 shrink-0" />)}
          </div>
          <Bone className="hidden h-10 w-44 shrink-0 md:block" />
        </div>
      </div>
      <div className="page-frame py-8 md:py-10">
        <div className={panelOpen ? 'grid gap-8 lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-10' : ''}>
          {panelOpen && (
            <div aria-hidden="true" className="hidden space-y-7 lg:block">
              {[0, 1, 2].map(g => (
                <div key={g}>
                  <Bone className="h-5 w-16" />
                  <div className="mt-2 space-y-1">{[0, 1, 2, 3].map(i => <Bone key={i} className="h-9 w-full" />)}</div>
                </div>
              ))}
            </div>
          )}
          <div className="min-w-0">
            <Bone className="mb-5 h-6 w-24" />
            <div className={panelOpen ? 'grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4' : 'grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'}>
              {Array.from({ length: count }, (_, i) => <CourseCardSkeleton key={i} />)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The navy band at the top of the catalog, same padding as <PageBand>. */
function BandSkeleton() {
  return (
    <div aria-hidden="true" className="bg-slate-200 pb-6 pt-[92px] dark:bg-slate-900 md:pb-8 md:pt-[104px]">
      <div className="page-frame">
        <Bone className="h-10 w-48 bg-slate-300 dark:bg-slate-800" />
        <Bone className="mt-3 h-6 w-80 max-w-full bg-slate-300 dark:bg-slate-800" />
        <Bone className="mt-5 h-5 w-96 max-w-full bg-slate-300 dark:bg-slate-800" />
      </div>
    </div>
  );
}

export function CatalogSkeleton() {
  return (
    <div className="min-h-screen">
      <BandSkeleton />
      <CatalogBodySkeleton panelOpen={typeof window !== 'undefined' && window.innerWidth >= 1024} />
    </div>
  );
}

/** Dashboard: left navigation on desktop, then the greeting, four stat tiles and a list of course rows. */
export function DashboardSkeleton() {
  return (
    <div role="status" aria-label="Loading your dashboard" className="min-h-screen pb-16 pt-24">
      <div className="page-frame lg:grid lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-10">
        <aside aria-hidden="true" className="hidden space-y-6 lg:block">
          {[0, 1, 2].map(g => (
            <div key={g}>
              <Bone className="mb-2 h-4 w-16" />
              <div className="space-y-1">{[0, 1, 2].map(i => <Bone key={i} className="h-10 w-full" />)}</div>
            </div>
          ))}
        </aside>
        <div className="min-w-0">
          <div aria-hidden="true" className="mb-6 flex gap-2 border-b border-slate-200 dark:border-slate-800 lg:hidden">
            {[0, 1, 2].map(i => <Bone key={i} className="mb-2 h-9 w-28 shrink-0" />)}
          </div>
          <Bone className="h-9 w-64" />
          <Bone className="mt-2 h-5 w-48" />
          <div aria-hidden="true" className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[0, 1, 2, 3].map(i => <Bone key={i} className="h-24 w-full rounded-card" />)}
          </div>
          <div aria-hidden="true" className="mt-8 space-y-4">
            {[0, 1, 2].map(i => <Bone key={i} className="h-28 w-full rounded-card" />)}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Course page: hero, then the two-column body (outline on the left, enroll card on the right). */
export function CourseDetailSkeleton() {
  return (
    <div role="status" aria-label="Loading the course" className="min-h-screen pb-16">
      <div aria-hidden="true" className="bg-slate-200 pb-16 pt-[104px] dark:bg-slate-900 md:pt-[128px]">
        <div className="page-frame flex flex-col items-center gap-12 md:flex-row">
          <div className="w-full flex-1">
            <Bone className="mb-6 h-5 w-28 bg-slate-300 dark:bg-slate-800" />
            <Bone className="mb-4 h-7 w-44 bg-slate-300 dark:bg-slate-800" />
            <Bone className="h-[120px] w-full max-w-2xl bg-slate-300 dark:bg-slate-800" />
            <Bone className="mt-4 h-16 w-full max-w-xl bg-slate-300 dark:bg-slate-800" />
          </div>
          <Bone className="aspect-video w-full max-w-md bg-slate-300 dark:bg-slate-800 md:w-[380px]" />
        </div>
      </div>
      <div aria-hidden="true" className="page-frame mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <Bone className="h-8 w-56" />
          {[0, 1, 2, 3, 4].map(i => <Bone key={i} className="h-16 w-full rounded-card" />)}
        </div>
        <Bone className="hidden h-72 w-full rounded-card lg:block" />
      </div>
    </div>
  );
}

/** The lesson area only (video block, title, text), for when the player frame is already on screen and just the lesson is loading. */
export function LessonAreaSkeleton() {
  return (
    <div role="status" aria-label="Loading the lesson" className="flex-1 overflow-hidden bg-slate-50 dark:bg-slate-950">
      <Bone className="aspect-video w-full rounded-none" />
      <div aria-hidden="true" className="mx-auto max-w-3xl space-y-4 px-5 py-8">
        <Bone className="h-8 w-2/3" />
        <Bone className="h-4 w-full" />
        <Bone className="h-4 w-full" />
        <Bone className="h-4 w-5/6" />
      </div>
    </div>
  );
}

/** The whole player: lesson list on the left (desktop), top bar and the lesson area. It owns the screen, so no header or footer. */
export function PlayerSkeleton() {
  return (
    <div className="flex h-[100dvh] overflow-hidden bg-white dark:bg-slate-950">
      <Helmet><title>Lesson | SpotCLM Academy</title></Helmet>
      <div aria-hidden="true" className="hidden w-[19rem] shrink-0 flex-col gap-3 border-r border-slate-200 p-4 dark:border-slate-800 lg:flex">
        <Bone className="h-6 w-3/4" />
        <Bone className="h-2 w-full" />
        {Array.from({ length: 8 }, (_, i) => <Bone key={i} className="h-11 w-full" />)}
      </div>
      <div className="flex h-full min-w-0 flex-1 flex-col">
        <div aria-hidden="true" className="flex h-[52px] shrink-0 items-center gap-3 border-b border-slate-200 px-4 dark:border-slate-800">
          <Bone className="h-8 w-8" />
          <Bone className="h-5 w-56" />
        </div>
        <LessonAreaSkeleton />
      </div>
    </div>
  );
}

/** Settings, certifications, help and everything else without a bespoke shape: a heading and a few blocks at page height. */
export function GenericPageSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="min-h-screen pb-16 pt-[120px]">
      <div aria-hidden="true" className="page-frame space-y-4">
        <Bone className="h-10 w-64" />
        <Bone className="h-5 w-96 max-w-full" />
        <div className="grid gap-5 pt-6 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map(i => <Bone key={i} className="h-48 w-full rounded-card" />)}
        </div>
      </div>
    </div>
  );
}

const TITLES: [string, string][] = [
  ['/', 'SpotCLM Academy'],
  ['/courses', 'Courses | SpotCLM Academy'],
  ['/courses/:id', 'Course | SpotCLM Academy'],
  ['/dashboard', 'Dashboard | SpotCLM Academy'],
  ['/certifications', 'Certifications | SpotCLM Academy'],
  ['/help', 'Help | SpotCLM Academy'],
  ['/settings', 'Settings | SpotCLM Academy'],
  ['/leaderboard', 'Leaderboard | SpotCLM Academy'],
  ['/peer-reviews', 'Peer reviews | SpotCLM Academy'],
  ['/checkout/:id', 'Checkout | SpotCLM Academy'],
  ['/course-player/:courseId/lesson/:lessonId', 'Lesson | SpotCLM Academy'],
  ['/quiz-player/:id', 'Quiz | SpotCLM Academy'],
];

/** The page title a route shows before its own page has loaded, so the tab title follows the click at once. */
export function titleForPath(pathname: string): string | null {
  for (const [pattern, title] of TITLES) if (matchPath(pattern, pathname)) return title;
  return null;
}

/** Which skeleton fits a route. Exported so it can be tested without rendering. */
export function skeletonKindForPath(pathname: string): 'catalog' | 'dashboard' | 'course' | 'player' | 'generic' {
  if (matchPath('/courses', pathname)) return 'catalog';
  if (matchPath('/courses/:id', pathname)) return 'course';
  if (matchPath('/dashboard', pathname)) return 'dashboard';
  if (matchPath('/course-player/:courseId/lesson/:lessonId', pathname)) return 'player';
  return 'generic';
}

/** The Suspense fallback and the auth-pending placeholder for protected routes: the skeleton for the current route. */
export function RouteSkeleton() {
  const { pathname } = useLocation();
  useEffect(() => beginRoutePending(), []);
  const title = titleForPath(pathname);
  const kind = skeletonKindForPath(pathname);
  return (
    <>
      {title && kind !== 'player' && <Helmet><title>{title}</title></Helmet>}
      {kind === 'catalog' ? <CatalogSkeleton />
        : kind === 'dashboard' ? <DashboardSkeleton />
        : kind === 'course' ? <CourseDetailSkeleton />
        : kind === 'player' ? <PlayerSkeleton />
        : <GenericPageSkeleton />}
    </>
  );
}

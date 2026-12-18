import { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Helmet } from 'react-helmet-async';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BottomCTA } from '../shared';
import { CatalogBodySkeleton } from '../../components/skeletons';
import { courseListQuery } from '../../lib/routeLoaders';
import { queryClient } from '../../lib/queryClient';
import { HapticButton } from '../../components/HapticButton';
import { CourseThumbnail } from '../../components/CourseThumbnail';
import { CourseCard, Rating, formatPrice } from '../../components/CourseCard';
import { PageBand } from '../../components/PageBand';
import { ScrollChips } from '../../components/ScrollChips';
import { BottomSheet } from '../../components/BottomSheet';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { searchDoc, searchScore, suggestWords, type SearchDoc } from '../../lib/fuzzy';
import { academyAPI } from '../../academy/api';
import { useAcademy } from '../../academy/context';
import { useAuthDialog } from '../../academy/AuthDialog';
import { catalogCounts, catalogSummary, clmPlatforms, courseHref, formatDuration, pluralise } from '../../lib/courseMeta';
import { BookOpen, Clock, Layers, Search, X, SlidersHorizontal, LayoutGrid, Rows3, Infinity as InfinityIcon, BadgeCheck, Gauge, Check, RefreshCw } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

const LEVELS = ['Beginner', 'Intermediate', 'Advanced', 'Expert'];
const PRICES = [
  { id: 'free', label: 'Free', test: (c: any) => c.price_usd === 0 },
  { id: 'u1k', label: 'Under $1,000', test: (c: any) => c.price_usd > 0 && c.price_usd < 100000 },
  { id: '1k3k', label: '$1,000 to $3,000', test: (c: any) => c.price_usd >= 100000 && c.price_usd <= 300000 },
  { id: 'o3k', label: 'Over $3,000', test: (c: any) => c.price_usd > 300000 },
];
const SORTS = [
  { id: 'recommended', label: 'Recommended' },
  { id: 'popular', label: 'Most enrolled' },
  { id: 'rating', label: 'Highest rated' },
  { id: 'price-asc', label: 'Price: low to high' },
  { id: 'price-desc', label: 'Price: high to low' },
  { id: 'title', label: 'Title A to Z' },
];

interface Filters { category: string; level: string; price: string; rating: string; platform: string; q: string }
const NONE: Filters = { category: 'All', level: 'All', price: 'All', rating: 'All', platform: 'All', q: '' };
type Key = keyof Filters;

// Each course's searchable words are worked out once, not on every keystroke.
const docs = new WeakMap<object, SearchDoc>();
const docOf = (c: any): SearchDoc => { let d = docs.get(c); if (!d) { d = searchDoc(c); docs.set(c, d); } return d; };

function matches(c: any, f: Filters, skip?: Key): boolean {
  if (skip !== 'category' && f.category !== 'All' && (c.category || '').trim().toLowerCase() !== f.category.toLowerCase()) return false;
  if (skip !== 'level' && f.level !== 'All' && c.level !== f.level) return false;
  if (skip !== 'price' && f.price !== 'All' && !PRICES.find(p => p.id === f.price)!.test(c)) return false;
  if (skip !== 'rating' && f.rating !== 'All' && !(c.review_count > 0 && c.avg_rating >= 4)) return false;
  if (skip !== 'platform' && f.platform !== 'All' && !clmPlatforms(c.platforms).includes(f.platform)) return false;
  if (skip !== 'q' && f.q.trim() && searchScore(docOf(c), f.q) === 0) return false;
  return true;
}

interface Opt { id: string; label: string; count: number; on: boolean; onClick: () => void }

/** A filter group with a heading. A group in which no choice would change the list is not shown at all, rather than as a bare heading. */
function Group({ title, options }: { title: string; options: Opt[] }) {
  const shown = options.filter(o => o.on || o.count > 0);
  if (shown.length === 0) return null;
  return (
    <fieldset>
      <legend className="px-3 pb-1.5 pt-1 text-[11px] font-medium uppercase tracking-[0.08em] text-muted">{title}</legend>
      <ul className="space-y-0.5">
        {shown.map(o => (
          <li key={o.id}>
            <button
              type="button" aria-pressed={o.on} onClick={o.onClick}
              className={`learner-nav-item w-full justify-between text-left max-lg:min-h-[44px] ${o.on ? 'learner-nav-item--on' : ''}`}
            >
              <span className="truncate">{o.label}</span>
              <span className="tabular ml-3 rounded-full bg-slate-500/10 px-1.5 text-[11px] font-medium text-body">{o.count}</span>
            </button>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

export function CoursesComponent({ onOpenProposalModal }: { onOpenProposalModal: (service?: string) => void }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAcademy();
  const { openAuth } = useAuthDialog();
  const [courses, setCourses] = useState<any[]>([]);
  const [enrollments, setEnrollments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // The tab lives in the address (?tab=my-courses), so Back, refresh and a shared link all land on the same tab.
  const activeTab: 'catalog' | 'my-courses' = user && searchParams.get('tab') === 'my-courses' ? 'my-courses' : 'catalog';
  const setActiveTab = (tab: 'catalog' | 'my-courses') => setSearchParams(prev => {
    const next = new URLSearchParams(prev);
    if (tab === 'catalog') next.delete('tab'); else next.set('tab', tab);
    return next;
  });
  const [selectedCourseForModal, setSelectedCourseForModal] = useState<any>(null);

  const [filters, setFilters] = useState<Filters>({ ...NONE, q: searchParams.get('q') || '' });
  const [sort, setSort] = useState('recommended');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  // From 1024 px the filters sit in a sidebar the Filters button shows or hides; below that they open in a bottom sheet.
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const panelOpen = isDesktop && sidebarOpen;
  const searchRef = useRef<HTMLInputElement>(null);
  const set = (k: Key, v: string) => setFilters(f => ({ ...f, [k]: v }));

  // Escape closes the quick-view panel, as keyboard users expect from a dialog.
  useEffect(() => {
    if (!selectedCourseForModal) return;
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setSelectedCourseForModal(null); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedCourseForModal]);

  // The phone tab bar's Search item arrives as /courses?focus=search.
  useEffect(() => {
    if (!loading && searchParams.get('focus') === 'search') searchRef.current?.focus();
  }, [loading, searchParams]);

  useEffect(() => {
    setLoadFailed(false);
    setLoading(true);
    const fetchCourses = queryClient.fetchQuery(courseListQuery);
    const fetchEnrollments = user ? academyAPI.enrollments.list().catch(() => null) : Promise.resolve(null);
    Promise.all([fetchCourses, fetchEnrollments])
      .then(([resCourses, resEnrollments]) => {
        if (resCourses?.success) setCourses(resCourses.courses); else setLoadFailed(true);
        if (resEnrollments?.success) setEnrollments(resEnrollments.enrollments || []);
        setLoading(false);
      })
      .catch(() => { setLoadFailed(true); setLoading(false); });
  }, [user?.id, attempt]);

  const enrolledIds = useMemo(() => new Set(enrollments.map(e => e.course_id)), [enrollments]);
  const catalog = useMemo(() => courses.filter(c => !enrolledIds.has(c.id)), [courses, enrolledIds]);
  // A course saved without a category would otherwise show up as a blank chip in the track list.
  const categories: string[] = useMemo(() => {
    const seen = new Map<string, string>();
    for (const c of catalog) { const t = (c.category || '').trim(); if (t && !seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t); }
    return [...seen.values()];
  }, [catalog]);
  const platforms: string[] = useMemo(() => {
    const n: Record<string, number> = {};
    // Only CLM platforms that a live course teaches: no AI vendors, no product release labels, no "All platforms".
    for (const c of catalog) for (const p of clmPlatforms(c.platforms)) n[p] = (n[p] || 0) + 1;
    return Object.keys(n).sort((a, b) => n[b] - n[a] || a.localeCompare(b)).slice(0, 8);
  }, [catalog]);

  // The number beside each option counts what the list would hold if that option were chosen.
  const countFor = (k: Key, test: (c: any) => boolean) => catalog.filter(c => matches(c, filters, k) && test(c)).length;

  const results = useMemo(() => {
    const list = catalog.filter(c => matches(c, filters));
    // While searching, "Recommended" means best match first.
    if (sort === 'recommended' && filters.q.trim()) return [...list].sort((a, b) => searchScore(docOf(b), filters.q) - searchScore(docOf(a), filters.q));
    const by: Record<string, (a: any, b: any) => number> = {
      popular: (a, b) => (b.enrollment_count || 0) - (a.enrollment_count || 0),
      rating: (a, b) => (b.avg_rating || 0) - (a.avg_rating || 0) || (b.review_count || 0) - (a.review_count || 0),
      'price-asc': (a, b) => a.price_usd - b.price_usd,
      'price-desc': (a, b) => b.price_usd - a.price_usd,
      title: (a, b) => String(a.title).localeCompare(String(b.title)),
    };
    return by[sort] ? [...list].sort(by[sort]) : list;
  }, [catalog, filters, sort]);

  // What the empty state offers: the nearest spelling of a word the catalogue does not know, and the courses that match part of the query.
  const vocab = useMemo(() => new Set(catalog.flatMap(c => docOf(c).words)), [catalog]);
  const suggestions = useMemo(() => (filters.q.trim() ? suggestWords(filters.q, vocab) : []), [filters.q, vocab]);
  const nearMisses = useMemo(() => {
    const first = filters.q.trim().split(/\s+/)[0];
    return first ? catalog.filter(c => searchScore(docOf(c), first) > 0).slice(0, 3) : [];
  }, [catalog, filters.q]);

  const active: { key: Key; label: string }[] = [
    filters.category !== 'All' && { key: 'category' as Key, label: filters.category },
    filters.level !== 'All' && { key: 'level' as Key, label: filters.level },
    filters.price !== 'All' && { key: 'price' as Key, label: PRICES.find(p => p.id === filters.price)!.label },
    filters.rating !== 'All' && { key: 'rating' as Key, label: '4 stars and up' },
    filters.platform !== 'All' && { key: 'platform' as Key, label: filters.platform },
    filters.q.trim() && { key: 'q' as Key, label: `"${filters.q.trim()}"` },
  ].filter(Boolean) as { key: Key; label: string }[];
  const panelFilterCount = active.filter(a => a.key !== 'category' && a.key !== 'q').length;

  const enrolCourse = (course: any) => {
    const target = course.price_usd > 0 ? `/checkout/${course.id}` : courseHref(course);
    if (!user) openAuth('signup', { redirect: target });
    else navigate(target);
  };

  const search = (
    <div className="relative">
      <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" strokeWidth={1.5} aria-hidden="true" />
      <input
        ref={searchRef} type="search" value={filters.q} onChange={e => set('q', e.target.value)} placeholder="Search courses" aria-label="Search courses"
        className="min-h-[52px] w-full rounded-control border border-strong bg-surface pl-12 pr-4 text-base text-ink outline-none placeholder:text-muted focus:border-focus focus:ring-2 focus:ring-focus/40"
      />
    </div>
  );

  // The same four groups fill the sidebar on a wide screen and the bottom sheet on a narrow one.
  const filterGroups = (
    <div className="space-y-5">
      <Group title="Level" options={LEVELS.map(l => ({ id: l, label: l, count: countFor('level', c => c.level === l), on: filters.level === l, onClick: () => set('level', filters.level === l ? 'All' : l) }))} />
      <Group title="Price" options={PRICES.map(p => ({ id: p.id, label: p.label, count: countFor('price', p.test), on: filters.price === p.id, onClick: () => set('price', filters.price === p.id ? 'All' : p.id) }))} />
      {(catalog.some(c => c.review_count > 0) || filters.rating !== 'All') && (
        <Group title="Rating" options={[{ id: '4', label: '4 stars and up', count: countFor('rating', c => c.review_count > 0 && c.avg_rating >= 4), on: filters.rating !== 'All', onClick: () => set('rating', filters.rating === 'All' ? '4' : 'All') }]} />
      )}
      <Group title="Platform" options={platforms.map(p => ({ id: p, label: p, count: countFor('platform', c => clmPlatforms(c.platforms).includes(p)), on: filters.platform === p, onClick: () => set('platform', filters.platform === p ? 'All' : p) }))} />
    </div>
  );

  const sortControl = (
    <select aria-label="Sort courses" value={sort} onChange={e => setSort(e.target.value)} className="min-h-[40px] rounded-control border border-strong bg-surface px-3 text-sm text-ink outline-none focus:border-focus focus:ring-2 focus:ring-focus/40">
      {SORTS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  );

  return (
    <div className="min-h-screen">
      <Helmet>
        <title>Courses | SpotCLM Academy</title>
        <meta name="description" content="Courses on contract lifecycle management, from contract basics to running CLM platforms like Ironclad, Icertis, Sirion and Leah." />
      </Helmet>

      <PageBand
        title="Courses"
        subtitle={courses.length > 0 ? catalogSummary(catalog.length, catalogCounts(courses).tracks, courses.length - catalog.length) : 'Contract lifecycle management, from contract basics to running the platform'}
        aside={activeTab === 'catalog' ? search : undefined}
        compact={!!user}
      >
        {!user && <ul className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-300">
          <li className="flex items-center gap-2"><InfinityIcon className="h-4 w-4 text-sky-300" strokeWidth={1.5} aria-hidden="true" /> Lifetime access</li>
          <li className="flex items-center gap-2"><BadgeCheck className="h-4 w-4 text-sky-300" strokeWidth={1.5} aria-hidden="true" /> Certificate anyone can verify</li>
          <li className="flex items-center gap-2"><Gauge className="h-4 w-4 text-sky-300" strokeWidth={1.5} aria-hidden="true" /> Learn at your own pace</li>
        </ul>}
        {user && (
          <div role="tablist" aria-label="Catalog or your courses" className="mt-4 flex gap-1">
            {([['catalog', 'Catalog'], ['my-courses', 'My courses']] as const).map(([id, label]) => (
              <button
                key={id} role="tab" aria-selected={activeTab === id} onClick={() => setActiveTab(id)}
                className={`flex min-h-[40px] items-center gap-2 rounded-control px-4 text-sm font-medium transition-colors ${activeTab === id ? 'bg-white text-[#0a255c]' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}
              >
                {label}
                {id === 'my-courses' && enrollments.length > 0 && <span className="tabular font-mono text-xs opacity-80">{enrollments.length}</span>}
              </button>
            ))}
          </div>
        )}
      </PageBand>

      {loading ? (
        <CatalogBodySkeleton panelOpen={panelOpen} />
      ) : loadFailed ? (
        <div className="page-frame py-16">
          <div role="alert" className="mx-auto max-w-md rounded-card border border-line bg-surface px-6 py-12 text-center">
            <BookOpen className="mx-auto mb-4 h-10 w-10 text-subtle" strokeWidth={1.5} aria-hidden="true" />
            <h2 className="text-lg font-semibold text-ink">We couldn't load the courses</h2>
            <p className="mt-1 text-sm text-muted">This is usually a dropped connection. Try again in a moment.</p>
            <button type="button" onClick={() => setAttempt(n => n + 1)} className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-5 text-sm font-medium text-on-primary transition-colors hover:bg-primary-hover">
              <RefreshCw className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /> Try again
            </button>
          </div>
        </div>
      ) : activeTab === 'catalog' ? (
        <div>
          {/* Toolbar: Filters, then category chips that scroll sideways, then Sort and the view switch as their own controls */}
          <div className="glass-bar sticky top-[60px] z-30 md:top-[68px]">
            <div className="page-frame flex items-center gap-3 py-3">
              <button
                type="button" onClick={() => (isDesktop ? setSidebarOpen(o => !o) : setSheetOpen(true))}
                aria-expanded={isDesktop ? panelOpen : sheetOpen} aria-controls={isDesktop ? 'filter-panel' : undefined} aria-haspopup={isDesktop ? undefined : 'dialog'}
                className={`flex min-h-[44px] shrink-0 items-center gap-2 rounded-control border px-3 text-sm font-medium transition-colors lg:min-h-[40px] ${panelOpen ? 'border-primary bg-surface-2 text-primary' : 'border-strong bg-surface text-ink hover:bg-surface-2'}`}
              >
                <SlidersHorizontal className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                Filters
                {panelFilterCount > 0 && <span aria-label={`${panelFilterCount} active`} className="tabular flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs font-semibold text-on-primary">{panelFilterCount}</span>}
              </button>
              <ScrollChips label="Category" className="flex-1">
                {['All', ...categories].map(cat => {
                  const on = filters.category === cat;
                  return (
                    <button
                      key={cat} type="button" aria-pressed={on} onClick={() => set('category', cat)}
                      className={`min-h-[44px] shrink-0 rounded-full border px-3.5 text-sm transition-colors lg:min-h-[40px] ${on ? 'border-primary bg-primary font-medium text-on-primary shadow-[0_6px_16px_-8px_rgb(10_37_92/0.6)]' : 'border-[color:var(--glass-edge)] bg-[color:var(--glass-bg)] text-body hover:bg-[color:var(--glass-bg-strong)] hover:text-ink'}`}
                    >
                      {on && <Check className="mr-1.5 inline h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />}{cat}
                    </button>
                  );
                })}
              </ScrollChips>
              <div className="hidden shrink-0 md:block">{sortControl}</div>
              <div className="hidden shrink-0 rounded-control border border-strong bg-surface p-0.5 lg:flex" role="group" aria-label="Layout">
                {([['grid', LayoutGrid, 'Grid view'], ['list', Rows3, 'List view']] as const).map(([id, Icon, label]) => (
                  <button key={id} type="button" aria-label={label} aria-pressed={view === id} onClick={() => setView(id)} className={`flex h-9 w-9 items-center justify-center rounded-[10px] transition-colors ${view === id ? 'bg-primary text-on-primary' : 'text-muted hover:text-ink'}`}>
                    <Icon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="page-frame py-8 md:py-10">
            <div className={panelOpen ? 'grid gap-8 lg:grid-cols-[236px_minmax(0,1fr)] lg:gap-8 xl:gap-10' : ''}>
              {panelOpen && (
                <aside id="filter-panel" aria-label="Filters" className="glass rounded-card p-3 lg:sticky lg:top-[140px] lg:max-h-[calc(100dvh-10rem)] lg:self-start lg:overflow-y-auto">
                  {filterGroups}
                </aside>
              )}

              <div className="min-w-0">
                <h2 className="sr-only">Course list</h2>
                <div className="mb-5 flex flex-wrap items-center gap-2">
                  <p className="tabular mr-2 text-sm text-muted" aria-live="polite">{pluralise(results.length, 'course')}</p>
                  {active.map(a => (
                    <button key={a.key} type="button" onClick={() => set(a.key, a.key === 'q' ? '' : 'All')} aria-label={`Remove filter ${a.label}`}
                      className="flex min-h-[32px] items-center gap-1.5 rounded-control border border-strong bg-surface px-2.5 text-sm text-ink transition-colors hover:bg-surface-2">
                      {a.label} <X className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    </button>
                  ))}
                  {active.length > 1 && <button type="button" onClick={() => setFilters(NONE)} className="ml-1 text-sm font-medium text-link hover:underline">Clear all</button>}
                  <div className="ml-auto md:hidden">{sortControl}</div>
                </div>

                {results.length > 0 ? (
                  <div className={view === 'list' ? 'grid gap-4' : panelOpen ? 'grid gap-4 sm:grid-cols-2 sm:gap-5 xl:grid-cols-3 2xl:grid-cols-4' : 'grid gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4'}>
                    {results.map(course => <CourseCard key={course.id} course={course} layout={view} onPreview={setSelectedCourseForModal} enrollment={enrollments.find(e => e.course_id === course.id) || null} />)}
                  </div>
                ) : (
                  <div className="rounded-card border border-dashed border-strong bg-surface px-6 py-14 text-center">
                    <BookOpen className="mx-auto mb-4 h-10 w-10 text-subtle" strokeWidth={1.5} aria-hidden="true" />
                    <h3 className="text-lg font-medium text-ink">{filters.q.trim() ? `No courses match "${filters.q.trim()}"` : 'No courses match these filters'}</h3>
                    {suggestions.length > 0 ? (
                      <p className="mt-2 text-sm text-muted">
                        Did you mean{' '}
                        {suggestions.map((sg, i) => (
                          <span key={sg.from}>{i > 0 && ' and '}<button type="button" onClick={() => set('q', filters.q.replace(new RegExp(sg.from, 'i'), sg.to))} className="font-medium text-link underline underline-offset-2 hover:no-underline">{sg.to}</button></span>
                        ))}
                        ?
                      </p>
                    ) : (
                      <p className="mt-1 text-sm text-muted">{filters.q.trim() ? 'Try a shorter search, or remove a filter.' : 'Remove a filter to see more courses.'}</p>
                    )}
                    <button type="button" onClick={() => setFilters(NONE)} className="mt-5 inline-flex min-h-[44px] items-center rounded-control border border-strong bg-surface px-5 text-sm font-medium text-ink transition-colors hover:bg-surface-2">Clear all filters</button>
                    {nearMisses.length > 0 && active.length > 1 && (
                      <div className="mt-8 border-t border-line pt-6 text-left">
                        <p className="text-sm font-medium text-ink">Courses with part of your search</p>
                        <ul className="mt-2 space-y-1">
                          {nearMisses.map(c => <li key={c.id}><Link to={courseHref(c)} className="text-sm text-link hover:underline">{c.title}</Link></li>)}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="page-frame grid gap-5 py-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {enrollments.map((enr: any) => (
            <article key={enr.enrollment_id} className="glass glass-hover flex flex-col overflow-hidden rounded-card">
              <div className="relative aspect-[16/9] overflow-hidden bg-slate-100 dark:bg-slate-800">
                <CourseThumbnail imageUrl={enr.image_url} title={enr.title} category={enr.category} />
              </div>
              <div className="flex flex-1 flex-col p-5">
                <h3 className="line-clamp-2 text-lg font-semibold leading-snug tracking-tight text-slate-900 dark:text-white">{enr.title}</h3>
                <div className="mt-auto pt-5">
                  <div className="mb-2 flex justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>Progress</span>
                    <span className="tabular font-mono">{enr.progress_percent}%</span>
                  </div>
                  <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div className="h-full rounded-full bg-sky-500" style={{ width: `${enr.progress_percent}%` }} />
                  </div>
                  <HapticButton
                    onClick={async () => {
                      try {
                        const startRes = await academyAPI.courses.start(enr.course_id);
                        if (startRes?.lessonId) navigate(`/course-player/${enr.course_id}/lesson/${startRes.lessonId}`);
                        else navigate(`/courses/${enr.course_id}`);
                      } catch {
                        navigate(`/courses/${enr.course_id}`);
                      }
                    }}
                    className="flex min-h-[44px] w-full items-center justify-center rounded-control bg-primary text-sm font-medium text-on-primary transition-colors hover:bg-primary-hover"
                  >
                    {enr.progress_percent === 100 ? 'Review course' : 'Resume course'}
                  </HapticButton>
                </div>
              </div>
            </article>
          ))}
          {enrollments.length === 0 && (
            <div className="col-span-full rounded-card border border-dashed border-slate-300 bg-white px-6 py-20 text-center dark:border-slate-700 dark:bg-slate-900/50">
              <BookOpen className="mx-auto mb-4 h-10 w-10 text-slate-300" strokeWidth={1.5} aria-hidden="true" />
              <h3 className="text-lg font-medium text-slate-900 dark:text-white">You haven't enrolled in a course yet</h3>
              <p className="mb-4 mt-1 text-sm text-slate-500">When you do, it shows up here with your progress.</p>
              <button type="button" onClick={() => setActiveTab('catalog')} className="text-sm font-medium text-link hover:underline">Explore the catalog</button>
            </div>
          )}
        </div>
      )}

      <BottomSheet
        open={sheetOpen && !isDesktop} onClose={() => setSheetOpen(false)} title="Filters"
        footer={(
          <div className="flex gap-3">
            <button type="button" onClick={() => setFilters(f => ({ ...NONE, q: f.q, category: f.category }))} disabled={panelFilterCount === 0} className="min-h-[48px] rounded-control border border-strong bg-surface px-5 text-sm font-medium text-ink transition-colors hover:bg-surface-2 disabled:opacity-50">Clear</button>
            <button type="button" onClick={() => setSheetOpen(false)} className="min-h-[48px] flex-1 rounded-control bg-primary text-sm font-medium text-on-primary transition-colors hover:bg-primary-hover">Show {pluralise(results.length, 'course')}</button>
          </div>
        )}
      >
        {filterGroups}
      </BottomSheet>

      {/* Held back until the list is in, so the banner is not painted first and then pushed down. */}
      {!loading && <BottomCTA onOpenProposalModal={onOpenProposalModal} />}

      {/* The portal must wrap AnimatePresence, not the other way round: AnimatePresence only tracks
          real React elements and silently drops a portal child, which is why this panel never opened.
          The typeof guard keeps the build-time prerender (no DOM) from touching document. */}
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {selectedCourseForModal && (
            <div key="quick-view" className="fixed inset-0 z-[100] flex justify-end overflow-hidden">
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 bg-slate-900/50" onClick={() => setSelectedCourseForModal(null)} />
              <motion.div
                initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }}
                transition={{ type: 'spring', damping: 28, stiffness: 240 }}
                role="dialog" aria-modal="true" aria-label={selectedCourseForModal.title}
                className="relative flex h-full w-full max-w-md flex-col overflow-hidden bg-white shadow-floating dark:bg-slate-900"
              >
                <div className="relative h-64 shrink-0 bg-slate-100 dark:bg-slate-800">
                  <CourseThumbnail imageUrl={selectedCourseForModal.image_url} title={selectedCourseForModal.title} category={selectedCourseForModal.category} iconClassName="w-16 h-16" />
                  <button onClick={() => setSelectedCourseForModal(null)} aria-label="Close course preview" className="absolute right-4 top-4 rounded-full bg-black/30 p-2 text-white transition-colors hover:bg-black/50">
                    <X className="h-5 w-5" strokeWidth={1.5} />
                  </button>
                </div>

                <div className="flex flex-1 flex-col overflow-y-auto p-6">
                  <p className="text-sm text-slate-500">{selectedCourseForModal.category}{selectedCourseForModal.instructor_name ? ` · ${selectedCourseForModal.instructor_name}` : ''}</p>
                  <h2 className="mt-1 text-2xl font-semibold leading-tight tracking-tight text-slate-900 dark:text-white">{selectedCourseForModal.title}</h2>
                  <Rating value={selectedCourseForModal.avg_rating} count={selectedCourseForModal.review_count} className="mt-3" />
                  <p className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-600 dark:text-slate-400">
                    <span className="flex items-center gap-1.5"><Layers className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /> {selectedCourseForModal.level}</span>
                    <span className="flex items-center gap-1.5"><Clock className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /> {formatDuration(selectedCourseForModal.duration) || 'Self-paced'}</span>
                  </p>

                  <h3 className="mt-8 text-sm font-medium text-slate-900 dark:text-white">About this course</h3>
                  <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{selectedCourseForModal.description}</p>

                  <div className="sticky bottom-0 mt-8 border-t border-slate-100 bg-white pt-6 dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex items-baseline justify-between">
                      <p className="tabular text-2xl font-semibold text-slate-900 dark:text-white">{formatPrice(selectedCourseForModal.price_usd)}</p>
                      <button type="button" onClick={() => navigate(courseHref(selectedCourseForModal))} className="text-sm font-medium text-link hover:underline">Full details</button>
                    </div>
                    <HapticButton
                      onClick={() => enrolCourse(selectedCourseForModal)}
                      className="mt-4 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-control bg-primary text-sm font-medium text-on-primary transition-colors hover:bg-primary-hover"
                    >
                      {selectedCourseForModal.price_usd > 0 ? 'Enroll now' : 'Start free'}
                    </HapticButton>
                  </div>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </div>
  );
}

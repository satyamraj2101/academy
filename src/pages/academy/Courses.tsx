import { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Helmet } from 'react-helmet-async';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BottomCTA } from '../shared';
import { CatalogBodySkeleton } from '../../components/skeletons';
import { courseListQuery } from '../../lib/routeLoaders';
import { queryClient } from '../../lib/queryClient';
import { HapticButton } from '../../components/HapticButton';
import { CourseThumbnail } from '../../components/CourseThumbnail';
import { CourseCard, Rating, formatPrice } from '../../components/CourseCard';
import { PageBand } from '../../components/PageBand';
import { academyAPI } from '../../academy/api';
import { useAcademy } from '../../academy/context';
import { useAuthDialog } from '../../academy/AuthDialog';
import { catalogCounts, catalogSummary, clmPlatforms, courseHref, formatDuration, pluralise } from '../../lib/courseMeta';
import { BookOpen, Clock, Layers, Search, X, SlidersHorizontal, LayoutGrid, Rows3, Infinity as InfinityIcon, BadgeCheck, Gauge, Check } from 'lucide-react';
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

function matches(c: any, f: Filters, skip?: Key): boolean {
  if (skip !== 'category' && f.category !== 'All' && (c.category || '').trim().toLowerCase() !== f.category.toLowerCase()) return false;
  if (skip !== 'level' && f.level !== 'All' && c.level !== f.level) return false;
  if (skip !== 'price' && f.price !== 'All' && !PRICES.find(p => p.id === f.price)!.test(c)) return false;
  if (skip !== 'rating' && f.rating !== 'All' && !(c.review_count > 0 && c.avg_rating >= 4)) return false;
  if (skip !== 'platform' && f.platform !== 'All' && !clmPlatforms(c.platforms).includes(f.platform)) return false;
  if (skip !== 'q' && f.q.trim() && !`${c.title} ${c.description} ${c.category}`.toLowerCase().includes(f.q.trim().toLowerCase())) return false;
  return true;
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-900 dark:text-white">{title}</legend>
      <ul className="mt-2 space-y-0.5">{children}</ul>
    </fieldset>
  );
}

function Option({ label, count, on, onClick }: { label: string; count: number; on: boolean; onClick: () => void }) {
  if (!on && count === 0) return null;
  return (
    <li>
      <button
        type="button" aria-pressed={on} onClick={onClick}
        className={`flex min-h-[36px] w-full items-center justify-between rounded-control px-3 text-left text-sm transition-colors ${on ? 'bg-primary font-medium text-on-primary' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'}`}
      >
        <span className="truncate">{label}</span>
        <span className="tabular ml-3 font-mono text-xs opacity-70">{count}</span>
      </button>
    </li>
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
  const [panelOpen, setPanelOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1024);
  const set = (k: Key, v: string) => setFilters(f => ({ ...f, [k]: v }));

  // Escape closes the quick-view panel, as keyboard users expect from a dialog.
  useEffect(() => {
    if (!selectedCourseForModal) return;
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setSelectedCourseForModal(null); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedCourseForModal]);

  useEffect(() => {
    const fetchCourses = queryClient.fetchQuery(courseListQuery);
    const fetchEnrollments = user ? academyAPI.enrollments.list().catch(() => null) : Promise.resolve(null);
    Promise.all([fetchCourses, fetchEnrollments])
      .then(([resCourses, resEnrollments]) => {
        if (resCourses?.success) setCourses(resCourses.courses);
        if (resEnrollments?.success) setEnrollments(resEnrollments.enrollments || []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [user?.id]);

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
    const by: Record<string, (a: any, b: any) => number> = {
      popular: (a, b) => (b.enrollment_count || 0) - (a.enrollment_count || 0),
      rating: (a, b) => (b.avg_rating || 0) - (a.avg_rating || 0) || (b.review_count || 0) - (a.review_count || 0),
      'price-asc': (a, b) => a.price_usd - b.price_usd,
      'price-desc': (a, b) => b.price_usd - a.price_usd,
      title: (a, b) => String(a.title).localeCompare(String(b.title)),
    };
    return by[sort] ? [...list].sort(by[sort]) : list;
  }, [catalog, filters, sort]);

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
      <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" strokeWidth={1.5} aria-hidden="true" />
      <input
        type="search" value={filters.q} onChange={e => set('q', e.target.value)} placeholder="Search courses" aria-label="Search courses"
        className="min-h-[52px] w-full rounded-control border border-transparent bg-white pl-12 pr-4 text-base text-slate-900 outline-none placeholder:text-slate-500 focus:border-sky-400 focus:ring-2 focus:ring-sky-400/40"
      />
    </div>
  );

  return (
    <div className="min-h-screen bg-surface-50 dark:bg-surface-950">
      <Helmet>
        <title>Courses | SpotCLM Academy</title>
        <meta name="description" content="Courses on contract lifecycle management, from contract basics to running CLM platforms like Ironclad, Icertis, Sirion and Leah." />
      </Helmet>

      <PageBand
        title="Courses"
        subtitle={courses.length > 0 ? catalogSummary(catalog.length, catalogCounts(courses).tracks, courses.length - catalog.length) : 'Contract lifecycle management, from contract basics to running the platform'}
        aside={activeTab === 'catalog' ? search : undefined}
      >
        <ul className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-300">
          <li className="flex items-center gap-2"><InfinityIcon className="h-4 w-4 text-sky-300" strokeWidth={1.5} aria-hidden="true" /> Lifetime access</li>
          <li className="flex items-center gap-2"><BadgeCheck className="h-4 w-4 text-sky-300" strokeWidth={1.5} aria-hidden="true" /> Certificate anyone can verify</li>
          <li className="flex items-center gap-2"><Gauge className="h-4 w-4 text-sky-300" strokeWidth={1.5} aria-hidden="true" /> Learn at your own pace</li>
        </ul>
        {user && (
          <div role="tablist" aria-label="Catalog or your courses" className="mt-5 flex gap-1">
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
      ) : activeTab === 'catalog' ? (
        <div>
          {/* Toolbar: category chips on the left, view controls on the right */}
          <div className="sticky top-[60px] z-30 border-b border-slate-200 bg-surface-50/95 backdrop-blur dark:border-slate-800 dark:bg-surface-950/95 md:top-[68px]">
            <div className="page-frame flex items-center gap-3 py-3">
              <button
                type="button" onClick={() => setPanelOpen(o => !o)} aria-expanded={panelOpen} aria-controls="filter-panel"
                className={`flex min-h-[40px] shrink-0 items-center gap-2 rounded-control border px-3 text-sm font-medium transition-colors ${panelOpen ? 'border-primary bg-surface-2 text-primary' : 'border-strong bg-surface text-ink hover:bg-surface-2'}}`}
              >
                <SlidersHorizontal className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                Filters{panelFilterCount > 0 && <span className="tabular font-mono text-xs">{panelFilterCount}</span>}
              </button>
              <div className="hide-scrollbar flex min-w-0 flex-1 gap-2 overflow-x-auto" role="group" aria-label="Category">
                {['All', ...categories].map(cat => {
                  const on = filters.category === cat;
                  return (
                    <button
                      key={cat} type="button" aria-pressed={on} onClick={() => set('category', cat)}
                      className={`min-h-[40px] shrink-0 rounded-full px-3.5 text-sm transition-colors ${on ? 'border border-primary bg-surface-2 font-medium text-primary dark:text-link dark:border-link' : 'border border-line bg-surface text-muted hover:bg-slate-100 dark:hover:bg-slate-800'}`}
                    >
                      {on && <Check className="mr-1.5 inline h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />}{cat}
                    </button>
                  );
                })}
              </div>
              <label className="hidden shrink-0 items-center gap-2 text-sm text-slate-600 dark:text-slate-400 md:flex">
                <span className="sr-only md:not-sr-only">Sort</span>
                <select value={sort} onChange={e => setSort(e.target.value)} className="min-h-[40px] rounded-control border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-[#0a255c] dark:border-slate-700 dark:bg-slate-900 dark:text-white">
                  {SORTS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
              </label>
              <div className="hidden shrink-0 rounded-control border border-slate-300 p-0.5 dark:border-slate-700 sm:flex" role="group" aria-label="Layout">
                {([['grid', LayoutGrid, 'Grid view'], ['list', Rows3, 'List view']] as const).map(([id, Icon, label]) => (
                  <button key={id} type="button" aria-label={label} aria-pressed={view === id} onClick={() => setView(id)} className={`flex h-9 w-9 items-center justify-center rounded-[10px] transition-colors ${view === id ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'}`}>
                    <Icon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="page-frame py-8 md:py-10">
            <div className={panelOpen ? 'grid gap-8 lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-10' : ''}>
              {panelOpen && (
                <aside id="filter-panel" aria-label="Filters" className="space-y-7 lg:sticky lg:top-[136px] lg:self-start">
                  <Group title="Level">
                    {LEVELS.map(l => <Option key={l} label={l} count={countFor('level', c => c.level === l)} on={filters.level === l} onClick={() => set('level', filters.level === l ? 'All' : l)} />)}
                  </Group>
                  <Group title="Price">
                    {PRICES.map(p => <Option key={p.id} label={p.label} count={countFor('price', p.test)} on={filters.price === p.id} onClick={() => set('price', filters.price === p.id ? 'All' : p.id)} />)}
                  </Group>
                  {(catalog.some(c => c.review_count > 0) || filters.rating !== 'All') && (
                    <Group title="Rating">
                      <Option label="4 stars and up" count={countFor('rating', c => c.review_count > 0 && c.avg_rating >= 4)} on={filters.rating !== 'All'} onClick={() => set('rating', filters.rating === 'All' ? '4' : 'All')} />
                    </Group>
                  )}
                  {platforms.length > 0 && (
                    <Group title="Platform">
                      {platforms.map(p => <Option key={p} label={p} count={countFor('platform', c => clmPlatforms(c.platforms).includes(p))} on={filters.platform === p} onClick={() => set('platform', filters.platform === p ? 'All' : p)} />)}
                    </Group>
                  )}
                </aside>
              )}

              <div className="min-w-0">
                <div className="mb-5 flex flex-wrap items-center gap-2">
                  <p className="tabular mr-2 text-sm text-slate-600 dark:text-slate-400" aria-live="polite">{pluralise(results.length, 'course')}</p>
                  {active.map(a => (
                    <button key={a.key} type="button" onClick={() => set(a.key, a.key === 'q' ? '' : 'All')} aria-label={`Remove filter ${a.label}`}
                      className="flex min-h-[32px] items-center gap-1.5 rounded-control border border-slate-300 bg-white px-2.5 text-sm text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                      {a.label} <X className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    </button>
                  ))}
                  {active.length > 1 && <button type="button" onClick={() => setFilters(NONE)} className="ml-1 text-sm font-medium text-link hover:underline">Clear all</button>}
                  <label className="ml-auto flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400 md:hidden">
                    Sort
                    <select value={sort} onChange={e => setSort(e.target.value)} className="min-h-[36px] rounded-control border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
                      {SORTS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </select>
                  </label>
                </div>

                {results.length > 0 ? (
                  <div className={view === 'list' ? 'grid gap-4' : panelOpen ? 'grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4' : 'grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'}>
                    {results.map(course => <CourseCard key={course.id} course={course} layout={view} onPreview={setSelectedCourseForModal} enrollment={enrollments.find(e => e.course_id === course.id) || null} />)}
                  </div>
                ) : (
                  <div className="rounded-card border border-dashed border-slate-300 bg-white px-6 py-20 text-center dark:border-slate-700 dark:bg-slate-900/50">
                    <BookOpen className="mx-auto mb-4 h-10 w-10 text-slate-300" strokeWidth={1.5} aria-hidden="true" />
                    <h3 className="text-lg font-medium text-slate-900 dark:text-white">No courses match</h3>
                    <p className="mt-1 text-sm text-slate-500">Try another search word, or remove a filter.</p>
                    <button type="button" onClick={() => setFilters(NONE)} className="mt-5 text-sm font-medium text-link hover:underline">Clear all filters</button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="page-frame grid gap-5 py-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {enrollments.map((enr: any) => (
            <article key={enr.enrollment_id} className="flex flex-col overflow-hidden rounded-card border border-slate-200 bg-white transition-[box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-raised dark:border-slate-800 dark:bg-slate-900">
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

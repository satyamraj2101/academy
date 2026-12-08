import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Helmet } from 'react-helmet-async';
import { useNavigate } from 'react-router-dom';
import { BottomCTA } from '../shared';
import { HapticButton } from '../../components/HapticButton';
import { CourseThumbnail } from '../../components/CourseThumbnail';
import { CourseCard, formatPrice } from '../../components/CourseCard';
import { PageBand } from '../../components/PageBand';
import { academyAPI } from '../../academy/api';
import { useAcademy } from '../../academy/context';
import { Loader2, BookOpen, Star, Clock, Layers, Search, X, SlidersHorizontal } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

const LEVELS = ['Beginner', 'Intermediate', 'Advanced', 'Expert'];
const SORTS = [
  { id: 'recommended', label: 'Recommended' },
  { id: 'price-asc', label: 'Price: low to high' },
  { id: 'price-desc', label: 'Price: high to low' },
  { id: 'title', label: 'Title A to Z' },
];

function FilterGroup({ label, allLabel, options, value, onChange, counts }: {
  label: string; allLabel: string; options: string[]; value: string; onChange: (v: string) => void; counts: Record<string, number>;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-900 dark:text-white">{label}</legend>
      <ul className="mt-3 space-y-1">
        {['All', ...options].map(o => {
          const on = value === o;
          const n = o === 'All' ? Object.values(counts).reduce((a, b) => a + b, 0) : counts[o] || 0;
          if (o !== 'All' && n === 0) return null;
          return (
            <li key={o}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onChange(o)}
                className={`flex min-h-[36px] w-full items-center justify-between rounded-control px-3 text-left text-sm transition-colors ${on ? 'bg-[#0a255c] font-medium text-white dark:bg-sky-400 dark:text-[#0a255c]' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'}`}
              >
                <span className="truncate">{o === 'All' ? allLabel : o}</span>
                <span className="tabular ml-3 font-mono text-xs opacity-70">{n}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

export function CoursesComponent({ onOpenProposalModal }: { onOpenProposalModal: (service?: string) => void }) {
  const navigate = useNavigate();
  const { user } = useAcademy();
  const [courses, setCourses] = useState<any[]>([]);
  const [enrollments, setEnrollments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'catalog' | 'my-courses'>('catalog');
  const [selectedCourseForModal, setSelectedCourseForModal] = useState<any>(null);

  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [selectedLevel, setSelectedLevel] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [sort, setSort] = useState('recommended');
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Escape closes the quick-view panel, as keyboard users expect from a dialog.
  useEffect(() => {
    if (!selectedCourseForModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedCourseForModal(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedCourseForModal]);

  useEffect(() => {
    const fetchCourses = academyAPI.courses.list();
    const fetchEnrollments = user ? academyAPI.enrollments.list().catch(() => null) : Promise.resolve(null);

    Promise.all([fetchCourses, fetchEnrollments])
      .then(([resCourses, resEnrollments]) => {
        if (resCourses?.success) setCourses(resCourses.courses);
        if (resEnrollments?.success) setEnrollments(resEnrollments.enrollments || []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [user]);

  const categories: string[] = Array.from(new Set(courses.map(c => c.category)));
  const enrolledCourseIds = new Set(enrollments.map(e => e.course_id));
  const catalogCourses = courses.filter(c => !enrolledCourseIds.has(c.id));

  const matchesSearch = (c: any) => !searchQuery.trim() || `${c.title} ${c.description}`.toLowerCase().includes(searchQuery.trim().toLowerCase());
  // Counts next to each filter follow the other filters, so a number always matches what the list would show.
  const categoryCounts: Record<string, number> = {};
  const levelCounts: Record<string, number> = {};
  for (const c of catalogCourses) {
    if (!matchesSearch(c)) continue;
    if (selectedLevel === 'All' || c.level === selectedLevel) categoryCounts[c.category] = (categoryCounts[c.category] || 0) + 1;
    if (selectedCategory === 'All' || c.category === selectedCategory) levelCounts[c.level] = (levelCounts[c.level] || 0) + 1;
  }

  const filteredCourses = catalogCourses
    .filter(c => (selectedCategory === 'All' || c.category === selectedCategory) && (selectedLevel === 'All' || c.level === selectedLevel) && matchesSearch(c))
    .sort((a, b) => {
      if (sort === 'price-asc') return a.price_usd - b.price_usd;
      if (sort === 'price-desc') return b.price_usd - a.price_usd;
      if (sort === 'title') return String(a.title).localeCompare(String(b.title));
      return 0;
    });

  const filtered = selectedCategory !== 'All' || selectedLevel !== 'All' || searchQuery.trim() !== '';
  const clearFilters = () => { setSelectedCategory('All'); setSelectedLevel('All'); setSearchQuery(''); };

  return (
    <div className="min-h-screen bg-surface-50 dark:bg-surface-950">
      <Helmet>
        <title>Course Catalog | SpotCLM Academy</title>
      </Helmet>

      <PageBand
        title="Course catalog"
        subtitle="Role-based training for contract lifecycle management, from your first repository to enterprise deployment."
      >
        {activeTab === 'catalog' && (
          <div className="relative mt-8 max-w-2xl">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search courses"
              aria-label="Search courses"
              className="min-h-[56px] w-full rounded-control border border-transparent bg-white pl-12 pr-4 text-base text-slate-900 shadow-raised outline-none placeholder:text-slate-500 focus:border-sky-400 focus:ring-2 focus:ring-sky-400/40"
            />
          </div>
        )}
        {user && (
          <div role="tablist" aria-label="Catalog or your courses" className="mt-8 flex gap-1 overflow-x-auto hide-scrollbar">
            {([['catalog', 'Catalog'], ['my-courses', 'My courses']] as const).map(([id, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={activeTab === id}
                onClick={() => setActiveTab(id)}
                className={`flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-control px-4 text-sm font-medium transition-colors ${activeTab === id ? 'bg-white text-[#0a255c]' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}
              >
                {label}
                {id === 'my-courses' && enrollments.length > 0 && (
                  <span className="tabular font-mono text-xs opacity-80">{enrollments.length}</span>
                )}
              </button>
            ))}
          </div>
        )}
      </PageBand>

      <div className="page-frame py-10 md:py-14">
        {loading ? (
          <div className="flex justify-center py-24"><Loader2 className="h-8 w-8 animate-spin text-slate-500" aria-label="Loading courses" /></div>
        ) : activeTab === 'catalog' ? (
          <div className="grid gap-8 lg:grid-cols-[256px_minmax(0,1fr)] lg:gap-12">
            {/* Filters */}
            <aside aria-label="Filters">
              <button
                type="button"
                onClick={() => setFiltersOpen(o => !o)}
                aria-expanded={filtersOpen}
                className="flex min-h-[44px] w-full items-center justify-between rounded-control border border-slate-200 bg-white px-4 text-sm font-medium text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-white lg:hidden"
              >
                <span className="flex items-center gap-2"><SlidersHorizontal className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /> Filters</span>
                {filtered && <span className="text-xs text-sky-700 dark:text-sky-300">On</span>}
              </button>
              <div className={`${filtersOpen ? 'mt-4 block' : 'hidden'} space-y-8 lg:sticky lg:top-24 lg:mt-0 lg:block`}>
                <FilterGroup label="Category" allLabel="All categories" options={categories} value={selectedCategory} onChange={setSelectedCategory} counts={categoryCounts} />
                <FilterGroup label="Level" allLabel="All levels" options={LEVELS} value={selectedLevel} onChange={setSelectedLevel} counts={levelCounts} />
                {filtered && (
                  <button type="button" onClick={clearFilters} className="text-sm font-medium text-[#0a255c] hover:underline dark:text-sky-300">
                    Clear filters
                  </button>
                )}
              </div>
            </aside>

            {/* Results */}
            <div>
              <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
                <p className="tabular text-sm text-slate-600 dark:text-slate-400" aria-live="polite">
                  {filteredCourses.length} course{filteredCourses.length === 1 ? '' : 's'}
                </p>
                <label className="flex items-center gap-3 text-sm text-slate-600 dark:text-slate-400">
                  Sort by
                  <select
                    value={sort}
                    onChange={e => setSort(e.target.value)}
                    className="min-h-[40px] rounded-control border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-[#0a255c] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
                  >
                    {SORTS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
                </label>
              </div>

              {filteredCourses.length > 0 ? (
                <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                  {filteredCourses.map(course => (
                    <CourseCard key={course.id} course={course} onPreview={setSelectedCourseForModal} />
                  ))}
                </div>
              ) : (
                <div className="rounded-card border border-dashed border-slate-300 bg-white px-6 py-20 text-center dark:border-slate-700 dark:bg-slate-900/50">
                  <BookOpen className="mx-auto mb-4 h-10 w-10 text-slate-300" strokeWidth={1.5} aria-hidden="true" />
                  <h3 className="text-lg font-medium text-slate-900 dark:text-white">No courses match</h3>
                  <p className="mt-1 text-sm text-slate-500">Try a different search or clear the filters.</p>
                  {filtered && <button type="button" onClick={clearFilters} className="mt-5 text-sm font-medium text-[#0a255c] hover:underline dark:text-sky-300">Clear filters</button>}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {enrollments.map((enr: any) => (
              <article key={enr.enrollment_id} className="flex flex-col overflow-hidden rounded-card border border-slate-200 bg-white transition duration-200 hover:-translate-y-0.5 hover:shadow-raised dark:border-slate-800 dark:bg-slate-900">
                <div className="relative aspect-[16/9] overflow-hidden bg-slate-100 dark:bg-slate-800">
                  <CourseThumbnail imageUrl={enr.image_url} title={enr.title} category={enr.category} />
                </div>
                <div className="flex flex-1 flex-col p-5">
                  <h3 className="line-clamp-2 text-lg font-medium leading-snug text-slate-900 dark:text-white">{enr.title}</h3>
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
                          if (startRes?.lessonId) {
                            navigate(`/course-player/${enr.course_id}/lesson/${startRes.lessonId}`);
                          } else {
                            navigate(`/courses/${enr.course_id}`);
                          }
                        } catch {
                          navigate(`/courses/${enr.course_id}`);
                        }
                      }}
                      className="flex min-h-[44px] w-full items-center justify-center rounded-control bg-[#0a255c] text-sm font-medium text-white transition-colors hover:bg-[#071b45] dark:bg-sky-400 dark:text-[#0a255c] dark:hover:bg-sky-300"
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
                <h3 className="text-lg font-medium text-slate-900 dark:text-white">No enrolled courses</h3>
                <p className="mb-4 mt-1 text-sm text-slate-500">Start learning by exploring the catalog.</p>
                <button type="button" onClick={() => setActiveTab('catalog')} className="text-sm font-medium text-[#0a255c] hover:underline dark:text-sky-300">Explore the catalog</button>
              </div>
            )}
          </div>
        )}
      </div>

      <BottomCTA onOpenProposalModal={onOpenProposalModal} />

      {/* The portal must wrap AnimatePresence, not the other way round: AnimatePresence only tracks
          real React elements and silently drops a portal child, which is why this panel never opened.
          The typeof guard keeps the build-time prerender (no DOM) from touching document. */}
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {selectedCourseForModal && (
            <div key="quick-view" className="fixed inset-0 z-[100] flex justify-end overflow-hidden">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 bg-slate-900/50"
                onClick={() => setSelectedCourseForModal(null)}
              />
              <motion.div
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: 'spring', damping: 28, stiffness: 240 }}
                role="dialog"
                aria-modal="true"
                aria-label={selectedCourseForModal.title}
                className="relative flex h-full w-full max-w-md flex-col overflow-hidden bg-white shadow-floating dark:bg-slate-900"
              >
                <div className="relative h-64 shrink-0 bg-slate-100 dark:bg-slate-800">
                  <CourseThumbnail
                    imageUrl={selectedCourseForModal.image_url}
                    title={selectedCourseForModal.title}
                    category={selectedCourseForModal.category}
                    iconClassName="w-16 h-16"
                  />
                  <button
                    onClick={() => setSelectedCourseForModal(null)}
                    aria-label="Close course preview"
                    className="absolute right-4 top-4 rounded-full bg-black/30 p-2 text-white transition-colors hover:bg-black/50"
                  >
                    <X className="h-5 w-5" strokeWidth={1.5} />
                  </button>
                </div>

                <div className="flex flex-1 flex-col overflow-y-auto p-6">
                  <p className="text-sm text-slate-500">{selectedCourseForModal.category}</p>
                  <h2 className="mt-1 text-2xl font-semibold leading-tight tracking-tight text-slate-900 dark:text-white">{selectedCourseForModal.title}</h2>
                  <p className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-600 dark:text-slate-400">
                    <span className="flex items-center gap-1.5"><Layers className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /> {selectedCourseForModal.level}</span>
                    <span className="flex items-center gap-1.5"><Clock className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /> {selectedCourseForModal.duration}</span>
                    {selectedCourseForModal.review_count > 0 && (
                      <span className="flex items-center gap-1.5"><Star className="h-4 w-4 fill-amber-400 text-amber-400" strokeWidth={1.5} aria-hidden="true" /> {selectedCourseForModal.avg_rating.toFixed(1)}</span>
                    )}
                  </p>

                  <h3 className="mt-8 text-sm font-medium text-slate-900 dark:text-white">About this course</h3>
                  <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{selectedCourseForModal.description}</p>

                  <div className="sticky bottom-0 mt-8 border-t border-slate-100 bg-white pt-6 dark:border-slate-800 dark:bg-slate-900">
                    <p className="text-sm text-slate-500">Price</p>
                    <p className="tabular mb-4 mt-1 text-2xl font-medium text-slate-900 dark:text-white">{formatPrice(selectedCourseForModal.price_usd)}</p>
                    <HapticButton
                      onClick={() => {
                        if (!user) navigate('/login');
                        else navigate(`/courses/${selectedCourseForModal.id}`);
                      }}
                      className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-control bg-[#0a255c] text-sm font-medium text-white transition-colors hover:bg-[#071b45] dark:bg-sky-400 dark:text-[#0a255c] dark:hover:bg-sky-300"
                    >
                      <BookOpen className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /> Enrol now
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

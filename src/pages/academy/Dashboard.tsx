import { useState } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { LifecycleLine } from '../../components/LifecycleLine';
import { Bone, DashboardSkeleton } from '../../components/skeletons';
import { Helmet } from 'react-helmet-async';
import { useQuery } from '@tanstack/react-query';
import { useAcademy } from '../../academy/context';
import { academyAPI } from '../../academy/api';
import { Award, ArrowRight, BookOpen, Flame, GraduationCap, Linkedin, Loader2, PlayCircle, ShieldCheck, Target, Trophy, Users } from 'lucide-react';
import { toast } from '../../lib/toast';
import { formatDate, formatNumber } from '../../lib/format';
import { POINT_RULES, statusFromPercent } from '../../../functions/api/academy/_courseCompletion';
import { HapticButton } from '../../components/HapticButton';
import { CourseThumbnail } from '../../components/CourseThumbnail';
import { CertificateSheet } from '../../components/CertificateSheet';
import { ProgressRing } from '../../components/ProgressRing';
import { motion, AnimatePresence } from 'motion/react';

// Referrals and the wallet live on their own page (/wallet): this page is only about learning.
type Tab = 'courses' | 'certificates';
const TAB_LABEL: Record<Tab, string> = { courses: 'My courses', certificates: 'Certificates' };
const TAB_ICON: Record<Tab, typeof BookOpen> = { courses: BookOpen, certificates: Award };

const card = 'glass rounded-card';
const primaryBtn = 'inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-control bg-indigo-600 text-sm font-medium text-white transition-colors hover:bg-indigo-700';
const secondaryBtn = 'inline-flex items-center justify-center gap-2 min-h-[40px] px-4 rounded-control border border-slate-200/80 bg-white/70 text-sm font-medium text-slate-900 transition-colors hover:bg-white dark:border-white/10 dark:bg-white/5 dark:text-white dark:hover:bg-white/10';
const navItem = 'flex h-10 w-full items-center gap-3 rounded-control px-3 text-sm transition-colors';
const navIdle = 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white';
const navOn = 'glass-strong font-medium text-slate-900 dark:text-white';

const BADGE_ICONS: Record<string, React.ReactNode> = {
  first_lesson_complete: <PlayCircle className="w-4 h-4" strokeWidth={1.5} />,
  seven_day_streak: <Flame className="w-4 h-4" strokeWidth={1.5} />,
  course_completion: <GraduationCap className="w-4 h-4" strokeWidth={1.5} />,
  perfect_quiz_score: <Target className="w-4 h-4" strokeWidth={1.5} />,
  first_certificate: <Award className="w-4 h-4" strokeWidth={1.5} />,
};

/** A course's progress as a plain bar with its percentage, for the course cards. */
function ProgressBar({ percent, label }: { percent: number; label: string }) {
  const p = Math.max(0, Math.min(100, Math.round(percent || 0)));
  return (
    <div className="flex items-center gap-3">
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p} className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <div className="h-full rounded-full bg-indigo-500 dark:bg-indigo-400" style={{ width: `${p}%` }} />
      </div>
      <span className="tabular w-9 shrink-0 text-right text-xs text-slate-600 dark:text-slate-400">{p}%</span>
    </div>
  );
}

export function DashboardComponent() {
  const navigate = useNavigate();
  const { user, loading } = useAcademy();
  // The section lives in the address (?tab=certificates), so Back, refresh and a shared link all keep it.
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: Tab = searchParams.get('tab') === 'certificates' ? 'certificates' : 'courses';
  const setActiveTab = (tab: Tab) => setSearchParams(prev => {
    const next = new URLSearchParams(prev);
    if (tab === 'courses') next.delete('tab'); else next.set('tab', tab);
    return next;
  });

  // Auth is enforced by <ProtectedRoute> at the route level (App.tsx).

  const { data: enrollmentsResponse, isLoading: loadingEnrollments } = useQuery({
    queryKey: ['academy', 'enrollments'],
    queryFn: () => academyAPI.enrollments.list() as Promise<{ success: boolean; enrollments: any[] }>,
    enabled: !!user,
  });
  const enrollments = enrollmentsResponse?.enrollments || [];

  const { data: certificatesResponse, isLoading: loadingCertificates } = useQuery({
    queryKey: ['academy', 'certificates'],
    queryFn: () => academyAPI.certificates.list() as Promise<{ success: boolean; certificates: any[] }>,
    enabled: !!user,
  });
  const certificates = certificatesResponse?.certificates || [];

  const { data: game } = useQuery({
    queryKey: ['academy', 'gamification', 'me'],
    queryFn: () => academyAPI.gamification.me() as Promise<{ points: number; currentStreak: number; longestStreak: number; badges: any[] }>,
    enabled: !!user,
  });

  if (loading || !user) return <DashboardSkeleton />;

  // Opens the player where the student left off. A finished course opens its review overview instead, and the course page is the
  // fallback if the start endpoint has nothing to resume.
  const resumeCourse = async (enr: any) => {
    if (statusFromPercent(enr.progress_percent) === 'complete') { navigate(`/courses/${enr.course_id}/review`); return; }
    try {
      const startRes = (await academyAPI.courses.start(enr.course_id)) as { lessonId?: string } | undefined;
      navigate(startRes?.lessonId ? `/course-player/${enr.course_id}/lesson/${startRes.lessonId}` : `/courses/${enr.course_id}`);
    } catch {
      navigate(`/courses/${enr.course_id}`);
    }
  };

  // Three groups, counted one way everywhere on this page.
  const statusOf = (e: any) => statusFromPercent(e.progress_percent);
  const inProgress = enrollments.filter((e: any) => statusOf(e) === 'in_progress').sort((a: any, b: any) => (b.progress_percent || 0) - (a.progress_percent || 0));
  const notStarted = enrollments.filter((e: any) => statusOf(e) === 'not_started');
  const completed = enrollments.filter((e: any) => statusOf(e) === 'complete');

  // "Continue learning" prefers the course furthest along that is not finished, then a course not yet started.
  const upNext = inProgress[0] || notStarted[0];
  const upNextLesson = upNext ? Math.min((upNext.lessons_done || 0) + 1, upNext.lessons_total || 1) : 0;

  const tabs: Tab[] = ['courses', 'certificates'];
  const count = (t: Tab) => (t === 'courses' ? enrollments.length : certificates.length);
  const badges = game?.badges || [];

  const stats = [
    { label: 'In progress', value: formatNumber(inProgress.length), icon: PlayCircle, tint: 'bg-sky-500/10 text-sky-600 dark:text-sky-300' },
    { label: 'Not started', value: formatNumber(notStarted.length), icon: BookOpen, tint: 'bg-slate-500/10 text-slate-600 dark:text-slate-300' },
    { label: 'Completed', value: formatNumber(completed.length), icon: GraduationCap, tint: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300' },
    { label: 'Points', value: formatNumber(game?.points), icon: Trophy, tint: 'bg-violet-500/10 text-violet-600 dark:text-violet-300' },
    { label: 'Day streak', value: formatNumber(game?.currentStreak), icon: Flame, tint: 'bg-amber-500/10 text-amber-600 dark:text-amber-300' },
  ];

  return (
    <div className="pt-24 pb-16 min-h-screen">
      <Helmet>
        <title>Dashboard | SpotCLM Academy</title>
      </Helmet>

      <div className="page-frame lg:grid lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-10">

        {/* Navigation: where everything a learner needs lives */}
        <aside className="hidden lg:block">
          <nav aria-label="Dashboard" className="sticky top-24 flex max-h-[calc(100dvh-7rem)] flex-col gap-6 overflow-y-auto">
            <div>
              <p className="px-3 pb-1.5 text-xs text-slate-500">Learn</p>
              <ul className="space-y-0.5">
                {(['courses', 'certificates'] as Tab[]).map(t => {
                  const Icon = TAB_ICON[t], n = count(t);
                  return (
                    <li key={t}>
                      <button onClick={() => setActiveTab(t)} aria-current={activeTab === t ? 'page' : undefined} className={`${navItem} ${activeTab === t ? navOn : navIdle}`}>
                        <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.5} aria-hidden="true" />
                        <span className="flex-1 text-left">{TAB_LABEL[t]}</span>
                        {n !== null && n > 0 && <span className="tabular font-mono text-xs text-slate-500">{n}</span>}
                      </button>
                    </li>
                  );
                })}
                <li><Link to="/courses" className={`${navItem} ${navIdle}`}><GraduationCap className="h-[18px] w-[18px] shrink-0" strokeWidth={1.5} aria-hidden="true" /><span>Browse courses</span></Link></li>
              </ul>
            </div>
            <div>
              <p className="px-3 pb-1.5 text-xs text-slate-500">Community</p>
              <ul className="space-y-0.5">
                <li><Link to="/leaderboard" className={`${navItem} ${navIdle}`}><Trophy className="h-[18px] w-[18px] shrink-0" strokeWidth={1.5} aria-hidden="true" /><span>Leaderboard</span></Link></li>
                <li><Link to="/peer-reviews" className={`${navItem} ${navIdle}`}><Users className="h-[18px] w-[18px] shrink-0" strokeWidth={1.5} aria-hidden="true" /><span>Peer reviews</span></Link></li>
              </ul>
            </div>
          </nav>
        </aside>

        <div className="min-w-0">
          {/* On small screens the navigation becomes a row of tabs */}
          <div role="tablist" aria-label="Dashboard sections" className="mb-6 flex overflow-x-auto overflow-y-hidden border-b border-slate-200 hide-scrollbar dark:border-slate-800 lg:hidden">
            {tabs.map(tab => (
              <button key={tab} role="tab" aria-selected={activeTab === tab} onClick={() => setActiveTab(tab)}
                className={`-mb-px min-h-[44px] whitespace-nowrap border-b-2 px-4 text-sm transition-colors ${activeTab === tab ? 'border-indigo-600 font-medium text-slate-900 dark:border-indigo-400 dark:text-white' : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-white'}`}>
                {TAB_LABEL[tab]}
              </button>
            ))}
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            >
              {activeTab === 'courses' && (
                <div>
                  <div className="mb-5 flex items-end justify-between gap-4">
                    <div>
                      <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">{user?.fullName ? `Welcome back, ${user.fullName.trim().split(/\s+/)[0]}` : 'Welcome back'}</h1>
                      <p className="mt-1 text-sm text-slate-500">{upNext ? `${upNext.lessons_total - upNext.lessons_done} ${upNext.lessons_total - upNext.lessons_done === 1 ? 'lesson' : 'lessons'} left in ${upNext.title}` : enrollments.length > 0 ? 'Every course you started is complete.' : 'Pick a course to get started.'}</p>
                    </div>
                    <Link to="/courses" className={`${secondaryBtn} max-sm:hidden lg:hidden`}>Browse courses</Link>
                  </div>

                  {/* The moment: where to carry on, on deep navy glass, with the course's progress ring beside it */}
                  <section aria-label="Continue learning" className="glass-navy grid overflow-hidden rounded-feature md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
                    <div className="flex flex-col justify-between gap-6 p-6 md:p-8">
                      {upNext ? (
                        <>
                          <div className="flex items-start gap-5">
                            <ProgressRing percent={upNext.progress_percent || 0} size={76} stroke={6} showValue tone="onDark" label={`Progress in ${upNext.title}`} className="max-sm:hidden" />
                            <div className="min-w-0">
                              <p className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-[0.08em] text-sky-300"><span className="h-1.5 w-1.5 rounded-full bg-sky-300" aria-hidden="true" />{upNext.progress_percent > 0 ? 'Continue learning' : 'Up next'}</p>
                              <h2 className="mt-2 text-2xl font-semibold leading-snug text-balance md:text-[1.75rem]">{upNext.title}</h2>
                              <p className="mt-2 text-sm text-white/70">
                                {upNext.progress_percent > 0 ? <><span className="tabular text-white">{upNext.progress_label}</span>. {upNext.lessons_total - upNext.lessons_done} to go.</> : 'You haven\'t started yet. Lesson 1 is ready when you are.'}
                              </p>
                            </div>
                          </div>
                          <div>
                            <LifecycleLine tone="onDark" percent={upNext.progress_percent || 0} labels label={`Progress in ${upNext.title}`} />
                            <div className="mt-6 flex flex-wrap items-center gap-3">
                              <HapticButton onClick={() => resumeCourse(upNext)} className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control bg-white px-5 text-sm font-semibold text-slate-950 shadow-[0_8px_24px_-8px_rgb(56_189_248/0.6)] transition-colors hover:bg-sky-50">
                                <PlayCircle className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />{upNext.progress_percent > 0 ? `Continue, lesson ${upNextLesson}` : 'Start lesson 1'}
                              </HapticButton>
                              <Link to={`/courses/${upNext.course_id}`} className="glass-on-navy inline-flex min-h-[44px] items-center gap-2 rounded-control px-4 text-sm font-medium text-white/90 transition-colors hover:bg-white/15">Course outline <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /></Link>
                            </div>
                          </div>
                        </>
                      ) : (
                        <>
                          <div>
                            <p className="text-xs font-medium uppercase tracking-[0.08em] text-sky-300">{enrollments.length > 0 ? 'All caught up' : 'Start here'}</p>
                            <h2 className="mt-2 text-2xl font-semibold leading-snug text-balance">{enrollments.length > 0 ? 'Every course you started is complete' : 'Pick your first course'}</h2>
                            <p className="mt-2 max-w-prose text-sm text-white/70">{enrollments.length > 0 ? 'Pick the next one whenever you\'re ready.' : 'Once you enroll, this is where you pick up from the lesson you were on.'}</p>
                          </div>
                          <div>
                            <LifecycleLine tone="onDark" percent={0} labels label="No course in progress" />
                            <Link to="/courses" className="mt-6 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control bg-white px-5 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-50">Browse courses <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /></Link>
                          </div>
                        </>
                      )}
                    </div>
                    {/* The course picture, framed as a frosted card floating on the navy */}
                    <div className="hidden items-center justify-center p-6 pl-0 md:flex">
                      {upNext && <div className="glass-on-navy relative aspect-video w-full overflow-hidden rounded-card p-1.5 shadow-[0_20px_40px_-16px_rgb(0_0_0/0.6)]"><div className="relative h-full w-full overflow-hidden rounded-[0.75rem]"><CourseThumbnail imageUrl={upNext.image_url} title={upNext.title} category={upNext.category} /></div></div>}
                    </div>
                  </section>

                  {/* Five numbers, each a small frosted tile */}
                  <dl className="-mx-4 mt-4 flex snap-x gap-2.5 overflow-x-auto px-4 pb-1 hide-scrollbar sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-3 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-5">
                    {stats.map(st => {
                      const Icon = st.icon;
                      return (
                        <div key={st.label} className="glass flex min-w-[8.75rem] shrink-0 snap-start items-center gap-3 rounded-card px-3.5 py-3 sm:min-w-0 sm:px-4">
                          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-control ${st.tint}`}><Icon className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" /></span>
                          <div className="min-w-0">
                            <dt className="truncate text-xs text-slate-500">{st.label}</dt>
                            <dd className="tabular text-xl font-semibold leading-tight text-slate-900 dark:text-white">{st.value}</dd>
                          </div>
                        </div>
                      );
                    })}
                  </dl>

                  <p className="mt-3 text-xs text-slate-500">
                    How points work: {POINT_RULES.map(r => `${r.label.toLowerCase()} +${r.points}`).join(', ')}. Points are for fun and the <Link to="/leaderboard" className="underline underline-offset-2">leaderboard</Link>. They are not money.
                  </p>

                  <div className="mb-4 mt-8 flex items-baseline justify-between">
                    <h2 className="text-lg font-medium text-slate-900 dark:text-white">My courses</h2>
                    {enrollments.length > 0 && <span className="text-sm text-slate-500">{formatNumber(enrollments.length)} enrolled</span>}
                  </div>
                  {loadingEnrollments ? (
                    <div role="status" aria-label="Loading"><Bone className="h-32 w-full rounded-card" /></div>
                  ) : enrollments.length > 0 ? (
                    <div className="space-y-10">
                      {([['In progress', inProgress], ['Not started', notStarted], ['Completed', completed]] as const).filter(([, list]) => list.length > 0).map(([title, list]) => (
                        <section key={title} aria-label={title}>
                          <h3 className="mb-3 text-sm font-medium text-slate-900 dark:text-white">{title} <span className="tabular font-normal text-slate-500">({list.length})</span></h3>
                          <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                            {list.map((enr: any) => (
                              <li key={enr.enrollment_id} className="glass glass-hover group flex overflow-hidden rounded-card max-sm:flex-row sm:flex-col">
                                <div className="relative overflow-hidden bg-surface-2 max-sm:w-24 max-sm:shrink-0 sm:m-1.5 sm:aspect-[16/9] sm:rounded-[0.75rem]"><CourseThumbnail imageUrl={enr.image_url} title={enr.title} category={enr.category} />
                                  {title !== 'Not started' && <span className="glass-strong absolute right-2 top-2 inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-medium text-slate-900 max-sm:hidden dark:text-white"><ProgressRing percent={enr.progress_percent || 0} size={16} stroke={2.5} decorative />{title === 'Completed' ? 'Done' : `${Math.round(enr.progress_percent || 0)}%`}</span>}
                                </div>
                                <div className="flex min-w-0 flex-1 flex-col gap-3 px-4 pb-4 pt-2.5 max-sm:gap-2 max-sm:p-3">
                                  <div>
                                    <h4 className="line-clamp-2 font-medium leading-snug text-slate-900 dark:text-white">{enr.title}</h4>
                                    <p className="mt-1 font-mono text-xs text-slate-500 max-sm:hidden">{[enr.level, enr.duration].filter(Boolean).join(' · ') || 'Self-paced'}</p>
                                  </div>
                                  <div className="mt-auto space-y-3 max-sm:space-y-2">
                                    <div>
                                      <ProgressBar percent={enr.progress_percent || 0} label={`Progress in ${enr.title}`} />
                                      <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">{enr.progress_label}</p>
                                    </div>
                                    <HapticButton onClick={() => resumeCourse(enr)} className={`${secondaryBtn} w-full max-sm:min-h-[44px]`}>
                                      {title === 'Completed' ? 'Review course' : title === 'In progress' ? `Continue, lesson ${Math.min((enr.lessons_done || 0) + 1, enr.lessons_total || 1)}` : 'Start course'}
                                    </HapticButton>
                                  </div>
                                </div>
                              </li>
                            ))}
                          </ul>
                        </section>
                      ))}
                    </div>
                  ) : (
                    <div className={`${card} px-6 py-14 text-center`}>
                      <p className="font-medium text-slate-900 dark:text-white">No courses yet</p>
                      <p className="mt-1 text-sm text-slate-500">Courses you enroll in appear here with your progress.</p>
                      <Link to="/courses" className={`${secondaryBtn} mt-5`}>Browse courses</Link>
                    </div>
                  )}

                  {badges.length > 0 && (
                    <>
                      <h2 className="mb-4 mt-10 text-lg font-medium text-slate-900 dark:text-white">Badges</h2>
                      <ul className="flex flex-wrap gap-2">
                        {badges.map((b: any) => (
                          <li key={b.slug} title={b.description} className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                            <span className="text-indigo-500 dark:text-indigo-400">{BADGE_ICONS[b.slug] || <Award className="h-4 w-4" strokeWidth={1.5} />}</span>{b.title}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}

              {activeTab === 'certificates' && (
                <div>
                  <h1 className="mb-2 text-2xl font-medium text-slate-900 dark:text-white">Certificates</h1>
                  <p className="mb-6 text-sm text-slate-600 dark:text-slate-400">A certificate is issued when you finish every lesson of a course that offers one. Each has a code anyone can verify.</p>
                  {loadingCertificates ? (
                    <div role="status" aria-label="Loading"><Bone className="h-32 w-full rounded-card" /></div>
                  ) : certificates.length > 0 ? (
                    <ul className="grid gap-6 sm:grid-cols-2">
                      {certificates.map((cert: any) => {
                        const verifyUrl = `${window.location.origin}/certifications?verify=${cert.credential_id}`;
                        const issued = new Date(cert.issued_at);
                        const linkedIn = `https://www.linkedin.com/profile/add?startTask=CERTIFICATION_NAME&name=${encodeURIComponent(cert.course_title)}&organizationName=${encodeURIComponent('SpotCLM Academy')}&issueYear=${issued.getFullYear()}&issueMonth=${issued.getMonth() + 1}&certId=${encodeURIComponent(cert.credential_id)}&certUrl=${encodeURIComponent(verifyUrl)}`;
                        return (
                          <li key={cert.credential_id}>
                            <CertificateSheet title={cert.course_title} holder={user.fullName} issuedAt={cert.issued_at} credentialId={cert.credential_id} />
                            <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">Issued {formatDate(cert.issued_at)}</p>
                            <div className="mt-2 flex flex-wrap gap-2">
                              <a href={`/api/certificates/download/${cert.credential_id}`} target="_blank" rel="noopener noreferrer" className={`${primaryBtn} min-h-[44px] flex-1`}>Download PDF</a>
                              <a href={linkedIn} target="_blank" rel="noopener noreferrer" className={`${secondaryBtn} flex-1`}><Linkedin className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />Add to LinkedIn</a>
                              <button onClick={() => navigate(`/certifications?verify=${cert.credential_id}`)} className={`${secondaryBtn} flex-1`}><ShieldCheck className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />Verify</button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <div className={`${card} px-6 py-14 text-center`}>
                      <p className="font-medium text-slate-900 dark:text-white">No certificates yet</p>
                      <p className="mt-1 text-sm text-slate-500">Finish every lesson of a course that offers a certificate and it appears here.</p>
                      <button onClick={() => navigate('/certifications')} className={`${secondaryBtn} mt-5`}>About certificates</button>
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

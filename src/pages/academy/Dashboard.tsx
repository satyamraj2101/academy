import { useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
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
import { motion, AnimatePresence } from 'motion/react';

// Referrals and the wallet live on their own page (/wallet): this page is only about learning.
type Tab = 'courses' | 'certificates';
const TAB_LABEL: Record<Tab, string> = { courses: 'My courses', certificates: 'Certificates' };
const TAB_ICON: Record<Tab, typeof BookOpen> = { courses: BookOpen, certificates: Award };

const card = 'rounded-card border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900';
const primaryBtn = 'inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-control bg-indigo-600 text-sm font-medium text-white transition-colors hover:bg-indigo-700';
const secondaryBtn = 'inline-flex items-center justify-center gap-2 min-h-[40px] px-4 rounded-control border border-slate-200 bg-slate-50 text-sm font-medium text-slate-900 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700';
const navItem = 'flex h-10 w-full items-center gap-3 rounded-control px-3 text-sm transition-colors';
const navIdle = 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white';
const navOn = 'bg-slate-100 font-medium text-slate-900 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-white dark:ring-slate-700';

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
  const { user, loading, logout } = useAcademy();
  // The section lives in the address (?tab=certificates), so Back, refresh and a shared link all keep it.
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const setActiveTab = (tab: Tab) => setSearchParams(prev => {
    const next = new URLSearchParams(prev);
    if (tab === 'courses') next.delete('tab'); else next.set('tab', tab);
    return next;
  });
  const queryClient = useQueryClient();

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

  const applyPartnerMutation = useMutation({
    mutationFn: () => academyAPI.referrals.applyPartner(),
    onSuccess: () => {
      toast.success('Application submitted');
      queryClient.invalidateQueries({ queryKey: ['academy', 'referrals', 'tree'] });
    },
    onError: (err: any) => toast.error(err.message || 'Could not apply'),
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

  // "Continue learning" prefers the course furthest along that is not finished, then a course not yet
  // started. When everything is complete there is nothing to resume, so the card invites a new course.
  const upNext =
    [...enrollments]
      .filter((e: any) => (e.progress_percent || 0) > 0 && (e.progress_percent || 0) < 100)
      .sort((a: any, b: any) => (b.progress_percent || 0) - (a.progress_percent || 0))[0] ||
    enrollments.find((e: any) => !(e.progress_percent > 0));

  // Only partners have the Partner portal tab; a link to it from anyone else (or before we know) falls back to My courses.
  const activeTab: Tab = (['courses', 'certificates', 'referrals'] as string[]).includes(requestedTab || '') ? (requestedTab as Tab)
    : requestedTab === 'partner' && (isApprovedPartner || loadingReferrals) ? 'partner' : 'courses';
  const tabs: Tab[] = ['courses', 'certificates', 'referrals', ...(isApprovedPartner ? (['partner'] as Tab[]) : [])];
  const month = new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const count = (t: Tab) => (t === 'courses' ? enrollments.length : t === 'certificates' ? certificates.length : null);
  const badges = game?.badges || [];

  const stats = [
    { label: 'In progress', value: formatNumber(inProgress.length) },
    { label: 'Not started', value: formatNumber(notStarted.length) },
    { label: 'Completed', value: formatNumber(completed.length) },
    { label: 'Points', value: formatNumber(game?.points) },
    { label: 'Day streak', value: formatNumber(game?.currentStreak) },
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
                  <div className="mb-6 flex items-end justify-between gap-4">
                    <div>
                      <h1 className="text-2xl font-medium text-slate-900 dark:text-white">{user?.fullName ? `Welcome back, ${user.fullName.trim().split(/\s+/)[0]}` : 'Welcome back'}</h1>
                      <p className="mt-1 text-sm text-slate-500">{upNext ? `${upNext.lessons_total - upNext.lessons_done} ${upNext.lessons_total - upNext.lessons_done === 1 ? 'lesson' : 'lessons'} left in ${upNext.title}` : enrollments.length > 0 ? 'Every course you started is complete.' : 'Pick a course to get started.'}</p>
                    </div>
                    <Link to="/courses" className={`${secondaryBtn} lg:hidden`}>Browse courses</Link>
                  </div>

                  {/* The moment: where to carry on, on the brand navy */}
                  <section aria-label="Continue learning" className="relative grid overflow-hidden rounded-feature bg-slate-900 text-white dark:ring-1 dark:ring-white/10 md:grid-cols-[minmax(0,1fr)_minmax(0,32rem)]">
                    <div className="flex flex-col justify-between gap-8 p-6 md:p-10">
                      {upNext ? (
                        <>
                          <div>
                            <p className="text-sm text-white/60">Continue learning</p>
                            <h2 className="mt-2 text-2xl font-medium leading-snug text-balance md:text-3xl">{upNext.title}</h2>
                            <p className="mt-2 text-sm text-white/70">
                              {upNext.progress_percent > 0 ? <><span className="tabular text-white">{upNext.progress_label}</span>. {upNext.lessons_total - upNext.lessons_done} to go.</> : 'You haven\'t started yet. Lesson 1 is ready when you are.'}
                            </p>
                          </div>
                          <div>
                            <div role="progressbar" aria-label={`Progress in ${upNext.title}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={upNext.progress_percent || 0} className="h-1.5 overflow-hidden rounded-full bg-white/20"><div className="h-full rounded-full bg-sky-300" style={{ width: `${upNext.progress_percent || 0}%` }} /></div>
                            <HapticButton onClick={() => resumeCourse(upNext)} className="mt-6 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control bg-white px-5 text-sm font-medium text-slate-950 transition-colors hover:bg-white/90">
                              {upNext.progress_percent > 0 ? `Continue, lesson ${upNextLesson}` : 'Start lesson 1'} <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                            </HapticButton>
                          </div>
                        </>
                      ) : (
                        <>
                          <div>
                            <p className="text-sm text-white/60">{enrollments.length > 0 ? 'All caught up' : 'Start here'}</p>
                            <h2 className="mt-2 text-2xl font-medium leading-snug text-balance">{enrollments.length > 0 ? 'Every course you started is complete' : 'Pick your first course'}</h2>
                            <p className="mt-2 max-w-prose text-sm text-white/70">{enrollments.length > 0 ? 'Pick the next one whenever you\'re ready.' : 'Once you enroll, this is where you pick up from the lesson you were on.'}</p>
                          </div>
                          <div>
                            <Link to="/courses" className="mt-6 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control bg-white px-5 text-sm font-medium text-slate-950 transition-colors hover:bg-white/90">Browse courses <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /></Link>
                          </div>
                        </>
                      )}
                    </div>
                    {/* The picture keeps its 16:9 shape inside a navy panel, so a tall or narrow panel never crops it */}
                    <div className="hidden items-center justify-center bg-[#0a255c] md:flex">
                      {upNext && <div className="relative aspect-video w-full overflow-hidden"><CourseThumbnail imageUrl={upNext.image_url} title={upNext.title} category={upNext.category} /></div>}
                    </div>
                  </section>

                  {/* Five numbers in one strip */}
                  <dl className={`${card} mt-6 grid grid-cols-2 sm:grid-cols-5`}>
                    {stats.map((st, i) => (
                      <div key={st.label} className={`px-5 py-4 ${i % 2 === 1 ? 'border-l border-slate-200 dark:border-slate-800' : ''} ${i > 0 ? 'sm:border-l sm:border-slate-200 sm:dark:border-slate-800' : ''} ${i >= 2 ? 'border-t border-slate-200 sm:border-t-0 dark:border-slate-800' : ''}`}>
                        <dt className="text-xs text-slate-500">{st.label}</dt>
                        <dd className="tabular mt-1 text-2xl font-medium text-slate-900 dark:text-white">{st.value}</dd>
                      </div>
                    ))}
                  </dl>

                  <p className="mt-3 text-xs text-slate-500">
                    How points work: {POINT_RULES.map(r => `${r.label.toLowerCase()} +${r.points}`).join(', ')}. Points are for fun and the <Link to="/leaderboard" className="underline underline-offset-2">leaderboard</Link>. They are not money.
                  </p>

                  <div className="mb-4 mt-10 flex items-baseline justify-between">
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
                              <li key={enr.enrollment_id} className={`${card} flex flex-col overflow-hidden`}>
                                <div className="relative aspect-[16/9] bg-slate-100 dark:bg-slate-800"><CourseThumbnail imageUrl={enr.image_url} title={enr.title} category={enr.category} /></div>
                                <div className="flex flex-1 flex-col gap-4 p-4">
                                  <div>
                                    <h4 className="line-clamp-2 font-medium leading-snug text-slate-900 dark:text-white">{enr.title}</h4>
                                    <p className="mt-1 font-mono text-xs text-slate-500">{[enr.level, enr.duration].filter(Boolean).join(' · ') || 'Self-paced'}</p>
                                  </div>
                                  <div className="mt-auto space-y-3">
                                    <div>
                                      <ProgressBar percent={enr.progress_percent || 0} label={`Progress in ${enr.title}`} />
                                      <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">{enr.progress_label}</p>
                                    </div>
                                    <HapticButton onClick={() => resumeCourse(enr)} className={`${secondaryBtn} w-full`}>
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

              {activeTab === 'referrals' && (
                <div>
                  <h1 className="mb-6 text-2xl font-medium text-slate-900 dark:text-white">Referrals</h1>
                  <section className={`${card} p-6 md:p-8`}>
                    {loadingReferrals ? (
                      <div role="status" aria-label="Loading"><Bone className="h-32 w-full rounded-card" /></div>
                    ) : (
                      <div className="space-y-8">
                        <div>
                          <p className="mb-2 text-sm text-slate-500">Your referral link</p>
                          <div className="flex items-center gap-2 rounded-control border border-slate-200 bg-slate-50 py-1 pl-3 pr-1 dark:border-slate-700 dark:bg-slate-950/40">
                            <span className="truncate font-mono text-xs text-slate-700 dark:text-slate-300">{window.location.origin}/signup?ref={user.referralCode}</span>
                            <HapticButton aria-label="Copy referral link" className="shrink-0 rounded-control p-2.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white" onClick={copyReferralLink}>
                              <Copy className="h-4 w-4" strokeWidth={1.5} />
                            </HapticButton>
                          </div>
                          <p className="mt-3 text-xs leading-relaxed text-slate-500">You earn 15% in coins on every course your referrals buy. Coins can be used to unlock advanced features.</p>
                        </div>

                        <dl className="grid grid-cols-2 gap-4">
                          <div className="rounded-control border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                            <dt className="text-sm text-slate-500">Direct referrals</dt>
                            <dd className="tabular mt-2 text-2xl font-medium text-slate-900 dark:text-white">{referralData?.l1?.length || 0}</dd>
                          </div>
                          <div className="rounded-control border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                            <dt className="text-sm text-slate-500">Total earned</dt>
                            <dd className="tabular mt-2 text-2xl font-medium text-slate-900 dark:text-white">{referralData?.totalCreditsEarned || 0} coins</dd>
                          </div>
                        </dl>

                        <ReferralWallet creditBalance={user.creditBalance} />

                        {!isApprovedPartner && (
                          <div className="rounded-control border border-slate-200 p-5 dark:border-slate-800">
                            <h3 className="font-medium text-slate-900 dark:text-white">Become a partner</h3>
                            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                              Refer at least 2 people to unlock level 2 commissions and the partner portal. You have {referralData?.l1?.length || 0} so far.
                            </p>
                            {referralData?.partnerStatus === 'pending' ? (
                              <p className="mt-4 inline-flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400"><Clock className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /> Application pending</p>
                            ) : (
                              <button onClick={() => applyPartnerMutation.mutate()} disabled={!hasEnoughReferrals || applyPartnerMutation.isPending} className={`${primaryBtn} mt-4 disabled:cursor-not-allowed disabled:opacity-40`}>
                                {applyPartnerMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Apply for partner status'}
                              </button>
                            )}
                          </div>
                        )}

                        <div>
                          <h3 className="mb-3 border-b border-slate-200 pb-2 text-sm font-medium text-slate-900 dark:border-slate-800 dark:text-white">Direct referrals, level 1</h3>
                          {referralData?.l1?.length > 0 ? (
                            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                              {referralData.l1.map((ref: any) => <ReferralRow key={ref.id} person={ref} />)}
                            </ul>
                          ) : (
                            <p className="py-3 text-sm text-slate-500">No referrals yet. Share your link to start.</p>
                          )}
                        </div>
                      </div>
                    )}
                  </section>
                </div>
              )}

              {activeTab === 'partner' && (
                <div>
                  <h1 className="mb-6 text-2xl font-medium text-slate-900 dark:text-white">Partner portal</h1>
                  <section className={`${card} p-6 md:p-8`}>
                    <p className="mb-6 text-sm text-slate-600 dark:text-slate-400">Level 2 commissions are unlocked: you earn coins from purchases made by your extended network.</p>
                    <h3 className="mb-3 border-b border-slate-200 pb-2 text-sm font-medium text-slate-900 dark:border-slate-800 dark:text-white">Extended network, level 2</h3>
                    {referralData?.l2?.length > 0 ? (
                      <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                        {referralData.l2.map((ref: any) => <ReferralRow key={ref.id} person={ref} />)}
                      </ul>
                    ) : (
                      <p className="py-3 text-sm text-slate-500">No extended referrals yet.</p>
                    )}
                  </section>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

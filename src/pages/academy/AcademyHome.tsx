import { useState, useEffect } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { HapticButton, playPremiumHapticSound } from '../../components/HapticButton';
import { ArrowRight, Award, Briefcase, Check, CheckCircle2, Cpu, Scale, UserPlus, Users, Video } from 'lucide-react';
import { BottomCTA } from '../shared';
import { academyAPI } from '../../academy/api';
import { useAcademy } from '../../academy/context';
import { CommunityHub } from '../../components/CommunityHub';
import { useAuthDialog } from '../../academy/AuthDialog';
import { JourneySteps } from '../../components/JourneySteps';
import { CourseCard } from '../../components/CourseCard';
import { courseListQuery } from '../../lib/routeLoaders';
import { queryClient } from '../../lib/queryClient';
import { catalogCounts, pluralise, resumeCandidate, starterCourses } from '../../lib/courseMeta';

const JOURNEY_STEPS = [
  { icon: UserPlus, title: 'Enroll', desc: 'Pick a course from the catalog. Many start with the basics, so you need no CLM background.' },
  { icon: Video, title: 'Learn', desc: 'Work through short video lessons and readings at your own pace.' },
  { icon: CheckCircle2, title: 'Practice', desc: 'Check your understanding with quizzes and graded assignments.' },
  { icon: Award, title: 'Get certified', desc: 'Finish the course and earn a certificate anyone can verify.' },
];

const AUDIENCES = [
  { icon: Scale, title: 'Legal and contract teams', desc: 'Lawyers, contract managers and paralegals who want to understand how a CLM platform handles their contracts, and get more out of it.' },
  { icon: Briefcase, title: 'Legal ops and CLM admins', desc: 'The people who configure, run and improve a CLM platform: templates, workflows, approvals, reporting and integrations.' },
  { icon: Cpu, title: 'People moving into legal tech', desc: 'Analysts, consultants and engineers who want to work on CLM projects and need both the contract side and the technology side.' },
];

const PATHWAYS = [
  {
    id: 'live', title: 'Live sessions', icon: Video, soon: true,
    heading: 'Expert-led cohorts, coming soon',
    desc: 'We are planning small live cohorts for hands-on CLM configuration, guided by certified architects. They are not open yet. The recorded courses cover the same ground today.',
    bullets: ['Planned: small cohorts', 'Planned: live Q&A and troubleshooting', 'Planned: practice environments', 'Planned: direct feedback from architects'],
  },
  {
    id: 'job', title: 'Job ready', icon: Briefcase, soon: false,
    heading: 'Move into legal operations',
    desc: 'The bootcamps teach what enterprise employers look for in a CLM administrator or platform manager.',
    bullets: ['Real-world implementation scenarios', 'Resume and interview preparation'],
  },
  {
    id: 'cert', title: 'Certifications', icon: Award, soon: false,
    heading: 'Credentials anyone can verify',
    desc: 'Show you can deploy and manage enterprise CLM platforms such as Leah, Ironclad and Sirion.',
    bullets: ['Proctored online examinations', 'Shareable digital badges', 'Administrator track', 'Workflow architect track'],
  },
  {
    id: 'role', title: 'Role based', icon: Users, soon: false,
    heading: 'Each team learns what it uses',
    desc: 'Learning paths for end users, legal administrators and IT workflow architects.',
    bullets: ['Role-specific curriculum', 'Post-launch refresher courses'],
  },
];

export function AcademyHomeComponent(_props: any) {
  const { user } = useAcademy();
  const { openAuth } = useAuthDialog();
  const [activePath, setActivePath] = useState(0);
  const [courses, setCourses] = useState<any[]>([]);
  const [enrollments, setEnrollments] = useState<any[]>([]);

  useEffect(() => {
    queryClient.fetchQuery(courseListQuery)
      .then((res: any) => { if (res?.success && Array.isArray(res.courses)) setCourses(res.courses); })
      .catch(() => {});
  }, []);
  // What the student already owns decides what the home page offers: never "Enroll now" for a course they have.
  useEffect(() => {
    if (!user) { setEnrollments([]); return; }
    academyAPI.enrollments.list()
      .then((res: any) => { if (res?.success) setEnrollments(res.enrollments || []); })
      .catch(() => {});
  }, [user]);

  const counts = catalogCounts(courses);
  const stats = courses.length ? counts : null;
  const ownedIds = new Set<string>(enrollments.map((e: any) => e.course_id));
  const enrollmentOf = (id: string) => enrollments.find((e: any) => e.course_id === id) || null;
  const resume = resumeCandidate(enrollments);
  const resumeCourse = resume ? courses.find((c: any) => c.id === resume.course_id) || { id: resume.course_id, title: resume.title, image_url: resume.image_url, level: resume.level, duration: resume.duration, price_usd: resume.price_usd ?? 0, category: resume.category } : null;
  const featured = starterCourses(courses, ownedIds, 4);
  const startsFree = featured.some((c: any) => !c.price_usd);
  const path = PATHWAYS[activePath];
  const go = (to: string) => { playPremiumHapticSound('click'); window.location.href = to; };

  return (
    <div className="w-full">
      <Helmet>
        <title>SpotCLM Academy | Understand contracts and the technology that runs them</title>
        <meta name="description" content="Practical courses on contract lifecycle management (CLM) for legal, procurement and operations teams: video lessons, quizzes, graded assignments and certificates anyone can verify." />
      </Helmet>

      {/* Hero: the promise on one side, the lifecycle orbit on the other */}
      <section className="w-full overflow-hidden border-b border-slate-200 bg-surface-50 pb-16 pt-[96px] dark:border-slate-800 dark:bg-surface-950 md:pt-[120px]">
        <div className="page-frame grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
          <div>
            <p className="text-sm font-medium text-sky-700 dark:text-sky-300">SpotCLM Academy</p>
            <h1 className="mt-4 text-4xl font-semibold leading-[1.08] tracking-tight text-slate-900 dark:text-white sm:text-5xl lg:text-[60px]">
              Understand contracts<br />
              <span className="text-sky-700 dark:text-sky-300">and the technology that runs them</span>
            </h1>
            <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-slate-600 dark:text-slate-400">
              Practical courses on contract lifecycle management (CLM), from how a contract moves from request to renewal to running the platforms that manage it. Video lessons, quizzes and graded assignments, and a certificate anyone can verify.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <HapticButton onClick={() => go('/courses')} className="min-h-[52px] rounded-control bg-primary px-7 text-sm font-medium text-on-primary transition-colors hover:bg-primary-hover">
                Explore courses
              </HapticButton>
              <HapticButton onClick={() => (user ? go('/dashboard') : openAuth('signin'))} className="min-h-[52px] rounded-control border border-slate-300 bg-white px-7 text-sm font-medium text-slate-900 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800">
                {user ? 'Go to dashboard' : 'Sign in'}
              </HapticButton>
            </div>
            {stats && (
              <p className="tabular mt-10 font-mono text-sm text-slate-500">
                {pluralise(stats.courses, 'course')}
                <span className="mx-3 text-slate-300 dark:text-slate-700" aria-hidden="true">/</span>
                {pluralise(stats.tracks, 'track')}
              </p>
            )}
          </div>
          <CommunityHub />
        </div>
      </section>

      {/* Who the Academy is for */}
      <section className="page-frame pt-20" aria-labelledby="audience-heading">
        <h2 id="audience-heading" className="text-3xl font-semibold tracking-tight text-slate-900 dark:text-white md:text-4xl">Who it's for</h2>
        <p className="mt-3 max-w-2xl text-slate-600 dark:text-slate-400">The Academy sits where legal work and technology meet. You don't need to be a lawyer or an engineer to start.</p>
        <ul className="mt-8 grid gap-5 md:grid-cols-3">
          {AUDIENCES.map(a => {
            const Icon = a.icon;
            return (
              <li key={a.title} className="rounded-card border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <span className="flex h-11 w-11 items-center justify-center rounded-control bg-slate-100 text-[#0a255c] dark:bg-slate-800 dark:text-sky-300">
                  <Icon className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
                </span>
                <h3 className="mt-4 text-lg font-semibold tracking-tight text-slate-900 dark:text-white">{a.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{a.desc}</p>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Where you left off: a signed-in student who has started a course picks it up here, instead of being offered it for sale */}
      {user && resume && resumeCourse && (
        <section className="page-frame pt-20" aria-labelledby="resume-heading">
          <h2 id="resume-heading" className="text-3xl font-semibold tracking-tight text-slate-900 dark:text-white md:text-4xl">Continue where you left off</h2>
          <div className="mt-8 max-w-md">
            <CourseCard course={resumeCourse} enrollment={resume} />
          </div>
        </section>
      )}

      {/* Courses to start with: free and beginner courses first, and never one the student already owns */}
      {featured.length > 0 && (
        <section className="page-frame pt-20">
          <div className="flex items-end justify-between gap-6">
            <h2 className="text-3xl font-semibold tracking-tight text-slate-900 dark:text-white md:text-4xl">{user && enrollments.length > 0 ? 'More to explore' : startsFree ? 'Start with a free course' : 'Start with a course'}</h2>
            <Link to="/courses" className="hidden items-center gap-1.5 text-sm font-medium text-link hover:underline sm:inline-flex">
              View the catalog <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </Link>
          </div>
          <div className="mt-8 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
            {featured.map((course: any) => <CourseCard key={course.id} course={course} enrollment={enrollmentOf(course.id)} />)}
          </div>
        </section>
      )}

      {/* Path to a certificate */}
      <section className="page-frame py-24">
        <div className="mx-auto mb-14 max-w-2xl text-center">
          <h2 className="text-3xl font-semibold tracking-tight text-slate-900 dark:text-white md:text-4xl">Your path to certification</h2>
          <p className="mt-3 text-slate-600 dark:text-slate-400">Four steps from choosing a course to a credential you can share.</p>
        </div>
        <JourneySteps steps={JOURNEY_STEPS} />
      </section>

      {/* Pathways */}
      <section className="border-t border-slate-200 bg-white py-24 dark:border-slate-800 dark:bg-surface-900/40">
        <div className="page-frame">
          <h2 className="text-3xl font-semibold tracking-tight text-slate-900 dark:text-white md:text-4xl">How do you want to learn?</h2>
          <div role="tablist" aria-label="Learning pathways" className="mt-10 grid grid-cols-2 gap-3 md:grid-cols-4">
            {PATHWAYS.map((p, idx) => {
              const Icon = p.icon;
              const on = activePath === idx;
              return (
                <button
                  key={p.id}
                  role="tab"
                  aria-selected={on}
                  onClick={() => { playPremiumHapticSound('click'); setActivePath(idx); }}
                  className={`flex min-h-[88px] flex-col items-start justify-between gap-4 rounded-card border p-4 text-left transition-colors ${on ? 'border-[#0a255c] bg-[#0a255c] text-white dark:border-sky-400 dark:bg-sky-400 dark:text-[#0a255c]' : 'border-slate-200 bg-slate-50 text-slate-900 hover:border-slate-300 hover:bg-white dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:hover:border-slate-700'}`}
                >
                  <Icon className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
                  <span className="text-sm font-medium">{p.title}{p.soon && <span className="mt-1 block text-xs font-normal opacity-80">Coming soon</span>}</span>
                </button>
              );
            })}
          </div>
          <AnimatePresence mode="wait">
            <motion.div
              key={path.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="mt-6 grid gap-8 rounded-feature border border-slate-200 bg-surface-50 p-8 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-2 md:gap-16 md:p-12"
            >
              <div>
                <h3 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">{path.heading}</h3>
                <p className="mt-4 max-w-[34rem] leading-relaxed text-slate-600 dark:text-slate-400">{path.desc}</p>
                <HapticButton onClick={() => go('/courses')} className="mt-8 min-h-[44px] rounded-control bg-primary px-5 text-sm font-medium text-on-primary transition-colors hover:bg-primary-hover">
                  View the catalog
                </HapticButton>
              </div>
              <ul className="space-y-4 self-center">
                {path.bullets.map(b => (
                  <li key={b} className="flex gap-3 text-slate-700 dark:text-slate-300">
                    <Check className="mt-1 h-4 w-4 shrink-0 text-sky-700 dark:text-sky-300" strokeWidth={1.75} aria-hidden="true" /> {b}
                  </li>
                ))}
              </ul>
            </motion.div>
          </AnimatePresence>
        </div>
      </section>

      <BottomCTA onOpenProposalModal={_props.onOpenProposalModal} />
    </div>
  );
}

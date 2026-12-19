import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Award, Flame, PenLine, PlayCircle, Trophy } from 'lucide-react';
import { academyAPI } from '../academy/api';
import { useAcademy } from '../academy/context';
import { formatDate, formatNumber } from '../lib/format';
import { statusFromPercent } from '../../functions/api/academy/_courseCompletion';

/**
 * The right-hand column of the signed-in learner pages, shown only where the frame is wide enough (the shell is a size container:
 * see `.learner-shell` in index.css). It repeats nothing a page invents: each block is drawn from what the learner already has
 * (their enrolments, points, certificates and Redline attempts) and a block with nothing to show is left out.
 */
const LEVEL: Record<string, string> = { not_yet: 'Not yet', practitioner: 'Practitioner', expert: 'Expert' };

/** `skipLead`: the page already shows the course to continue (the dashboard hero), so the list starts at the next one. */
export function LearnerRail({ skipLead = false }: { skipLead?: boolean }) {
  const { user } = useAcademy();
  const navigate = useNavigate();
  const on = !!user;
  const { data: enr } = useQuery({ queryKey: ['academy', 'enrollments'], queryFn: () => academyAPI.enrollments.list() as Promise<{ enrollments: any[] }>, enabled: on });
  const { data: certs } = useQuery({ queryKey: ['academy', 'certificates'], queryFn: () => academyAPI.certificates.list() as Promise<{ certificates: any[] }>, enabled: on });
  const { data: game } = useQuery({ queryKey: ['academy', 'gamification', 'me'], queryFn: () => academyAPI.gamification.me() as Promise<{ points: number; currentStreak: number; longestStreak: number }>, enabled: on });
  const { data: sims } = useQuery({ queryKey: ['academy', 'sims', 'attempts'], queryFn: () => academyAPI.sims.attempts() as Promise<{ attempts: { status: string; score: number | null; level: string | null }[] }>, enabled: on });
  if (!user) return null;

  const enrollments = enr?.enrollments || [];
  const open = enrollments.filter((e: any) => statusFromPercent(e.progress_percent) !== 'complete')
    .sort((a: any, b: any) => (b.progress_percent || 0) - (a.progress_percent || 0));
  const next = open.slice(skipLead ? 1 : 0, skipLead ? 3 : 2);
  const cert = [...(certs?.certificates || [])].sort((a: any, b: any) => +new Date(b.issued_at) - +new Date(a.issued_at))[0];
  const done = (sims?.attempts || []).filter(a => a.status === 'submitted' && a.score !== null);
  const best = done.length ? done.reduce((a, b) => ((b.score ?? 0) > (a.score ?? 0) ? b : a)) : null;

  const go = async (e: any) => {
    try {
      const r = (await academyAPI.courses.start(e.course_id)) as { lessonId?: string } | undefined;
      navigate(r?.lessonId ? `/course-player/${e.course_id}/lesson/${r.lessonId}` : `/courses/${e.course_id}`);
    } catch { navigate(`/courses/${e.course_id}`); }
  };

  return (
    <aside aria-label="At a glance" className="learner-rail flex flex-col gap-4">
      {next.length > 0 && (
        <section className="rail-card" aria-labelledby="rail-next">
          <h2 id="rail-next" className="rail-h">Up next</h2>
          <ul className="mt-1 divide-y divide-[var(--glass-line)]">
            {next.map((e: any) => {
              const lesson = Math.min((e.lessons_done || 0) + 1, e.lessons_total || 1);
              return (
                <li key={e.enrollment_id} className="py-3 first:pt-2 last:pb-0">
                  <p className="line-clamp-2 text-sm font-medium leading-snug text-slate-900 dark:text-white">{e.title}</p>
                  <div className="mt-2 flex items-center gap-3">
                    <div role="progressbar" aria-label={`Progress in ${e.title}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(e.progress_percent || 0)} className="h-1 flex-1 overflow-hidden rounded-full bg-slate-500/15">
                      <div className="h-full rounded-full bg-indigo-500 dark:bg-indigo-400" style={{ width: `${Math.round(e.progress_percent || 0)}%` }} />
                    </div>
                    <span className="tabular w-9 shrink-0 text-right text-xs text-slate-600 dark:text-slate-400">{Math.round(e.progress_percent || 0)}%</span>
                  </div>
                  <button type="button" onClick={() => go(e)} className="rail-link mt-2">
                    <PlayCircle className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    {(e.progress_percent || 0) > 0 ? `Continue, lesson ${lesson}` : 'Start lesson 1'}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="rail-card" aria-labelledby="rail-practice">
        <h2 id="rail-practice" className="rail-h">Practice simulator</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{best ? 'Your best Redline score' : 'Review a vendor\'s paper against a playbook, clause by clause.'}</p>
        {best && (
          <p className="mt-2 flex items-baseline gap-2">
            <span className="tabular text-3xl font-semibold leading-none text-slate-900 dark:text-white">{best.score}</span>
            <span className="text-sm text-slate-600 dark:text-slate-400">/ 100{best.level && LEVEL[best.level] ? `, ${LEVEL[best.level]}` : ''}</span>
          </p>
        )}
        <Link to="/practice" className="rail-link mt-3"><PenLine className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />{best ? 'Try a new variant' : 'Open the Redline desk'}<ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /></Link>
      </section>

      {game && (
        <section className="rail-card" aria-labelledby="rail-streak">
          <h2 id="rail-streak" className="rail-h">Points and streak</h2>
          <dl className="mt-2 grid grid-cols-2 gap-3">
            <div><dt className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400"><Trophy className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />Points</dt><dd className="tabular mt-0.5 text-2xl font-semibold leading-tight text-slate-900 dark:text-white">{formatNumber(game.points)}</dd></div>
            <div><dt className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400"><Flame className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />Day streak</dt><dd className="tabular mt-0.5 text-2xl font-semibold leading-tight text-slate-900 dark:text-white">{formatNumber(game.currentStreak)}</dd></div>
          </dl>
          {game.longestStreak > 0 && <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">Longest streak {formatNumber(game.longestStreak)} {game.longestStreak === 1 ? 'day' : 'days'}</p>}
        </section>
      )}

      {cert && (
        <section className="rail-card" aria-labelledby="rail-cert">
          <h2 id="rail-cert" className="rail-h">Latest certificate</h2>
          <div className="mt-2 flex items-start gap-3">
            <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-control bg-amber-500/10 text-amber-700 dark:text-amber-300"><Award className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" /></span>
            <div className="min-w-0">
              <p className="line-clamp-2 text-sm font-medium leading-snug text-slate-900 dark:text-white">{cert.course_title}</p>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">Issued {formatDate(cert.issued_at)}</p>
            </div>
          </div>
          <Link to="/dashboard?tab=certificates" className="rail-link mt-3">All certificates<ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /></Link>
        </section>
      )}
    </aside>
  );
}

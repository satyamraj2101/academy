import { Link, useNavigate, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Award, Check, Linkedin, Loader2, ShieldCheck } from 'lucide-react';
import { academyAPI } from '../../academy/api';
import { useAcademy } from '../../academy/context';
import { courseProgress } from '../../../functions/api/academy/_courseCompletion';
import { formatDate } from '../../lib/format';

const card = 'rounded-card border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900';
const primaryBtn = 'inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-control bg-indigo-600 text-sm font-medium text-white transition-colors hover:bg-indigo-700';
const secondaryBtn = 'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-control border border-slate-200 bg-slate-50 text-sm font-medium text-slate-900 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700';

/** "Review course" and "Finish course" land here: what you did, your certificate, and a way into any lesson. */
export function CourseReviewComponent() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAcademy();

  const { data, isLoading } = useQuery({ queryKey: ['course', id], queryFn: () => academyAPI.courses.get(id!) as Promise<{ course: any; modules: any[] }>, enabled: !!id && !!user });
  const { data: certs } = useQuery({ queryKey: ['academy', 'certificates'], queryFn: () => academyAPI.certificates.list() as Promise<{ certificates: any[] }>, enabled: !!user });

  const course = data?.course;
  const modules: any[] = data?.modules || [];
  const lessons = modules.flatMap(m => m.lessons || []);
  const progress = courseProgress({ total: lessons.length, done: lessons.filter((l: any) => l.completed).length });
  const cert = (certs?.certificates || []).find((c: any) => c.course_id === id);
  const firstOpen = lessons.find((l: any) => !l.completed);
  const offers = !!course?.has_certification;

  if (isLoading || !user) return <div className="flex min-h-screen justify-center pt-32"><Loader2 className="h-6 w-6 animate-spin text-slate-400" aria-label="Loading" /></div>;
  if (!course) return <div className="min-h-screen px-6 pt-32 text-center"><p className="text-slate-700 dark:text-slate-300">We could not find this course.</p><Link to="/dashboard" className={`${secondaryBtn} mt-4`}>Back to my learning</Link></div>;

  const linkedIn = cert ? `https://www.linkedin.com/profile/add?startTask=CERTIFICATION_NAME&name=${encodeURIComponent(cert.course_title)}&organizationName=${encodeURIComponent('SpotCLM Academy')}&issueYear=${new Date(cert.issued_at).getFullYear()}&issueMonth=${new Date(cert.issued_at).getMonth() + 1}&certId=${encodeURIComponent(cert.credential_id)}&certUrl=${encodeURIComponent(`${window.location.origin}/certifications?verify=${cert.credential_id}`)}` : '';

  return (
    <div className="min-h-screen pb-16 pt-24">
      <Helmet><title>{`Review: ${course.title} | SpotCLM Academy`}</title></Helmet>
      <div className="page-frame max-w-3xl">
        <Link to="/dashboard" className="mb-4 inline-flex min-h-[44px] items-center gap-2 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Back to my learning</Link>
        <p className="text-sm text-slate-500">{progress.status === 'complete' ? 'Course complete' : 'Course review'}</p>
        <h1 className="mt-1 text-2xl font-medium text-slate-900 dark:text-white">{course.title}</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{progress.label}{progress.status === 'in_progress' ? `, ${progress.left} to go` : ''}</p>

        <section className={`${card} mt-6 p-6`} aria-labelledby="cert-h">
          <h2 id="cert-h" className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-white"><Award className="h-4 w-4 text-slate-500" strokeWidth={1.5} aria-hidden="true" />Certificate</h2>
          {cert ? (
            <>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Issued {formatDate(cert.issued_at)}. Code <span className="font-mono">{cert.credential_id}</span>.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <a href={`/api/certificates/download/${cert.credential_id}`} target="_blank" rel="noopener noreferrer" className={primaryBtn}>Download PDF</a>
                <a href={linkedIn} target="_blank" rel="noopener noreferrer" className={secondaryBtn}><Linkedin className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />Add to LinkedIn</a>
                <button onClick={() => navigate(`/certifications?verify=${cert.credential_id}`)} className={secondaryBtn}><ShieldCheck className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />Verify</button>
              </div>
            </>
          ) : !offers ? (
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">This course does not include a certificate.</p>
          ) : progress.status === 'complete' ? (
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">You have finished every lesson. If the course also has a final assessment, pass it to receive your certificate. Otherwise it is on its way and will appear on your Certificates tab.</p>
          ) : (
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Finish {progress.left} more {progress.left === 1 ? 'lesson' : 'lessons'} to earn the certificate.</p>
          )}
        </section>

        {firstOpen && <button onClick={() => navigate(`/course-player/${id}/lesson/${firstOpen.id}`)} className={`${primaryBtn} mt-6`}>Continue where you left off</button>}

        <h2 className="mb-3 mt-10 text-lg font-medium text-slate-900 dark:text-white">Lessons</h2>
        <div className="space-y-6">
          {modules.map((m: any, mi: number) => (
            <section key={m.id} aria-label={m.title} className={card}>
              <h3 className="border-b border-slate-200 px-5 py-3 text-sm font-medium text-slate-900 dark:border-slate-800 dark:text-white"><span className="mr-2 font-mono text-xs text-slate-500">Module {mi + 1}</span>{String(m.title || '').replace(/^\s*module\s*\d+\s*[:.\-\u2013\u2014]\s*/i, '')}</h3>
              <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                {(m.lessons || []).map((l: any) => (
                  <li key={l.id}>
                    <Link to={`/course-player/${id}/lesson/${l.id}`} className="flex min-h-[48px] items-center gap-3 px-5 py-2.5 text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/50">
                      <span aria-hidden="true" className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${l.completed ? 'bg-emerald-500 text-white' : 'border border-slate-300 dark:border-slate-600'}`}>{l.completed && <Check className="h-3 w-3" strokeWidth={3} />}</span>
                      <span className="flex-1">{l.title}</span>
                      <span className="text-xs text-slate-500">{l.completed ? 'Review lesson' : 'Not done'}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <Link to="/courses" className={`${secondaryBtn} mt-8`}>Find your next course</Link>
      </div>
    </div>
  );
}

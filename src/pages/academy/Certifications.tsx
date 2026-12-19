import { useState, useEffect, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { academyAPI } from '../../academy/api';
import { useAcademy } from '../../academy/context';
import { formatDate } from '../../lib/format';
import { Helmet } from 'react-helmet-async';
import { ACADEMY_CERTIFICATIONS } from '../../academy-data';
import { Search, Loader2, Check, XCircle, BookOpen, FileCheck2, Award, ArrowRight, ShieldCheck, X, Linkedin, Download, CircleDashed } from 'lucide-react';
import { CertificateSheet } from '../../components/CertificateSheet';
import { PageBand } from '../../components/PageBand';
import { CERTIFICATE_PRIVACY_LINE } from '../../components/CertificateNameConfirm';

interface VerifyResult {
  valid: boolean;
  status?: 'valid' | 'revoked' | 'unverifiable';
  credentialId?: string;
  holderName?: string;
  studentName?: string;
  courseTitle?: string;
  issuedAt?: string;
  issuer?: string;
  issuerCin?: string | null;
  revokedAt?: string | null;
  replacedBy?: string | null;
  courseCompleted?: boolean;
}

const STEPS = [
  { icon: BookOpen, title: 'Learn', desc: 'Complete the required course' },
  { icon: FileCheck2, title: 'Practice', desc: 'Work through the hands-on exercises' },
  { icon: Award, title: 'Get certified', desc: 'Pass the exam and get a certificate anyone can verify' },
];

/** LinkedIn's "add to profile" form, filled in with the certificate and a link anyone can use to verify it. */
function linkedInUrl(v: VerifyResult, fallbackId: string): string {
  const id = v.credentialId || fallbackId;
  const d = v.issuedAt ? new Date(v.issuedAt) : new Date();
  const verify = `${window.location.origin}/certifications?verify=${encodeURIComponent(id)}`;
  return `https://www.linkedin.com/profile/add?startTask=CERTIFICATION_NAME&name=${encodeURIComponent(v.courseTitle || 'Certificate')}&organizationName=${encodeURIComponent('SpotCLM Academy')}&issueYear=${d.getFullYear()}&issueMonth=${d.getMonth() + 1}&certId=${encodeURIComponent(id)}&certUrl=${encodeURIComponent(verify)}`;
}

/** The credential as an object: a seal on the brand navy. */
function Seal() {
  return (
    <svg aria-hidden="true" viewBox="0 0 160 160" className="h-20 w-20 shrink-0">
      <circle cx="80" cy="80" r="76" fill="none" stroke="#fff" strokeOpacity="0.2" strokeDasharray="2 6" strokeWidth="2" strokeLinecap="round" />
      <circle cx="80" cy="80" r="62" fill="none" stroke="#38bdf8" strokeOpacity="0.6" />
      <circle cx="80" cy="80" r="50" fill="#fff" />
      <circle cx="80" cy="80" r="44" fill="none" stroke="#0a255c" strokeOpacity="0.35" />
      <g transform="translate(62 62)" fill="none" stroke="#0a255c" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="18" cy="14" r="9" />
        <path d="M13.5 21.5 11 34l7-4 7 4-2.5-12.5" />
      </g>
    </svg>
  );
}

/** Required course titles matched to real courses, so each one links straight to its page and shows how far along the student is. */
function CertificationCard({ cert, courses, enrollments, signedIn }: { cert: any; courses: any[]; enrollments: any[]; signedIn: boolean }) {
  const required = ((cert.prerequisites || []) as string[]).map(title => {
    const course = courses.find(c => String(c.title).trim().toLowerCase() === title.trim().toLowerCase());
    const enr = course ? enrollments.find(e => e.course_id === course.id) : null;
    return { title, course, done: !!enr && (enr.progress_percent || 0) >= 100 };
  });
  const doneCount = required.filter(r => r.done).length;
  return (
    <article className="flex flex-col overflow-hidden rounded-card border border-slate-200 bg-white transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-raised dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700">
      <div className="flex items-center gap-4 bg-[#0a255c] p-5 text-white dark:bg-surface-800">
        <Seal />
        <div className="min-w-0">
          <p className="text-xs text-sky-300">Certification</p>
          <h3 className="mt-1 text-lg font-semibold leading-snug tracking-tight">{cert.title}</h3>
        </div>
      </div>

      <div className="flex flex-1 flex-col p-5">
        <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">{cert.description}</p>

        <ul className="mt-4 space-y-2 text-sm text-slate-700 dark:text-slate-300">
          {required.map(r => (
            <li key={r.title} className="flex items-start gap-2">
              {r.done ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" strokeWidth={1.75} aria-hidden="true" /> : <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" strokeWidth={1.5} aria-hidden="true" />}
              <span>Complete{' '}
                {r.course
                  ? <Link to={`/courses/${r.course.id}`} className="font-medium text-link hover:underline dark:text-sky-300">{r.title}</Link>
                  : <Link to={`/courses?q=${encodeURIComponent(r.title)}`} className="font-medium text-link hover:underline dark:text-sky-300">{r.title}</Link>}
                {r.done && <span className="ml-1 text-emerald-700 dark:text-emerald-400">(done)</span>}
              </span>
            </li>
          ))}
          {signedIn && required.length > 0 && <li className="pl-6 text-xs text-slate-600 dark:text-slate-400">{doneCount} of {required.length} required {required.length === 1 ? 'course' : 'courses'} done</li>}
          <li className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sky-700 dark:text-sky-300" strokeWidth={1.5} aria-hidden="true" />
            <span>An online exam, and a certificate with a code anyone can check</span>
          </li>
        </ul>

        <div className="mt-auto flex items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div>
            <p className="text-xs text-slate-500">Exam fee</p>
            <p className="tabular text-xl font-semibold text-slate-900 dark:text-white">${cert.price}</p>
          </div>
          <button
            disabled
            title="Exam registration isn't open yet."
            className="min-h-[40px] cursor-not-allowed rounded-control border border-slate-200 bg-slate-100 px-4 text-sm font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-800"
          >
            Registration opens soon
          </button>
        </div>
      </div>
    </article>
  );
}

export function CertificationsComponent() {
  const [searchParams] = useSearchParams();
  const { user } = useAcademy();
  const { data: courseList } = useQuery({ queryKey: ['academy', 'courses', 'titles'], queryFn: () => academyAPI.courses.list() as Promise<{ courses?: any[] }>, staleTime: 5 * 60_000 });
  const { data: enrollmentList } = useQuery({ queryKey: ['academy', 'enrollments'], queryFn: () => academyAPI.enrollments.list() as Promise<{ enrollments: any[] }>, enabled: !!user });
  const allCourses = (courseList as any)?.courses || [];
  const myEnrollments = enrollmentList?.enrollments || [];
  const [credentialId, setCredentialId] = useState(searchParams.get('verify') || '');
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState<VerifyResult | 'not_found' | null>(null);

  const runVerify = useCallback(async (id: string) => {
    if (!id.trim()) return;
    setVerifying(true);
    setResult(null);
    try {
      const res = await fetch(`/api/certificates/verify/${encodeURIComponent(id.trim())}`);
      if (res.status === 404) { setResult('not_found'); return; }
      setResult(await res.json() as VerifyResult);
    } catch {
      setResult('not_found');
    } finally {
      setVerifying(false);
    }
  }, []);

  useEffect(() => {
    const fromUrl = searchParams.get('verify');
    if (fromUrl) runVerify(fromUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const verifyForm = (
    <form id="verify" onSubmit={e => { e.preventDefault(); runVerify(credentialId); }} aria-label="Verify a certificate">
      <label htmlFor="credential" className="mb-2 block text-sm text-slate-300">Verify a certificate</label>
      <p className="mb-2 text-xs text-slate-400">Codes look like CERT- followed by 10 letters and numbers. This is a sample format, not a real certificate.</p>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" strokeWidth={1.5} aria-hidden="true" />
          <input
            id="credential" type="text" value={credentialId} onChange={e => setCredentialId(e.target.value)} placeholder="Paste your certificate code"
            className="min-h-[52px] w-full rounded-control border border-strong bg-surface pl-12 pr-4 font-mono text-sm text-ink outline-none placeholder:text-muted focus:border-sky-400 focus:ring-2 focus:ring-sky-400/40"
          />
        </div>
        <button type="submit" disabled={verifying} className="flex min-h-[52px] min-w-[96px] items-center justify-center rounded-control bg-sky-400 px-5 text-sm font-medium text-[#0a255c] transition-colors hover:bg-sky-300 disabled:opacity-60">
          {verifying ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Verifying" /> : 'Verify'}
        </button>
      </div>
      <p className="mt-2 text-xs text-slate-400">{CERTIFICATE_PRIVACY_LINE}</p>
    </form>
  );

  const valid = result && result !== 'not_found' && result.valid ? result : null;

  return (
    <div className="min-h-screen bg-surface-50 dark:bg-surface-950">
      <Helmet><title>Certifications | SpotCLM Academy</title></Helmet>

      <PageBand
        title="Certifications"
        subtitle="Show employers and clients that you can run CLM in practice. Every certificate has a code that anyone can verify here."
        aside={verifyForm}
      />

      {/* The answer to a verification sits right under the box that asked for it */}
      <div aria-live="polite">
        {result === 'not_found' && (
          <div className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="page-frame flex items-center gap-2 py-4 text-sm text-rose-700 dark:text-rose-400">
              <XCircle className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" /> No certificate found for that code
              <button type="button" onClick={() => setResult(null)} aria-label="Dismiss" className="ml-auto flex h-8 w-8 items-center justify-center rounded-control text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="h-4 w-4" strokeWidth={1.5} /></button>
            </div>
          </div>
        )}
        {result && result !== 'not_found' && !result.valid && result.status === 'revoked' && (
          <div className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <p className="page-frame flex flex-wrap items-center gap-x-2 py-4 text-sm text-rose-700 dark:text-rose-400">
              <XCircle className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              This certificate was revoked{result.revokedAt ? ` on ${new Date(result.revokedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}` : ''} and is no longer valid.
              {result.replacedBy && <span className="text-slate-700 dark:text-slate-300">It was replaced by <button type="button" className="font-mono underline" onClick={() => { setCredentialId(result.replacedBy!); runVerify(result.replacedBy!); }}>{result.replacedBy}</button>.</span>}
            </p>
          </div>
        )}
        {result && result !== 'not_found' && !result.valid && result.status !== 'revoked' && (
          <div className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <p className="page-frame py-4 text-sm text-slate-700 dark:text-slate-300">This certificate could not be verified. Please contact SpotCLM Academy before relying on it.</p>
          </div>
        )}
        {valid && (
          <div className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="page-frame grid items-center gap-6 py-6 md:grid-cols-[minmax(0,340px)_1fr]">
              <CertificateSheet title={valid.courseTitle || ''} holder={valid.holderName || valid.studentName} issuedAt={valid.issuedAt || new Date().toISOString()} credentialId={valid.credentialId || credentialId} />
              <div>
                <p className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400"><Check className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" /> Valid certificate, issued by {valid.issuer || 'SpotCLM Academy'}{valid.issuerCin ? ` (CIN ${valid.issuerCin})` : ''}</p>
                <p className="mt-3 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">{valid.holderName || valid.studentName}</p>
                <p className="mt-1 text-slate-600 dark:text-slate-400">{valid.courseTitle}</p>
                <p className="mt-1 text-sm text-slate-500">Issued {formatDate(valid.issuedAt)} · Code <span className="font-mono">{valid.credentialId || credentialId}</span></p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <a href={`/api/certificates/download/${encodeURIComponent(valid.credentialId || credentialId)}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-[#0a255c] px-4 text-sm font-medium text-white hover:bg-[#071b45] dark:bg-sky-400 dark:text-[#0a255c]"><Download className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />Download PDF</a>
                  <a href={linkedInUrl(valid, credentialId)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center gap-2 rounded-control border border-slate-300 px-4 text-sm font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"><Linkedin className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />Add to LinkedIn</a>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="page-frame py-10 md:py-12">
        <div className="grid gap-5 md:grid-cols-2">
          {ACADEMY_CERTIFICATIONS.map(cert => <CertificationCard key={cert.id} cert={cert} courses={allCourses} enrollments={myEnrollments} signedIn={!!user} />)}
        </div>

        <section aria-label="How certification works" className="mt-10 rounded-card border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 md:p-6">
          <ol className="grid gap-5 md:grid-cols-[1fr_1fr_1fr_auto] md:items-center">
            {STEPS.map((step, i) => {
              const Icon = step.icon;
              return (
                <li key={step.title} className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[#0a255c] dark:bg-slate-800 dark:text-sky-300">
                    <Icon className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden="true" />
                  </span>
                  <span>
                    <span className="block text-sm font-medium text-slate-900 dark:text-white"><span className="tabular mr-1.5 font-mono text-slate-500">{i + 1}</span>{step.title}</span>
                    <span className="block text-sm text-slate-600 dark:text-slate-400">{step.desc}</span>
                  </span>
                </li>
              );
            })}
            <li>
              <Link to="/courses" className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-[#0a255c] px-5 text-sm font-medium text-white transition-colors hover:bg-[#071b45] dark:bg-sky-400 dark:text-[#0a255c] dark:hover:bg-sky-300">
                Browse courses <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </Link>
            </li>
          </ol>
        </section>
      </div>
    </div>
  );
}

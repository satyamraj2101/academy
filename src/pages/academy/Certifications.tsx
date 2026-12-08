import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ACADEMY_CERTIFICATIONS } from '../../academy-data';
import { Link } from 'react-router-dom';
import { Search, Loader2, Check, XCircle, Award, BookOpen, ShieldCheck, FileCheck2, ArrowRight } from 'lucide-react';
import { CertificateSheet } from '../../components/CertificateSheet';
import { PageBand } from '../../components/PageBand';
import { JourneySteps } from '../../components/JourneySteps';

interface VerifyResult {
  valid: boolean;
  credentialId?: string;
  studentName?: string;
  courseTitle?: string;
  issuedAt?: string;
}

const STEPS = [
  { icon: BookOpen, title: 'Learn', desc: 'Complete the required course pathways and bootcamps.' },
  { icon: FileCheck2, title: 'Practise', desc: 'Build real workflows in our sandbox environments.' },
  { icon: Award, title: 'Get certified', desc: 'Pass the proctored exam and earn your digital badge.' },
];

/** The credential as an object: a seal on the brand navy, ringed like the orbit on the home page. */
function Seal() {
  return (
    <svg aria-hidden="true" viewBox="0 0 160 160" className="h-36 w-36 shrink-0">
      <circle cx="80" cy="80" r="76" fill="none" stroke="#fff" strokeOpacity="0.18" strokeDasharray="2 6" strokeWidth="2" strokeLinecap="round" />
      <circle cx="80" cy="80" r="62" fill="none" stroke="#38bdf8" strokeOpacity="0.55" />
      <circle cx="80" cy="80" r="50" fill="#fff" />
      <circle cx="80" cy="80" r="44" fill="none" stroke="#0a255c" strokeOpacity="0.35" />
      <g transform="translate(62 62)" fill="none" stroke="#0a255c" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="18" cy="14" r="9" />
        <path d="M13.5 21.5 11 34l7-4 7 4-2.5-12.5" />
      </g>
    </svg>
  );
}

function CertificationCard({ cert }: { cert: any }) {
  return (
    <article className="flex flex-col overflow-hidden rounded-feature border border-slate-200 bg-white shadow-rest transition duration-200 hover:-translate-y-0.5 hover:shadow-raised dark:border-slate-800 dark:bg-slate-900">
      <div className="relative flex items-center gap-6 overflow-hidden bg-[#0a255c] p-8 text-white dark:bg-surface-800 md:p-10">
        <Seal />
        <div className="relative min-w-0">
          <p className="text-sm text-sky-300">SpotCLM certification</p>
          <h3 className="mt-2 text-2xl font-semibold leading-tight tracking-tight">{cert.title}</h3>
        </div>
      </div>
      <div className="flex flex-1 flex-col p-8 md:p-10">
        <p className="flex-1 leading-relaxed text-slate-600 dark:text-slate-400">{cert.description}</p>

        <div className="mt-8">
          <p className="text-sm font-medium text-slate-900 dark:text-white">Before you sit the exam</p>
          <ul className="mt-3 space-y-2 text-sm text-slate-700 dark:text-slate-300">
            {cert.prerequisites.map((prereq: string) => (
              <li key={prereq} className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-sky-700 dark:text-sky-300" strokeWidth={1.75} aria-hidden="true" /> <span>Complete {prereq}</span>
              </li>
            ))}
            <li className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sky-700 dark:text-sky-300" strokeWidth={1.5} aria-hidden="true" /> <span>Proctored online exam, shareable digital badge</span>
            </li>
          </ul>
        </div>

        <div className="mt-8 flex flex-wrap items-end justify-between gap-4 border-t border-slate-200 pt-6 dark:border-slate-800">
          <div>
            <p className="text-sm text-slate-500">Exam fee</p>
            <p className="tabular mt-1 text-2xl font-medium text-slate-900 dark:text-white">${cert.price}</p>
          </div>
          <button
            disabled
            title="Exam registration is being finalized. Check back soon."
            className="min-h-[48px] cursor-not-allowed rounded-control border border-slate-200 bg-slate-100 px-6 text-sm font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-800"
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
  const [credentialId, setCredentialId] = useState(searchParams.get('verify') || '');
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState<VerifyResult | 'not_found' | null>(null);

  const runVerify = useCallback(async (id: string) => {
    if (!id.trim()) return;
    setVerifying(true);
    setResult(null);
    try {
      const res = await fetch(`/api/certificates/verify/${encodeURIComponent(id.trim())}`);
      if (res.status === 404) {
        setResult('not_found');
        return;
      }
      const data = await res.json() as VerifyResult;
      setResult(data);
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

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    runVerify(credentialId);
  };

  return (
    <div className="min-h-screen bg-surface-50 dark:bg-surface-950">
      <PageBand
        title="Certifications"
        subtitle="Credentials that show you can deploy and manage CLM. Anyone can check a certificate by its code."
        actions={
          <>
            <a href="#verify" className="inline-flex min-h-[48px] items-center rounded-control bg-white px-6 text-sm font-medium text-[#0a255c] transition-colors hover:bg-slate-100">Verify a certificate</a>
            <Link to="/courses" className="inline-flex min-h-[48px] items-center gap-2 rounded-control border border-white/30 px-6 text-sm font-medium text-white transition-colors hover:bg-white/10">
              Browse courses <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </Link>
          </>
        }
      />

      <div className="page-frame py-14 md:py-20">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:gap-8">
          {ACADEMY_CERTIFICATIONS.map((cert) => (
            <CertificationCard key={cert.id} cert={cert} />
          ))}
        </div>

        <section className="py-24">
          <div className="mx-auto mb-14 max-w-2xl text-center">
            <h2 className="text-3xl font-semibold tracking-tight text-slate-900 dark:text-white md:text-4xl">The path to a certificate</h2>
          </div>
          <JourneySteps steps={STEPS} />
        </section>

        <section id="verify" aria-labelledby="verify-title" className="grid scroll-mt-28 gap-10 rounded-feature border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 md:p-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div>
            <h2 id="verify-title" className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">Verify a certificate</h2>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Enter the credential code printed on a certificate to confirm it is genuine and see who it was awarded to.
            </p>

            <form onSubmit={handleVerify} className="mt-6 max-w-lg">
              <label htmlFor="credential" className="text-sm text-slate-500">Credential code</label>
              <div className="mt-2 flex flex-col gap-3 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
                  <input
                    id="credential"
                    type="text"
                    value={credentialId}
                    onChange={e => setCredentialId(e.target.value)}
                    placeholder="SPC-2026-8F3A21"
                    className="min-h-[48px] w-full rounded-control border border-slate-200 bg-slate-50 pl-10 pr-4 font-mono text-sm outline-none transition-colors focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <button
                  type="submit"
                  disabled={verifying}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-control bg-[#0a255c] px-6 text-sm font-medium text-white transition-colors hover:bg-[#071b45] disabled:opacity-50 dark:bg-sky-400 dark:text-[#0a255c]"
                >
                  {verifying ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : 'Verify'}
                </button>
              </div>
            </form>

            <div aria-live="polite">
              {result === 'not_found' && (
                <p className="mt-6 flex max-w-lg items-center gap-2 rounded-control border border-slate-200 px-4 py-3 text-sm text-rose-700 dark:border-slate-700 dark:text-rose-400">
                  <XCircle className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" /> No certificate found for that code.
                </p>
              )}
              {result && result !== 'not_found' && !result.valid && (
                <p className="mt-6 max-w-lg rounded-control border border-slate-200 px-4 py-3 text-sm text-slate-700 dark:border-slate-700 dark:text-slate-300">This certificate could not be verified.</p>
              )}
            </div>
          </div>

          <div className="flex items-center justify-center">
            {result && result !== 'not_found' && result.valid ? (
              <div className="w-full max-w-sm">
                <CertificateSheet title={result.courseTitle || ''} holder={result.studentName} issuedAt={result.issuedAt || new Date().toISOString()} credentialId={result.credentialId || credentialId} />
                <p className="mt-3 flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400"><Check className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /> Verified by SpotCLM Academy</p>
              </div>
            ) : (
              <div className="w-full max-w-sm opacity-60" aria-hidden="true">
                <CertificateSheet title="Course title" holder="Name of the holder" issuedAt="2026-01-01T00:00:00Z" credentialId="SPC-0000-000000" />
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

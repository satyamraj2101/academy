import { useState, useRef } from 'react';
import { Seo } from '../../components/Seo';
import { Link } from 'react-router-dom';
import { Mail, Search, ChevronDown, Loader2, CheckCircle2, AlertCircle, BadgeCheck, Users } from 'lucide-react';
import { PageBand } from '../../components/PageBand';
import { useAcademy } from '../../academy/context';

const SUPPORT_EMAIL = 'info@spotclm.com';

const FAQS = [
  { q: 'How do I enroll in a course?', a: 'Open a course from the catalog and choose Enroll. Paid courses go through checkout first. You need an account, and creating one is free.' },
  { q: 'How do I access my certificates?', a: 'Once you complete a course or pass an exam, your certificate appears on the Certifications tab of your student dashboard. From there you can download a PDF or share a direct verification link.' },
  { q: 'How can someone verify my certificate?', a: 'Every certificate carries a credential code. Anyone can enter it in the verify box on the Certifications page to confirm it is genuine and see who it was awarded to.' },
  { q: 'Can I retake a certification exam?', a: 'Yes. If you fail an exam, you can retake it after a 24-hour waiting period. Some premium exams may require an additional fee for retakes after the 3rd attempt.' },
  { q: 'How long do I have access to course materials?', a: 'You have lifetime access to the materials for any course you have enrolled in, including future updates to those materials.' },
  { q: 'I forgot my password.', a: 'Choose Sign in, then Forgot password, and enter your email. We send a link that works for one hour.' },
  { q: 'I hit a technical issue in the course player.', a: 'Clear your browser cache and turn off any ad blocker that might be interfering with video delivery. If the issue continues, send us a message below and tell us the course, the lesson and your browser.' },
];

const TOPICS = ['A course or lesson', 'Payment or billing', 'My certificate', 'My account', 'Training for a team', 'Something else'];

const FIELD = 'min-h-[48px] w-full rounded-control border border-slate-300 bg-white px-4 text-base text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-[#0a255c] focus:ring-2 focus:ring-sky-400/40 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-sky-400';

function ContactForm() {
  const { user } = useAcademy();
  const [name, setName] = useState(user?.fullName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [topic, setTopic] = useState(TOPICS[0]);
  const [message, setMessage] = useState('');
  const [trap, setTrap] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (trap) { setState('sent'); return; } // a bot filled the hidden field
    setState('sending');
    try {
      const res = await fetch('/api/enquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: name.trim(), email: email.trim(), service: `Academy help: ${topic}`, description: message.trim(), source: 'academy_help' }),
      });
      setState(res.ok ? 'sent' : 'failed');
    } catch {
      setState('failed');
    }
  };

  if (state === 'sent') {
    return (
      <div className="flex min-h-[320px] flex-col items-start justify-center">
        <CheckCircle2 className="h-8 w-8 text-emerald-600" strokeWidth={1.5} aria-hidden="true" />
        <h3 className="mt-4 text-xl font-semibold text-slate-900 dark:text-white">Message sent</h3>
        <p className="mt-2 text-slate-600 dark:text-slate-400">We will reply to {email || 'your email'}. Replies usually come within a working day.</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="help-name" className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">Name</label>
          <input id="help-name" required autoComplete="name" value={name} onChange={e => setName(e.target.value)} className={FIELD} />
        </div>
        <div>
          <label htmlFor="help-email" className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">Email</label>
          <input id="help-email" type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} className={FIELD} />
        </div>
      </div>
      <div>
        <label htmlFor="help-topic" className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">What is it about</label>
        <select id="help-topic" value={topic} onChange={e => setTopic(e.target.value)} className={FIELD}>
          {TOPICS.map(t => <option key={t}>{t}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="help-message" className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">Message</label>
        <textarea id="help-message" required rows={5} value={message} onChange={e => setMessage(e.target.value)} className={`${FIELD} resize-y py-3`} placeholder="Tell us what happened, and the course or lesson if it applies" />
      </div>
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>Leave this empty<input tabIndex={-1} autoComplete="off" value={trap} onChange={e => setTrap(e.target.value)} /></label>
      </div>
      {state === 'failed' && (
        <p role="alert" className="flex items-start gap-2 rounded-control border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          <span>That did not send. Try again, or email <a className="underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.</span>
        </p>
      )}
      <button disabled={state === 'sending'} className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-control bg-primary text-sm font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:opacity-60">
        {state === 'sending' ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Sending" /> : 'Send message'}
      </button>
    </form>
  );
}

export function SupportComponent({ onOpenProposalModal }: { onOpenProposalModal: (service?: string) => void }) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [search, setSearch] = useState('');
  const faqRef = useRef<HTMLElement>(null);
  const q = search.trim().toLowerCase();
  const faqs = FAQS.filter(f => !q || f.q.toLowerCase().includes(q) || f.a.toLowerCase().includes(q));

  return (
    <div className="min-h-screen bg-surface-50 dark:bg-surface-950">
      <Seo title="Help and contact | SpotCLM Academy" description="Answers to common questions about SpotCLM Academy courses and certificates, and a way to contact the team." />

      <PageBand title="Help and contact" subtitle="Answers to the common questions, and a way to reach us when they are not enough.">
        <div className="relative mt-8 max-w-2xl">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
          <input
            type="search" value={search} aria-label="Search answers" placeholder="Search answers"
            onChange={e => { setSearch(e.target.value); setOpenFaq(null); }}
            className="min-h-[56px] w-full rounded-control border border-strong bg-surface pl-12 pr-4 text-base text-ink shadow-raised outline-none placeholder:text-muted focus:border-sky-400 focus:ring-2 focus:ring-sky-400/40"
          />
        </div>
      </PageBand>

      <div className="page-frame grid gap-12 py-12 md:py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)] lg:gap-16">
        <section ref={faqRef} aria-labelledby="faq-title">
          <h2 id="faq-title" className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">Common questions</h2>
          <div className="mt-6 divide-y divide-slate-200 border-y border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {faqs.map(faq => {
              const i = FAQS.indexOf(faq);
              const open = openFaq === i;
              return (
                <div key={faq.q}>
                  <h3>
                    <button
                      type="button" aria-expanded={open} onClick={() => setOpenFaq(open ? null : i)}
                      className="flex min-h-[56px] w-full items-center justify-between gap-4 py-4 text-left font-medium text-slate-900 transition-colors hover:text-[#0a255c] dark:text-white dark:hover:text-sky-300"
                    >
                      {faq.q}
                      <ChevronDown className={`h-5 w-5 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} strokeWidth={1.5} aria-hidden="true" />
                    </button>
                  </h3>
                  {open && <p className="pb-5 pr-8 leading-relaxed text-slate-600 dark:text-slate-400">{faq.a}</p>}
                </div>
              );
            })}
            {faqs.length === 0 && (
              <p className="py-10 text-slate-600 dark:text-slate-400">No answers match "{search}". Send us a message and we will help.</p>
            )}
          </div>

          <div className="mt-10 grid gap-4 sm:grid-cols-2">
            <Link to="/certifications#verify" className="group flex items-start gap-3 rounded-card border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700">
              <BadgeCheck className="mt-0.5 h-5 w-5 shrink-0 text-sky-700 dark:text-sky-300" strokeWidth={1.5} aria-hidden="true" />
              <span><span className="block font-medium text-slate-900 dark:text-white">Verify a certificate</span><span className="mt-1 block text-sm text-slate-600 dark:text-slate-400">Check a credential code</span></span>
            </Link>
            <button type="button" onClick={() => onOpenProposalModal('Team training')} className="group flex items-start gap-3 rounded-card border border-slate-200 bg-white p-5 text-left transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700">
              <Users className="mt-0.5 h-5 w-5 shrink-0 text-sky-700 dark:text-sky-300" strokeWidth={1.5} aria-hidden="true" />
              <span><span className="block font-medium text-slate-900 dark:text-white">Training a whole team</span><span className="mt-1 block text-sm text-slate-600 dark:text-slate-400">Request a proposal</span></span>
            </button>
          </div>
        </section>

        <section id="contact" aria-labelledby="contact-title" className="scroll-mt-28 self-start rounded-feature border border-slate-200 bg-white p-6 shadow-rest dark:border-slate-800 dark:bg-slate-900 md:p-8 lg:sticky lg:top-28">
          <h2 id="contact-title" className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">Contact us</h2>
          <p className="mb-6 mt-1 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
            <Mail className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:underline">{SUPPORT_EMAIL}</a>
          </p>
          <ContactForm />
        </section>
      </div>
    </div>
  );
}

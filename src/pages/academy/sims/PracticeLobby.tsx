import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Clock, FileText, Loader2 } from 'lucide-react';
import { academyAPI } from '../../../academy/api';
import { useAcademy } from '../../../academy/context';
import type { MissionCard } from '../../../../functions/api/academy/_simEngine';

interface AttemptSummary { id: string; missionId: string; mode: string; status: string; score: number | null; level: string | null; submittedAt: string | null }

const LEVEL_LABEL: Record<string, string> = { not_yet: 'Not yet', practitioner: 'Practitioner', expert: 'Expert' };

// Simulators planned next, shown so learners know where this is going. Not clickable until they exist.
const COMING = [
  { title: 'Intake desk', desc: 'Work an inbox of business requests: pick the right template, chase missing details, turn away what needs no contract.' },
  { title: 'Obligations and renewals', desc: 'Run a contract calendar on a sped-up clock. Send renewal notices in time and claim the discounts you are owed.' },
  { title: 'Negotiation room', desc: 'Negotiate by email and redline with an AI counterparty that has its own goals and limits.' },
];

export function PracticeLobbyComponent() {
  const { user } = useAcademy();
  const { data, isLoading } = useQuery({ queryKey: ['academy', 'sims', 'list'], queryFn: () => academyAPI.sims.list() as Promise<{ missions: MissionCard[] }> });
  const { data: mine } = useQuery({
    queryKey: ['academy', 'sims', 'attempts'],
    queryFn: () => academyAPI.sims.attempts() as Promise<{ attempts: AttemptSummary[] }>,
    enabled: !!user,
  });

  const best = (missionId: string) => {
    const done = (mine?.attempts || []).filter(a => a.missionId === missionId && a.status === 'submitted' && a.score !== null);
    if (!done.length) return null;
    return done.reduce((a, b) => ((b.score ?? 0) > (a.score ?? 0) ? b : a));
  };
  const inProgress = (missionId: string) => (mine?.attempts || []).some(a => a.missionId === missionId && a.status === 'in_progress');

  return (
    <div className="pt-24 pb-16 min-h-screen bg-surface-50 dark:bg-surface-950">
      <Helmet>
        <title>Practice simulator | SpotCLM Academy</title>
        <meta name="description" content="Practise real contract work in a safe sandbox. Review a vendor's paper against a company playbook and get scored on every clause." />
      </Helmet>
      <div className="page-frame">
        <p className="text-sm text-slate-500">Practice simulator</p>
        <h1 className="mt-1 text-3xl font-medium text-slate-900 dark:text-white">Do the work, not just the reading</h1>
        <p className="mt-2 max-w-2xl text-slate-600 dark:text-slate-400">
          Each mission drops you into a fictional company with its own playbook and a real task from the business. Every decision you make is scored against the issues planted in the documents, and you see exactly what you caught and what you missed.
        </p>

        <h2 className="mt-10 text-lg font-medium text-slate-900 dark:text-white">Redline desk</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Review the other side's paper clause by clause: accept it, revise it to a playbook fallback, strike it, or escalate it to the General Counsel.</p>

        {isLoading ? (
          <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-slate-500" aria-label="Loading" /></div>
        ) : (
          <ul className="mt-4 grid gap-4 sm:grid-cols-[repeat(auto-fill,minmax(24rem,1fr))]">
            {(data?.missions || []).map(m => {
              const b = best(m.id);
              return (
                <li key={m.id} className="flex flex-col rounded-card border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700 dark:bg-slate-800 dark:text-slate-300">{m.level}</span>
                    <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" aria-hidden="true" />about {m.minutes} min</span>
                    <span className="inline-flex items-center gap-1"><FileText className="h-3.5 w-3.5" aria-hidden="true" />{m.clauses} clauses</span>
                  </div>
                  <h3 className="mt-3 font-medium text-slate-900 dark:text-white">{m.title}</h3>
                  <p className="mt-1 flex-1 text-sm text-slate-600 dark:text-slate-400">{m.summary}</p>
                  <p className="mt-3 text-xs text-slate-500">Company: {m.company}</p>
                  <div className="mt-4 flex items-center justify-between gap-3">
                    <span className="text-sm text-slate-600 dark:text-slate-400">
                      {b ? <>Best <span className="tabular text-slate-900 dark:text-white">{b.score}</span>/100 · {LEVEL_LABEL[b.level || ''] || ''}</> : inProgress(m.id) ? 'In progress' : 'Not tried yet'}
                    </span>
                    <Link to={`/practice/${m.id}`} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-control bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-700 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200">
                      {inProgress(m.id) ? 'Resume' : b ? 'Try a new variant' : 'Start'} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <h2 className="mt-12 text-lg font-medium text-slate-900 dark:text-white">Coming next</h2>
        <ul className="mt-4 grid gap-4 sm:grid-cols-3">
          {COMING.map(c => (
            <li key={c.title} className="rounded-card border border-dashed border-slate-300 p-4 dark:border-slate-700">
              <h3 className="text-sm font-medium text-slate-900 dark:text-white">{c.title}</h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{c.desc}</p>
            </li>
          ))}
        </ul>
        <p className="mt-8 text-xs text-slate-500">The companies, people and contracts in these missions are invented for practice. The playbooks are teaching material, not legal advice.</p>
      </div>
    </div>
  );
}

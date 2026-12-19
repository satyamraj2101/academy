import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import type { ClauseResult, Outcome } from '../../../../functions/api/academy/_simEngine';
import { ACTION_LABEL, type AttemptView } from './simShared';

const OUTCOME: Record<Outcome, { label: string; tone: string }> = {
  correct: { label: 'Caught and fixed', tone: 'bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900' },
  partial: { label: 'Caught, wrong fix', tone: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900' },
  missed: { label: 'Missed', tone: 'bg-rose-50 text-rose-800 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900' },
  false_alarm: { label: 'False alarm', tone: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900' },
  clean_ok: { label: 'Rightly accepted', tone: 'bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700' },
  unanswered: { label: 'Not decided (fine)', tone: 'bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700' },
};

const LEVEL_COPY: Record<string, string> = {
  expert: 'Expert. You caught what matters and fixed it the way the playbook wants.',
  practitioner: 'Practitioner. Solid review; the list below shows what to sharpen.',
  not_yet: 'Not yet. Work through the misses below, then try a new variant.',
};

const minutes = (s: number | null) => (s == null ? '' : s < 60 ? `${s} sec` : `${Math.round(s / 60)} min`);

export function RedlineResults({ view, onRetry }: { view: AttemptView; onRetry: () => void }) {
  const { mission, attempt } = view;
  const report = view.report!;
  const practice = attempt.mode === 'practice';
  const fallbackText = (c: ClauseResult, id: string | null) => {
    if (!id) return '';
    const topicId = mission.clauses.find(x => x.id === c.clauseId)?.topicId;
    return mission.world.playbook.find(t => t.id === topicId)?.fallbacks.find(f => f.id === id)?.text || '';
  };
  const issues = report.clauses.filter(c => c.severity);
  const clean = report.clauses.filter(c => !c.severity);

  return (
    <div className="pt-24 pb-16 min-h-screen bg-surface-50 dark:bg-surface-950">
      <Helmet><title>Your score: {mission.title} | SpotCLM Academy</title></Helmet>
      <div className="page-frame mx-auto max-w-6xl">
        <Link to="/practice" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Simulator</Link>
        <p className="mt-4 text-sm text-slate-500">{mission.title} · {mission.counterparty}</p>

        <section className="mt-2 grid gap-6 rounded-card border border-slate-200 bg-white p-6 sm:grid-cols-[auto_1fr] dark:border-slate-800 dark:bg-slate-900">
          <div className="text-center sm:pr-6 sm:border-r sm:border-slate-100 dark:sm:border-slate-800">
            <p className="tabular text-5xl font-medium text-slate-900 dark:text-white">{report.score}</p>
            <p className="text-sm text-slate-500">out of 100</p>
            <p className="mt-2 inline-block rounded-full bg-slate-900 px-3 py-1 text-sm font-medium text-white dark:bg-white dark:text-slate-900">{report.levelLabel}</p>
          </div>
          <div>
            <p className="text-slate-700 dark:text-slate-300">{LEVEL_COPY[report.level]}</p>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div><dt className="text-slate-500">Issues caught</dt><dd className="tabular text-lg text-slate-900 dark:text-white">{report.issuesFound} of {report.issuesTotal}</dd></div>
              <div><dt className="text-slate-500">Critical missed</dt><dd className={`tabular text-lg ${report.criticalMissed ? 'text-rose-700 dark:text-rose-400' : 'text-slate-900 dark:text-white'}`}>{report.criticalMissed}</dd></div>
              <div><dt className="text-slate-500">False alarms</dt><dd className="tabular text-lg text-slate-900 dark:text-white">{report.falseAlarms}</dd></div>
              <div><dt className="text-slate-500">Time</dt><dd className="tabular text-lg text-slate-900 dark:text-white">{minutes(attempt.secondsTaken)}</dd></div>
            </dl>
            {report.hintsUsed > 0 && <p className="mt-3 text-xs text-slate-500">You used {report.hintsUsed} hint{report.hintsUsed === 1 ? '' : 's'}; each halves the credit for its clause.</p>}
          </div>
        </section>

        <section className="mt-6 rounded-card border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-medium text-slate-900 dark:text-white">Skills</h2>
          <ul className="mt-4 space-y-3">
            {report.skills.map(s => (
              <li key={s.id} className="grid grid-cols-[minmax(0,12rem)_1fr_3rem] items-center gap-3 text-sm">
                <span className="truncate text-slate-700 dark:text-slate-300">{s.label}</span>
                <span className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="img" aria-label={`${s.pct}%`}>
                  <span className={`block h-full rounded-full ${s.pct >= 85 ? 'bg-emerald-500' : s.pct >= 60 ? 'bg-slate-700 dark:bg-slate-300' : 'bg-rose-500'}`} style={{ width: `${s.pct}%` }} />
                </span>
                <span className="tabular text-right text-slate-900 dark:text-white">{s.pct}%</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-6">
          <h2 className="font-medium text-slate-900 dark:text-white">The issues planted in this document</h2>
          {!practice && <p className="mt-1 text-sm text-slate-500">This was an assessment, so the model answers stay hidden. Practise the same mission to see them.</p>}
          <ul className="mt-3 space-y-3">{issues.map(c => <ClauseRow key={c.clauseId} c={c} practice={practice} fallbackText={fallbackText} />)}</ul>
          <h2 className="mt-8 font-medium text-slate-900 dark:text-white">Clauses that were fine</h2>
          <ul className="mt-3 space-y-3">{clean.map(c => <ClauseRow key={c.clauseId} c={c} practice={practice} fallbackText={fallbackText} />)}</ul>
        </section>

        <div className="mt-8 flex flex-wrap gap-3">
          <button onClick={onRetry} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-control bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-700 dark:bg-white dark:text-slate-900"><RotateCcw className="h-4 w-4" aria-hidden="true" />Try a new variant</button>
          <Link to="/practice" className="inline-flex min-h-[44px] items-center rounded-control border border-slate-200 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">Other missions</Link>
        </div>
      </div>
    </div>
  );
}

function ClauseRow({ c, practice, fallbackText }: { c: ClauseResult; practice: boolean; fallbackText: (c: ClauseResult, id: string | null) => string }) {
  const o = OUTCOME[c.outcome];
  const yours = c.yourAction ? ACTION_LABEL[c.yourAction] : 'Accepted (not decided)';
  return (
    <li className="rounded-card border border-slate-200 bg-white p-4 text-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-slate-900 dark:text-white">{c.number}. {c.heading}</span>
        {c.severity && <span className="text-xs capitalize text-slate-500">{c.severity}</span>}
        <span className={`ml-auto rounded-full px-2 py-0.5 text-xs ring-1 ${o.tone}`}>{o.label}</span>
        {c.possible > 0 && <span className="tabular text-xs text-slate-500">{c.earned}/{c.possible} pts</span>}
      </div>
      <p className="mt-2 text-slate-600 dark:text-slate-400">
        You: <span className="text-slate-900 dark:text-white">{yours}</span>{c.yourFallback ? `, proposing “${fallbackText(c, c.yourFallback)}”` : ''}{c.usedHint ? ' (with a hint)' : ''}
      </p>
      {practice && c.expected.length > 0 && (
        <p className="mt-1 text-slate-600 dark:text-slate-400">
          Playbook: <span className="text-slate-900 dark:text-white">{c.expected.map(a => ACTION_LABEL[a]).join(' or ')}</span>{c.bestFallback ? `; best wording “${fallbackText(c, c.bestFallback)}”` : ''}
        </p>
      )}
      {practice && c.why && <p className="mt-2 text-slate-700 dark:text-slate-300">{c.why}</p>}
    </li>
  );
}

import type { ReactNode } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { ExerciseKind, Grade } from '../../../functions/api/academy/_exercises';

export const KIND_LABEL: Record<ExerciseKind, string> = {
  order: 'Put in order',
  redflag: 'Spot the red flag',
  match: 'Match',
  leak: 'Run the numbers',
};

/** What every exercise kind gets from its container: a way to check an answer, and what was saved last time. */
export interface ExerciseKindProps<T> {
  ex: T;
  /** The learner's last saved answer, if any (shape depends on the kind). */
  saved: unknown;
  /** Grade an answer locally for instant feedback and save it when progress is tracked. Returns null if it could not be graded. */
  check: (answer: unknown) => Grade | null;
}

export function ExerciseFrame({ kind, title, prompt, required, completed, attempts, children }: {
  kind: ExerciseKind; title: string; prompt: string; required: boolean; completed: boolean; attempts: number; children: ReactNode;
}) {
  return (
    <section aria-label={`${KIND_LABEL[kind]}: ${title}`} className="rounded-card border border-slate-200 dark:border-slate-800 bg-slate-50 shadow-rest dark:bg-slate-900 p-5 sm:p-8">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <p className="text-xs text-slate-500">{KIND_LABEL[kind]}{required ? ' · needed to finish this lesson' : ' · practice'}</p>
        {completed && (
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> Done{attempts > 1 ? ` · ${attempts} tries` : ''}
          </p>
        )}
      </header>
      <h3 className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">{title}</h3>
      <p className="mt-2 text-slate-700 dark:text-slate-300 leading-relaxed max-w-[52rem]">{prompt}</p>
      <div className="mt-5">{children}</div>
    </section>
  );
}

/** Feedback line used under an exercise after a check. Announced to screen readers. */
export function Verdict({ passed, children }: { passed: boolean; children: ReactNode }) {
  return (
    <p role="status" className={`mt-4 text-sm font-medium ${passed ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-700 dark:text-slate-300'}`}>{children}</p>
  );
}

export const btnPrimary = 'min-h-[44px] px-5 rounded-control bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-medium text-sm transition-colors';
export const btnQuiet = 'min-h-[44px] px-4 rounded-control border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-medium transition-colors';

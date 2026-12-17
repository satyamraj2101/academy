import { ArrowRight, Check, Loader2 } from 'lucide-react';
import { ProgressRing } from './ProgressRing';

export interface ChecklistRow {
  key: string;
  label: string;
  /** For example "1 of 2 answered". */
  detail: string;
  /** 0 to 1. */
  fraction: number;
  done: boolean;
  /** Reading the notes is part of the ring but never blocks completing the lesson. */
  recommended?: boolean;
  actionLabel?: string;
  onAction?: () => void;
}

interface Props {
  percent: number;
  rows: ChecklistRow[];
  completed: boolean;
  /** Everything is done and only the final click is left. */
  ready: boolean;
  /** The final click is allowed now (the lesson has also had a little time spent on it). */
  canClick: boolean;
  /** Still working out what the student has done. */
  checking: boolean;
  onComplete: () => void;
  completing: boolean;
  /** The lesson after this one, when there is one. */
  next?: { title: string; onGo: () => void };
}

/**
 * "Finish this lesson": every piece the lesson asks for, how far along each is, and a button to the thing that is still open. It is
 * where a student sees why the next lesson has not opened yet.
 */
export function LessonChecklist({ percent, rows, completed, ready, canClick, checking, onComplete, completing, next }: Props) {
  const open = rows.filter(r => !r.done && !r.recommended).length;
  const heading = completed ? 'Lesson complete' : ready ? 'Everything is done' : open === 1 ? 'One thing left' : `${open || 'A few'} things left`;
  const sub = completed ? (next ? 'The next lesson is open.' : 'You have finished every lesson in this course.') : ready ? 'Mark the lesson complete to open the next one.' : 'Finish these to complete the lesson and open the next one.';
  return (
    <section id="lesson-progress" aria-labelledby="lesson-progress-h" className="scroll-mt-16 rounded-card border border-slate-200 bg-white p-5 shadow-rest dark:border-slate-800 dark:bg-slate-900 sm:p-8">
      <div className="flex items-center gap-4">
        <ProgressRing percent={percent} size={52} stroke={4} showValue label="Lesson progress" />
        <div className="min-w-0 flex-1">
          <h2 id="lesson-progress-h" className="text-base font-medium leading-snug text-slate-900 dark:text-white">{checking ? 'Checking your progress' : heading}</h2>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">{sub}</p>
        </div>
        {completed && next && (
          <button onClick={next.onGo} className="hidden h-11 shrink-0 items-center gap-1.5 rounded-control bg-indigo-600 px-4 text-sm font-medium text-white transition-colors hover:bg-indigo-700 sm:inline-flex">
            Next lesson <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      </div>

      {!completed && rows.length > 0 && (
        <ul className="mt-6 divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {rows.map(r => (
            <li key={r.key} className="flex items-center gap-4 py-3">
              <span aria-hidden="true" className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${r.done ? 'bg-emerald-500 text-white dark:bg-emerald-400 dark:text-slate-950' : 'border border-slate-300 dark:border-slate-600'}`}>
                {r.done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : r.fraction > 0 ? <span className="h-2 w-2 rounded-full bg-indigo-500 dark:bg-indigo-400" /> : null}
              </span>
              <div className="min-w-0 flex-1">
                <p className={`text-sm font-medium leading-snug ${r.done ? 'text-slate-500 dark:text-slate-400' : 'text-slate-900 dark:text-white'}`}>
                  {r.label}{r.recommended && !r.done ? <>{' '}<span className="ml-1 text-xs font-normal text-slate-500">recommended</span></> : null}
                </p>
                <p className="font-mono text-xs tabular-nums text-slate-500">{r.detail}</p>
              </div>
              {!r.done && r.onAction && (
                <button onClick={r.onAction} className="inline-flex h-10 shrink-0 items-center rounded-control border border-slate-200 px-3 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
                  {r.actionLabel || 'Go'}<span className="sr-only">: {r.label}</span>
                </button>
              )}
              {r.done && <span className="sr-only">Done</span>}
            </li>
          ))}
        </ul>
      )}

      {!completed && ready && (
        <div className="mt-6 flex justify-end">
          <button onClick={onComplete} disabled={completing || !canClick} className="inline-flex h-11 items-center gap-2 rounded-control bg-indigo-600 px-5 text-sm font-medium text-white transition-colors hover:bg-indigo-700 disabled:opacity-60">
            {completing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4" strokeWidth={2} aria-hidden="true" />}Mark lesson complete
          </button>
        </div>
      )}
      {completed && next && (
        <button onClick={next.onGo} className="mt-4 inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-control bg-indigo-600 px-4 text-sm font-medium text-white transition-colors hover:bg-indigo-700 sm:hidden">
          Next lesson: {next.title}<ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}

import { useState } from 'react';
import { CheckCircle2, History, Lightbulb, Sparkles, XCircle } from 'lucide-react';
import { AI_LABEL, askSoomy, canAskSoomy, hintButtonLabel, nextHintStage, visibleAtStage, type HintStage, type StudyAids } from '../../lib/studyAids';
import { recordAidEvent } from './useStudyAids';

/** Marks text as written by AI. Shown with every study aid. */
export function AiBadge({ className = '' }: { className?: string }) {
  return <span className={`inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400 ${className}`}><Sparkles className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />{AI_LABEL}</span>;
}

/**
 * "Why?" under a quiz answer. Renders nothing when no approved explanation exists. "Still confused? Ask Soomy" only shows where an Ask Soomy panel is on
 * screen to take the question (the lesson player); on a stand-alone quiz page it is left out.
 */
export function WhyExplanation({ aid, questionText, lessonId }: { aid?: { id: string; text: string; section?: string } | null; questionText: string; lessonId?: string }) {
  const [open, setOpen] = useState(false);
  if (!aid?.text) return null;
  return (
    <div className="mt-2">
      <button type="button" aria-expanded={open} onClick={() => { if (!open) recordAidEvent(lessonId || '', aid.id, 'why_open'); setOpen(!open); }}
        className="inline-flex min-h-[32px] items-center gap-1.5 text-sm font-medium text-link underline-offset-2 hover:underline focus-visible:outline-sky-400">
        <Lightbulb className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />{open ? 'Hide the explanation' : 'Why?'}
      </button>
      {open && (
        <div className="mt-2 rounded-control bg-slate-50 p-3 ring-1 ring-inset ring-slate-200 dark:bg-slate-800/60 dark:ring-slate-700">
          <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">{aid.text}</p>
          {aid.section && <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">From the lesson section "{aid.section}"</p>}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <AiBadge />
            {canAskSoomy() && (
              <button type="button" onClick={() => askSoomy({ question: questionText, lessonId, from: 'quiz-why' })} className="text-sm font-medium text-link underline-offset-2 hover:underline focus-visible:outline-sky-400">
                Still confused? Ask Soomy
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * "Need a hint?" on a video checkpoint: hint 1, then hint 2, then the answer, one tap each. The student still picks the option themselves.
 * Renders nothing when the checkpoint has no approved hint. `answerText` is the checkpoint's own right option, already in the player's data.
 */
export function CheckpointHint({ aids, sceneId, answerText, lessonId, onStage }: { aids: StudyAids; sceneId: string; answerText: string; lessonId: string; onStage?: (s: HintStage) => void }) {
  const hint = aids.hints[sceneId];
  const [stage, setStage] = useState<HintStage>(0);
  if (!hint) return null;
  const shown = visibleAtStage(hint, answerText, stage);
  const label = hintButtonLabel(stage);
  const go = () => {
    const n = nextHintStage(stage);
    setStage(n); onStage?.(n);
    recordAidEvent(lessonId, hint.id, n === 3 ? 'hint_answer' : 'hint_step', { step: n });
  };
  return (
    <div className="mt-3">
      {shown.steps.length > 0 && (
        <ol aria-live="polite" className="mb-2 space-y-1.5 rounded-control bg-sky-400/10 p-3 text-sm text-white/90 ring-1 ring-inset ring-sky-300/30">
          {shown.steps.map((t, i) => <li key={i}><span className="font-medium text-sky-200">Hint {i + 1}.</span> {t}</li>)}
          <li className="pt-1"><AiBadge className="!text-white/70" /></li>
        </ol>
      )}
      {shown.answer && <p aria-live="polite" className="mb-2 rounded-control bg-white/10 p-3 text-sm text-white">The answer is <b className="font-semibold">{shown.answer}</b>. Pick it above to carry on.</p>}
      {label && (
        <button type="button" onClick={go} className="inline-flex h-10 items-center gap-1.5 rounded-control px-3 text-sm text-white/80 ring-1 ring-inset ring-white/25 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-sky-400">
          <Lightbulb className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />{label}
        </button>
      )}
    </div>
  );
}

/** "Last time": the recap of the lesson the student finished most recently, at the start of the next one. Renders nothing when there is none. */
export function LastTimeCard({ aids }: { aids: StudyAids }) {
  const lt = aids.lastTime;
  if (!lt) return null;
  return (
    <aside aria-label="Last time" className="mb-5 rounded-card border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <h3 className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-white"><History className="h-4 w-4 text-slate-500" strokeWidth={1.75} aria-hidden="true" />Last time: {lt.title}</h3>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700 dark:text-slate-300">{lt.points.map((p, i) => <li key={i}>{p}</li>)}</ul>
      <AiBadge className="mt-2" />
    </aside>
  );
}

/** The end-of-lesson recap: three points and two quick recall questions (practice, never graded). Renders nothing when none is approved. */
export function LessonRecap({ aids, lessonId }: { aids: StudyAids; lessonId: string }) {
  const [picked, setPicked] = useState<Record<string, number>>({});
  if (!aids.recap && aids.recall.length === 0) return null;
  const pick = (id: string, choice: number, correct: boolean) => {
    if (picked[id] !== undefined) return;
    setPicked(p => ({ ...p, [id]: choice }));
    recordAidEvent(lessonId, id, 'recall_answer', { choice, correct });
  };
  return (
    <section id="lesson-recap" aria-label="Recap" className="mt-8 rounded-card border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <h3 className="text-base font-medium text-slate-900 dark:text-white">Recap</h3>
      {aids.recap && <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-slate-800 dark:text-slate-200">{aids.recap.map((p, i) => <li key={i}>{p}</li>)}</ol>}
      {aids.recall.length > 0 && (
        <div className="mt-5 space-y-5">
          <p className="text-sm font-medium text-slate-900 dark:text-white">Quick check <span className="font-normal text-slate-600 dark:text-slate-400">(just for practice, it is not graded)</span></p>
          {aids.recall.map((r, n) => {
            const choice = picked[r.id], done = choice !== undefined;
            return (
              <div key={r.id}>
                <p className="text-sm text-slate-900 dark:text-white">{n + 1}. {r.question}</p>
                <div className="mt-2 space-y-2" role="group" aria-label={`Options for question ${n + 1}`}>
                  {r.options.map((o, i) => {
                    const right = i === r.answer;
                    const tone = !done ? 'border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800' : right ? 'border-emerald-400 bg-emerald-50 dark:bg-emerald-400/10' : choice === i ? 'border-red-300 bg-red-50 dark:bg-red-400/10' : 'border-slate-200 opacity-60 dark:border-slate-800';
                    return (
                      <button key={i} type="button" disabled={done} onClick={() => pick(r.id, i, right)} className={`flex min-h-[44px] w-full items-center gap-2 rounded-control border px-3 py-2 text-left text-sm text-slate-900 dark:text-slate-100 ${tone}`}>
                        {done && right ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" /> : done && choice === i ? <XCircle className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" /> : <span className="h-4 w-4 shrink-0" aria-hidden="true" />}
                        <span>{o}</span>
                      </button>
                    );
                  })}
                </div>
                {done && <p aria-live="polite" className="mt-2 text-sm text-slate-700 dark:text-slate-300">{choice === r.answer ? 'Right. ' : 'Not quite. '}{r.why}</p>}
              </div>
            );
          })}
        </div>
      )}
      <AiBadge className="mt-4" />
    </section>
  );
}

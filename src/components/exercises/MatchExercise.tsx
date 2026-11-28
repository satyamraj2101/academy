import { useId, useMemo, useState } from 'react';
import { matchChoices, choiceLetter, type Exercise } from '../../../functions/api/academy/_exercises';
import { Verdict, btnPrimary, btnQuiet, type ExerciseKindProps } from './ExerciseFrame';

type Ex = Extract<Exercise, { kind: 'match' }>;

/** Pair every situation with an answer. Each situation is a radio group, so it works with a keyboard and a screen reader. */
export function MatchExercise({ ex, saved, check }: ExerciseKindProps<Ex>) {
  const uid = useId();
  const choices = useMemo(() => matchChoices(ex), [ex]);
  const [given, setGiven] = useState<Record<string, string>>(() => {
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
    const out: Record<string, string> = {};
    for (const p of ex.pairs) { const v = (saved as Record<string, unknown>)[p.id]; if (typeof v === 'string' && choices.some(c => c.toLowerCase() === v.toLowerCase())) out[p.id] = v; }
    return out;
  });
  const [correct, setCorrect] = useState<Record<string, boolean> | null>(null);
  const [passed, setPassed] = useState(false);

  const pick = (pairId: string, choice: string) => { setGiven(g => ({ ...g, [pairId]: choice })); setCorrect(null); setPassed(false); };
  const onCheck = () => {
    const g = check(given);
    if (g) { setCorrect(g.detail.correct as Record<string, boolean>); setPassed(g.passed); }
  };
  const answered = ex.pairs.filter(p => given[p.id]).length;

  return (
    <>
      <div className="space-y-4">
        {ex.pairs.map((p, n) => {
          const state = correct ? (correct[p.id] ? 'ok' : 'bad') : null;
          return (
            <fieldset key={p.id} className={`rounded-control border bg-white dark:bg-slate-950 p-3 md:p-4 ${state === 'ok' ? 'border-emerald-600' : state === 'bad' ? 'border-rose-500' : 'border-slate-200 dark:border-slate-700'}`}>
              <legend className="px-1 text-sm font-medium text-slate-900 dark:text-white"><span className="font-mono text-xs text-slate-500 mr-2">{n + 1}</span>{p.situation}</legend>
              <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label={p.situation}>
                {choices.map((c, ci) => {
                  const on = (given[p.id] || '').toLowerCase() === c.toLowerCase();
                  return (
                    <label key={c} className={`relative min-h-[44px] inline-flex items-center px-3 rounded-control border text-sm cursor-pointer transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-indigo-600 ${on ? 'border-indigo-600 bg-indigo-50 dark:border-indigo-400 dark:bg-indigo-400/20 text-indigo-900 dark:text-white font-medium ring-1 ring-indigo-600 dark:ring-indigo-400' : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900'}`}>
                      <input type="radio" name={`${uid}-${p.id}`} value={c} checked={on} onChange={() => pick(p.id, c)} className="sr-only" />
                      <span aria-hidden="true" className={`mr-2.5 inline-flex h-6 w-6 items-center justify-center rounded-md font-mono text-xs ${on ? 'bg-indigo-600 text-white dark:bg-indigo-400 dark:text-slate-950' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{choiceLetter(ci)}</span>
                      {c}
                    </label>
                  );
                })}
              </div>
              {state === 'ok' && p.why && <p className="mt-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{p.why}</p>}
              {state === 'bad' && <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">Not quite. Think about it again.</p>}
            </fieldset>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={onCheck} disabled={answered === 0} className={btnPrimary}>Check matches</button>
        {correct && !passed && <button type="button" onClick={() => { setGiven({}); setCorrect(null); }} className={btnQuiet}>Start again</button>}
        <span className="text-xs text-slate-500">{answered} of {ex.pairs.length} answered</span>
      </div>

      {correct && (
        <Verdict passed={passed}>
          {passed ? 'Every match is right.' : `${Object.values(correct).filter(Boolean).length} of ${ex.pairs.length} are right. Change the others and check again.`}
        </Verdict>
      )}
      {passed && ex.explanation && <p className="mt-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed max-w-[65ch]">{ex.explanation}</p>}
    </>
  );
}

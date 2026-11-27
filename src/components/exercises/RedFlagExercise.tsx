import { useMemo, useState } from 'react';
import { parseRedFlag, type Exercise } from '../../../functions/api/academy/_exercises';
import { Verdict, btnPrimary, btnQuiet, type ExerciseKindProps } from './ExerciseFrame';

type Ex = Extract<Exercise, { kind: 'redflag' }>;
interface Result { found: string[]; wrong: string[]; missed: string[]; passed: boolean }

/** Tap the phrases in the clause that are a problem. Everything tappable is a button, so keyboard and screen readers work. */
export function RedFlagExercise({ ex, saved, check }: ExerciseKindProps<Ex>) {
  const { parts, chunks } = useMemo(() => parseRedFlag(ex.source), [ex.source]);
  const ids = useMemo(() => chunks.map(c => c.id), [chunks]);
  const [picked, setPicked] = useState<string[]>(() => (Array.isArray(saved) ? (saved as unknown[]).filter((x): x is string => typeof x === 'string' && ids.includes(x)) : []));
  const [result, setResult] = useState<Result | null>(null);

  const toggle = (id: string) => { setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id])); setResult(null); };
  const onCheck = () => {
    const g = check(picked);
    if (g) setResult({ found: g.detail.found as string[], wrong: g.detail.wrong as string[], missed: g.detail.missed as string[], passed: g.passed });
  };
  const reset = () => { setPicked([]); setResult(null); };

  // After a check, right flags turn green and flags on fair wording turn red. Missed problems stay hidden: the learner finds them.
  const tone = (id: string) => {
    if (result) {
      if (result.found.includes(id)) return 'bg-emerald-100 dark:bg-emerald-950 text-emerald-900 dark:text-emerald-200 ring-1 ring-emerald-600';
      if (result.wrong.includes(id)) return 'bg-rose-100 dark:bg-rose-950 text-rose-900 dark:text-rose-200 ring-1 ring-rose-500 line-through decoration-rose-500';
    }
    return picked.includes(id) ? 'bg-indigo-100 dark:bg-indigo-950 text-indigo-900 dark:text-indigo-200 ring-1 ring-indigo-600' : 'bg-white dark:bg-slate-950 ring-1 ring-slate-300 dark:ring-slate-700 hover:ring-slate-500';
  };

  return (
    <>
      <p className="text-xs text-slate-500 mb-2">Tap a phrase to flag it. Tap again to take the flag off.</p>
      <blockquote className="rounded-control border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-4 md:p-5 text-[15px] leading-9 text-slate-800 dark:text-slate-200">
        {parts.map((p, i) => p.type === 'text'
          ? <span key={i}>{p.text}</span>
          : (
            <button
              key={i} type="button" aria-pressed={picked.includes(p.chunk.id)} onClick={() => toggle(p.chunk.id)}
              className={`mx-0.5 px-1.5 py-0.5 rounded text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600 ${tone(p.chunk.id)}`}
            >{p.chunk.text}</button>
          ))}
      </blockquote>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={onCheck} className={btnPrimary}>Check my flags</button>
        {(picked.length > 0 || result) && <button type="button" onClick={reset} className={btnQuiet}>Start again</button>}
        <span className="text-xs text-slate-500">{picked.length} flagged</span>
      </div>

      {result && (
        <>
          <Verdict passed={result.passed}>
            {result.passed ? 'You found every problem and left the fair wording alone.'
              : `${result.found.length} problem${result.found.length === 1 ? '' : 's'} found${result.missed.length ? `, ${result.missed.length} still hidden` : ''}${result.wrong.length ? `, ${result.wrong.length} flag${result.wrong.length === 1 ? '' : 's'} on fair wording` : ''}. Adjust and check again.`}
          </Verdict>
          {result.passed && (
            <div className="mt-3 space-y-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed max-w-[65ch]">
              <ul className="space-y-1.5">
                {chunks.filter(c => c.why).map(c => (
                  <li key={c.id}><span className="font-medium text-slate-900 dark:text-white">&ldquo;{c.text}&rdquo;</span> {c.risky ? 'is a problem: ' : 'is fine: '}{c.why}</li>
                ))}
              </ul>
              {ex.explanation && <p>{ex.explanation}</p>}
            </div>
          )}
        </>
      )}
    </>
  );
}

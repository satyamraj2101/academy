import { useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, GripVertical } from 'lucide-react';
import { shuffled, type Exercise } from '../../../functions/api/academy/_exercises';
import { Verdict, btnPrimary, btnQuiet, type ExerciseKindProps } from './ExerciseFrame';

type Ex = Extract<Exercise, { kind: 'order' }>;

const isPermutation = (a: unknown, want: string[]): a is string[] => Array.isArray(a) && a.length === want.length && new Set(a).size === want.length && a.every(x => want.includes(x as string));

/** Put the steps in order: drag the grip (mouse or touch), use the arrow buttons, or the up and down keys on the grip. */
export function OrderExercise({ ex, saved, check }: ExerciseKindProps<Ex>) {
  const ids = useMemo(() => ex.items.map(i => i.id), [ex.items]);
  const byId = useMemo(() => new Map(ex.items.map(i => [i.id, i])), [ex.items]);
  const [order, setOrder] = useState<string[]>(() => (isPermutation(saved, ids) ? saved : shuffled(ids, ex.exerciseId)));
  const [correct, setCorrect] = useState<boolean[] | null>(null);
  const [passed, setPassed] = useState(false);
  const [live, setLive] = useState('');
  const [dragging, setDragging] = useState<string | null>(null);
  const rows = useRef(new Map<string, HTMLLIElement>());

  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length || from === to) return;
    const next = order.slice();
    const [id] = next.splice(from, 1);
    next.splice(to, 0, id);
    setOrder(next); setCorrect(null); setPassed(false);
    setLive(`${byId.get(id)?.text ?? 'Step'} is now number ${to + 1} of ${next.length}`);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragging) return;
    const from = order.indexOf(dragging);
    for (let i = 0; i < order.length; i++) {
      const r = rows.current.get(order[i])?.getBoundingClientRect();
      if (r && e.clientY >= r.top && e.clientY <= r.bottom) { if (i !== from) move(from, i); break; }
    }
  };

  const onCheck = () => {
    const g = check(order);
    if (!g) return;
    setCorrect(g.detail.correct as boolean[]); setPassed(g.passed);
  };

  const revealed = () => { setOrder(ids); setCorrect(null); setPassed(false); setLive('The correct order is shown.'); };

  return (
    <>
      <ol className="space-y-2" onPointerMove={onPointerMove} onPointerUp={() => setDragging(null)} onPointerCancel={() => setDragging(null)}>
        {order.map((id, n) => {
          const item = byId.get(id)!;
          const state = correct ? (correct[n] ? 'ok' : 'bad') : null;
          return (
            <li
              key={id}
              ref={el => { if (el) rows.current.set(id, el); else rows.current.delete(id); }}
              className={`flex items-center gap-2 rounded-control border bg-white dark:bg-slate-950 px-2 py-1.5 ${dragging === id ? 'border-indigo-600 shadow-raised' : state === 'ok' ? 'border-emerald-600' : state === 'bad' ? 'border-rose-500' : 'border-slate-200 dark:border-slate-700'}`}
            >
              <button
                type="button"
                aria-label={`Reorder: ${item.text}. Drag, or use the up and down arrow keys.`}
                onPointerDown={e => { (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); setDragging(id); }}
                onKeyDown={e => { if (e.key === 'ArrowUp') { e.preventDefault(); move(n, n - 1); } else if (e.key === 'ArrowDown') { e.preventDefault(); move(n, n + 1); } }}
                className="min-h-[44px] min-w-[36px] inline-flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-grab active:cursor-grabbing touch-none rounded-control focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
              >
                <GripVertical className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="w-6 shrink-0 text-center font-mono text-xs text-slate-500" aria-hidden="true">{n + 1}</span>
              <span className="flex-1 min-w-0 text-sm text-slate-800 dark:text-slate-200">{item.text}</span>
              <span className="flex shrink-0">
                <button type="button" onClick={() => move(n, n - 1)} disabled={n === 0} aria-label={`Move up: ${item.text}`} className="min-h-[44px] min-w-[36px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white disabled:opacity-30"><ChevronUp className="w-4 h-4" aria-hidden="true" /></button>
                <button type="button" onClick={() => move(n, n + 1)} disabled={n === order.length - 1} aria-label={`Move down: ${item.text}`} className="min-h-[44px] min-w-[36px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white disabled:opacity-30"><ChevronDown className="w-4 h-4" aria-hidden="true" /></button>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="sr-only" aria-live="polite">{live}</p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={onCheck} className={btnPrimary}>Check order</button>
        {correct && !passed && <button type="button" onClick={revealed} className={btnQuiet}>Show me the order</button>}
      </div>

      {correct && (
        <Verdict passed={passed}>
          {passed ? 'That is the right order.' : `${correct.filter(Boolean).length} of ${correct.length} steps are in the right place. Move the others and check again.`}
        </Verdict>
      )}
      {passed && (
        <div className="mt-3 space-y-3 text-sm text-slate-700 dark:text-slate-300 leading-relaxed max-w-[65ch]">
          {ex.items.some(i => i.why) && (
            <ol className="space-y-1.5 list-decimal pl-5">
              {ex.items.map(i => <li key={i.id}><span className="font-medium text-slate-900 dark:text-white">{i.text}.</span> {i.why}</li>)}
            </ol>
          )}
          {ex.explanation && <p>{ex.explanation}</p>}
        </div>
      )}
    </>
  );
}

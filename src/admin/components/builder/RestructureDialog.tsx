import { useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { MAX_MERGE, MAX_PARTS } from '../../../../functions/api/admin/academy/_restructure';

export interface Choice { id: string; title: string; group: string }
export interface SplitItem { label: string; kind: string }

const btn = 'min-h-[40px] inline-flex items-center gap-1.5 px-4 rounded-lg text-sm font-medium disabled:opacity-50';
const input = 'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-indigo-600';

function Shell({ title, onClose, children, footer }: { title: string; onClose: () => void; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[70] bg-slate-900/50 flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label={title} onKeyDown={e => e.key === 'Escape' && onClose()}>
      <div className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-xl bg-white shadow-xl">
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"><X className="w-4 h-4" aria-hidden /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 text-sm text-slate-800">{children}</div>
        <div className="flex flex-wrap justify-end gap-2 px-4 py-3 border-t border-slate-200">{footer}</div>
      </div>
    </div>
  );
}

/** Merge: tick the lessons that join this one. */
export function MergeDialog({ target, others, note, busy, onClose, onMerge }: { target: Choice; others: Choice[]; note: string; busy?: boolean; onClose: () => void; onMerge: (ids: string[], title: string) => void }) {
  const [ids, setIds] = useState<string[]>([]);
  const [title, setTitle] = useState(target.title);
  return (
    <Shell title={`Merge lessons into "${target.title}"`} onClose={onClose} footer={<>
      <button type="button" className={`${btn} text-slate-700 hover:bg-slate-100`} onClick={onClose}>Cancel</button>
      <button type="button" className={`${btn} bg-indigo-600 text-white`} disabled={busy || !ids.length || !title.trim()} onClick={() => onMerge(ids, title.trim())}>
        {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Merge {ids.length + 1} lessons
      </button>
    </>}>
      <p className="text-xs text-slate-500">{note}</p>
      <label className="block"><span className="text-xs font-medium text-slate-600">Title of the merged lesson</span><input className={input} value={title} onChange={e => setTitle(e.target.value)} /></label>
      <fieldset>
        <legend className="text-xs font-medium text-slate-600">Lessons to merge in</legend>
        <ul className="mt-1 divide-y divide-slate-100 rounded-lg border border-slate-200">
          {others.map(o => (
            <li key={o.id}><label className="flex items-start gap-2 px-3 py-2 cursor-pointer">
              <input type="checkbox" className="mt-1" checked={ids.includes(o.id)} disabled={!ids.includes(o.id) && ids.length >= MAX_MERGE - 1} onChange={e => setIds(x => (e.target.checked ? [...x, o.id] : x.filter(i => i !== o.id)))} />
              <span>{o.title}<span className="block text-xs text-slate-500">{o.group}</span></span>
            </label></li>
          ))}
        </ul>
      </fieldset>
    </Shell>
  );
}

/** Split: name the new lessons, then say where each part goes. */
export function SplitDialog({ title, items, note, busy, onClose, onSplit }: { title: string; items: SplitItem[]; note: string; busy?: boolean; onClose: () => void; onSplit: (titles: string[], assign: number[]) => void }) {
  const [titles, setTitles] = useState<string[]>([`${title} (part 2)`]);
  const [assign, setAssign] = useState<number[]>(() => items.map(() => 0));
  const setCount = (n: number) => {
    setTitles(t => Array.from({ length: n - 1 }, (_, i) => t[i] ?? `${title} (part ${i + 2})`));
    setAssign(a => a.map(x => (x < n ? x : 0)));
  };
  return (
    <Shell title={`Split "${title}"`} onClose={onClose} footer={<>
      <button type="button" className={`${btn} text-slate-700 hover:bg-slate-100`} onClick={onClose}>Cancel</button>
      <button type="button" className={`${btn} bg-indigo-600 text-white`} disabled={busy || titles.some(t => !t.trim()) || !assign.some(x => x > 0)} onClick={() => onSplit(titles.map(t => t.trim()), assign)}>
        {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Split into {titles.length + 1} lessons
      </button>
    </>}>
      <p className="text-xs text-slate-500">{note}</p>
      <label className="block"><span className="text-xs font-medium text-slate-600">Number of lessons</span>
        <select className={input} value={titles.length + 1} onChange={e => setCount(Number(e.target.value))}>{Array.from({ length: MAX_PARTS - 1 }, (_, i) => <option key={i} value={i + 2}>{i + 2}</option>)}</select>
      </label>
      {titles.map((t, i) => (
        <label key={i} className="block"><span className="text-xs font-medium text-slate-600">Title of lesson {i + 2}</span><input className={input} value={t} onChange={e => setTitles(x => x.map((v, j) => (j === i ? e.target.value : v)))} /></label>
      ))}
      <fieldset>
        <legend className="text-xs font-medium text-slate-600">Where each part goes (lesson 1 is "{title}")</legend>
        {items.length === 0 && <p className="mt-1 text-xs text-slate-500">This lesson has nothing to divide yet.</p>}
        <ul className="mt-1 divide-y divide-slate-100 rounded-lg border border-slate-200">
          {items.map((it, i) => (
            <li key={i} className="flex items-center gap-2 px-3 py-2">
              <span className="flex-1 min-w-0"><span className="block truncate">{it.label}</span><span className="block text-xs text-slate-500">{it.kind}</span></span>
              <select aria-label={`Where "${it.label}" goes`} className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2 text-sm" value={assign[i]} onChange={e => setAssign(a => a.map((v, j) => (j === i ? Number(e.target.value) : v)))}>
                {Array.from({ length: titles.length + 1 }, (_, n) => <option key={n} value={n}>Lesson {n + 1}</option>)}
              </select>
            </li>
          ))}
        </ul>
      </fieldset>
    </Shell>
  );
}

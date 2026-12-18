import { useMemo } from 'react';
import { CARD } from '../discovery/ui';
import { DataTable, type Column } from './DataTable';
import type { Engine } from './engineApi';
import { JobsManager } from './JobsManager';

const num = (n: number) => n.toLocaleString('en-US');

/** The queue and the jobs: what is running and waiting, the queue manager (every job, with actions), and use over the last 14 days. */
export function QueueTab({ e }: { e: Engine }) {
  const days = useMemo(() => { const m = new Map<string, number>(); for (const u of e.usage) m.set(u.day, (m.get(u.day) || 0) + u.calls); return [...m.entries()].sort(); }, [e.usage]);
  const max = Math.max(1, ...days.map(d => d[1]));
  const byAccount = useMemo(() => { const m = new Map<string, { name: string; calls: number; tokens: number }>(); for (const u of e.usage) { const k = `${u.provider}${u.slot && u.slot > 1 ? ` ${u.slot}` : ''}`; const c = m.get(k) || { name: k, calls: 0, tokens: 0 }; c.calls += u.calls; c.tokens += u.tokens; m.set(k, c); } return [...m.values()]; }, [e.usage]);
  const useCols: Column<typeof byAccount[number]>[] = [
    { id: 'n', header: 'Account', sort: r => r.name, render: r => <span className="text-slate-900">{r.name}</span> },
    { id: 'c', header: 'Requests', align: 'right', sort: r => r.calls, render: r => num(r.calls) },
    { id: 't', header: 'Tokens', align: 'right', sort: r => r.tokens, render: r => num(r.tokens) },
  ];

  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {([['Running now', e.queue.running], ['Waiting', e.queue.waiting], ['Scripts waiting', e.capacity.waitingScripts]] as const).map(([k, v]) => (
          <div key={k} className={CARD}><dt className="text-xs text-slate-500">{k}</dt><dd className="mt-1 text-2xl font-medium text-slate-900 tabular-nums">{v}</dd></div>
        ))}
      </dl>

      <JobsManager />

      <section className={`${CARD} space-y-3`} aria-labelledby="eng-use">
        <div><h2 id="eng-use" className="text-base font-medium text-slate-900">Use, last 14 days</h2><p className="text-xs text-slate-500">Requests sent to the providers by the workers. History starts from the day this page was added.</p></div>
        {!days.length ? <p className="text-sm text-slate-500">No use recorded yet.</p> : (
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_24rem] gap-5 items-start">
            <div className="flex items-end gap-1.5 h-36" role="img" aria-label={`Requests per day, most ${max}`}>
              {days.map(([d, n]) => <div key={d} className="flex-1 min-w-0 flex flex-col items-center justify-end h-full" title={`${d}: ${n} requests`}><div className="w-full rounded-t bg-indigo-500" style={{ height: `${Math.max(3, (n / max) * 100)}%` }} /><span className="mt-1 text-[10px] text-slate-400 tabular-nums">{d.slice(8)}</span></div>)}
            </div>
            <DataTable caption="Use by account" columns={useCols} rows={byAccount} rowKey={r => r.name} initialSort={{ id: 'c', dir: 'desc' }} filterText={r => r.name} />
          </div>
        )}
      </section>
    </div>
  );
}

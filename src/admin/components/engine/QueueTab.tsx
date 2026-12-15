import { useMemo } from 'react';
import { CARD, Chip } from '../discovery/ui';
import { DataTable, type Column } from './DataTable';
import type { Engine, EngineJob } from './engineApi';
import { ago, JOB_NAME, took } from './engineView';

const STATUS_TONE: Record<string, 'green' | 'amber' | 'red' | 'slate'> = { done: 'green', running: 'amber', queued: 'slate', failed: 'red', cancelled: 'slate' };
const num = (n: number) => n.toLocaleString('en-US');

/** The queue and the jobs: what is running and waiting, every recent job in a table, and use over the last 14 days. */
export function QueueTab({ e }: { e: Engine }) {
  const failed = e.jobs.filter(j => j.status === 'failed').length;
  const cols: Column<EngineJob>[] = [
    { id: 'type', header: 'Job', sort: j => JOB_NAME[j.type] || j.type, render: j => <span className="font-medium text-slate-900">{JOB_NAME[j.type] || j.type}</span> },
    { id: 'status', header: 'Status', sort: j => j.status, render: j => <Chip tone={STATUS_TONE[j.status] || 'slate'}>{j.status}</Chip> },
    { id: 'when', header: 'Asked', sort: j => j.created_at, render: j => <span className="text-xs text-slate-600 tabular-nums">{ago(j.created_at)}</span> },
    { id: 'took', header: 'Took', align: 'right', sort: j => (j.started_at && j.finished_at ? new Date(j.finished_at).getTime() - new Date(j.started_at).getTime() : null), render: j => <span className="text-xs text-slate-600">{took(j) ? `took ${took(j)}` : '—'}</span> },
    { id: 'step', header: 'Now doing', render: j => ((j.status === 'running' || j.status === 'queued') && j.progress?.step ? <span className="text-xs text-slate-700">{j.progress.step}</span> : <span className="text-xs text-slate-400">—</span>) },
    { id: 'tries', header: 'Tries', align: 'right', sort: j => j.attempts, render: j => <span className="text-xs">{j.attempts}</span> },
    { id: 'err', header: 'What went wrong', className: 'min-w-[14rem]', render: j => (j.error ? <span className="text-xs text-rose-700 break-words">{j.error}</span> : <span className="text-xs text-slate-400">—</span>) },
  ];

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
      <dl className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {([['Running now', e.queue.running], ['Waiting', e.queue.waiting], ['Scripts waiting', e.capacity.waitingScripts], ['Failed, of the last jobs', failed]] as const).map(([k, v]) => (
          <div key={k} className={CARD}><dt className="text-xs text-slate-500">{k}</dt><dd className="mt-1 text-2xl font-medium text-slate-900 tabular-nums">{v}</dd></div>
        ))}
      </dl>

      <section className={`${CARD} space-y-3`} aria-labelledby="eng-jobs">
        <div><h2 id="eng-jobs" className="text-base font-medium text-slate-900">Recent jobs</h2><p className="text-xs text-slate-500">Everything the workers were asked to do, newest first.</p></div>
        <DataTable caption="Recent jobs" columns={cols} rows={e.jobs} rowKey={j => j.id} empty="No jobs yet." filterText={j => `${JOB_NAME[j.type] || j.type} ${j.status} ${j.error || ''} ${j.progress?.step || ''}`} initialSort={{ id: 'when', dir: 'desc' }} />
      </section>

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

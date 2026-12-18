import { useMemo, useState } from 'react';
import { Chip, CARD, Field, INPUT } from '../discovery/ui';
import { DataTable, type Column } from './DataTable';
import { GPUS_PER_VIDEO, LESSON, MODAL_GPU_LIMIT, PROVIDER_INFO, RENDER, planBatch, type Engine } from './engineApi';
import { clock, modelRows, routeRows, type ModelRow, type RouteRow } from './engineView';

const num = (n: number | null) => (n == null ? '—' : n.toLocaleString('en-US'));
/** A limit of 0 means the provider has none that we know of. */
const lim = (n: number | null) => (n ? n.toLocaleString('en-US') : '—');

/** What the team can make today (scripts and videos), which model does which task, and each model's limits, all as tables. */
export function CapacityTab({ e }: { e: Engine }) {
  const cap = e.capacity;
  const [lessons, setLessons] = useState(16);
  const plan = planBatch(lessons, cap.scripts.freeLessonsPerDay, cap.render);
  const models = useMemo(() => modelRows(e), [e]);
  const routes = useMemo(() => routeRows(e), [e]);

  const perAccount = cap.scripts.perAccount.map(c => ({ id: `${c.provider}${c.slot}`, label: e.accounts.find(a => a.provider === c.provider && a.slot === c.slot)?.label || `${PROVIDER_INFO[c.provider].name} ${c.slot}`, provider: PROVIDER_INFO[c.provider].name, perDay: c.lessonsPerDay, limitedBy: c.limitedBy }));
  const accountCols: Column<typeof perAccount[number]>[] = [
    { id: 'a', header: 'Account', sort: r => r.label.toLowerCase(), render: r => <span className="text-slate-900">{r.label}</span> },
    { id: 'p', header: 'Provider', sort: r => r.provider, render: r => r.provider },
    { id: 'n', header: 'Scripts a day', align: 'right', sort: r => (Number.isFinite(r.perDay) ? r.perDay : 1e9), render: r => (Number.isFinite(r.perDay) ? r.perDay : 'your budget') },
    { id: 'l', header: 'Limited by', render: r => <span className="text-slate-600">{r.limitedBy}</span> },
  ];

  const modelCols: Column<ModelRow>[] = [
    { id: 'm', header: 'Model', sort: r => r.model, render: r => <span className="font-medium text-slate-900">{r.model}</span> },
    { id: 'a', header: 'Account', sort: r => `${r.providerName} ${r.slot}`, render: r => `${r.providerName}${r.slot > 1 ? ` ${r.slot}` : ''}` },
    { id: 's', header: 'Status', sort: r => (r.off ? 'z' : r.ok === false ? 'a' : r.ok ? 'b' : 'c'), render: r => r.off ? <Chip>Switched off</Chip> : r.ok === false ? <span title={r.error}><Chip tone="red">Failed</Chip></span> : r.cooldownUntil ? <Chip tone="amber">Waiting until {clock(r.cooldownUntil)}</Chip> : r.ok ? <Chip tone="green">Works{r.ms ? `, ${r.ms} ms` : ''}</Chip> : <Chip>Not tested</Chip> },
    { id: 'rpm', header: 'Per minute', align: 'right', sort: r => r.rpm, render: r => lim(r.rpm) },
    { id: 'rpd', header: 'Per day', align: 'right', sort: r => r.rpd, render: r => lim(r.rpd) },
    { id: 'tpm', header: 'Tokens a minute', align: 'right', sort: r => r.tpm, render: r => lim(r.tpm) },
    { id: 'tpd', header: 'Tokens a day', align: 'right', sort: r => r.tpd, render: r => lim(r.tpd) },
    { id: 'c', header: 'Calls today', align: 'right', sort: r => r.callsToday, render: r => num(r.callsToday) },
    { id: 'r', header: 'Used for', render: r => <span className="text-xs text-slate-600">{r.roles.join(', ') || '—'}</span> },
    { id: 'e', header: 'Last error', render: r => (r.error ? <span className="text-xs text-rose-700">{r.error}</span> : <span className="text-xs text-slate-400">—</span>) },
  ];

  const routeCols: Column<RouteRow>[] = [
    { id: 't', header: 'Task', sort: r => r.roleName, render: r => <span className="font-medium text-slate-900">{r.roleName}</span> },
    { id: 'n', header: 'Tried', align: 'right', sort: r => r.step, render: r => `${r.step}${r.step === 1 ? 'st' : r.step === 2 ? 'nd' : r.step === 3 ? 'rd' : 'th'}` },
    { id: 'm', header: 'Model', sort: r => r.model, render: r => r.model },
    { id: 'a', header: 'Account', sort: r => r.account, render: r => r.account || '—' },
    { id: 's', header: 'Status', render: r => (r.off ? <Chip>Switched off</Chip> : r.ok === false ? <Chip tone="red">Failed</Chip> : r.cooling ? <Chip tone="amber">Waiting</Chip> : r.ok ? <Chip tone="green">Works</Chip> : <Chip>Not tested</Chip>) },
  ];

  return (
    <div className="space-y-5">
      <section className={`${CARD} space-y-3`} aria-labelledby="eng-cap">
        <div>
          <h2 id="eng-cap" className="text-base font-medium text-slate-900">What we can make</h2>
          <p className="text-xs text-slate-500">A lesson script takes about {LESSON.calls} requests. A video takes about {RENDER.minutes} minutes and ${RENDER.usd} of Modal credit, and {RENDER.parallelPerWorkspace} can build at once in each workspace (a video uses {GPUS_PER_VIDEO} of the {MODAL_GPU_LIMIT} GPUs Modal allows a workspace; a second video waits its turn).</p>
        </div>
        {cap.waitingScripts > 0 && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950" role="status">
            {cap.waitingScripts} lesson script{cap.waitingScripts === 1 ? ' is' : 's are'} waiting. {cap.leftToday} can still be written today.{' '}
            {cap.daysToClear === null ? 'No free account can write scripts, so they will not start.' : cap.daysToClear === 0 ? 'They all fit in what is left of today.' : `At this pace the queue clears in about ${cap.daysToClear + 1} days. More accounts shorten it.`}
          </p>
        )}
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_22rem] gap-5 items-start">
          <DataTable caption="Scripts a day by account" columns={accountCols} rows={perAccount} rowKey={r => r.id} empty="No accounts are listed." filterText={r => `${r.label} ${r.provider}`} />
          <div className="space-y-2 rounded-lg border border-slate-200 p-3">
            <Field label="Plan a batch" help="How many lessons do you want ready?" htmlFor="eng-n"><input id="eng-n" type="number" min={1} max={500} className={INPUT} value={lessons} onChange={ev => setLessons(Math.max(1, Math.min(500, Number(ev.target.value) || 1)))} /></Field>
            <p className="text-sm text-slate-700 tabular-nums" aria-live="polite">
              {plan.scriptDays === null ? 'No free account can write scripts.' : `Scripts: about ${plan.requests.toLocaleString('en-US')} requests, ${plan.scriptDays} day${plan.scriptDays === 1 ? '' : 's'}${plan.resets ? ` (it crosses ${plan.resets} daily limit reset${plan.resets === 1 ? '' : 's'}; the queue waits at each limit and carries on by itself)` : ''}.`} {plan.renderHours === null ? 'No worker is set up for video.' : `Videos: about ${plan.renderHours} hours.`} Modal credit: about ${plan.renderUsd.toFixed(2)}.
            </p>
            <p className="text-xs text-slate-500">Every extra Gemini project adds about {Math.floor(PROVIDER_INFO.gemini.callsPerDay / LESSON.calls)} scripts a day. Every extra Modal workspace adds {RENDER.parallelPerWorkspace} video at once, its own {MODAL_GPU_LIMIT} GPUs and its own credit.</p>
          </div>
        </div>
      </section>

      <section className={`${CARD} space-y-3`} aria-labelledby="eng-models">
        <div><h2 id="eng-models" className="text-base font-medium text-slate-900">Models and limits</h2><p className="text-xs text-slate-500">Every model the workers can use, from the last check: whether it works, its limits, and what it did today.</p></div>
        {!e.snapshot ? <p className="text-sm text-slate-500">No worker has reported yet. Press "Check everything".</p> : <DataTable caption="Models and limits" columns={modelCols} rows={models} rowKey={r => r.key} empty="The worker reported no models." filterText={r => `${r.model} ${r.providerName} ${r.roles.join(' ')} ${r.error}`} initialSort={{ id: 'a', dir: 'asc' }} />}
      </section>

      <section className={`${CARD} space-y-3`} aria-labelledby="eng-routes">
        <div><h2 id="eng-routes" className="text-base font-medium text-slate-900">Who does what</h2><p className="text-xs text-slate-500">For each task, the accounts are tried in this order. When one is out of quota or fails, the next takes over.</p></div>
        {!e.snapshot ? <p className="text-sm text-slate-500">No worker has reported yet.</p> : <DataTable caption="Task order" columns={routeCols} rows={routes} rowKey={r => `${r.role}-${r.step}`} empty="No routes were reported." filterText={r => `${r.roleName} ${r.model} ${r.account}`} />}
      </section>
    </div>
  );
}

import { AlertTriangle, CheckCircle2, Info, PauseCircle, PlayCircle } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { toast } from '../../../lib/toast';
import { BTN_PRIMARY, BTN_QUIET, CARD, Chip } from '../discovery/ui';
import { errorText, type Engine } from './engineApi';
import type { FailuresData } from './FailuresPanel';
import { attention, type Tab } from './engineView';

const LEVEL = { error: { Icon: AlertTriangle, tone: 'text-rose-700', label: 'Needs you' }, warn: { Icon: AlertTriangle, tone: 'text-amber-700', label: 'Look at this' }, info: { Icon: Info, tone: 'text-slate-500', label: 'For your information' } } as const;
const post = (body: unknown) => adminFetch('/academy/failures', { method: 'POST', body: JSON.stringify(body) });

/** One screen: is the engine running, what can it make, what does it cost, and what needs a person. */
export function OverviewTab({ e, failures, reloadFailures, go }: { e: Engine; failures: FailuresData | null; reloadFailures: () => Promise<void>; go: (t: Tab) => void }) {
  const cap = e.capacity;
  const paused = !!failures?.paused.all;
  const items = attention(e, failures);
  const b = e.spend.budget;
  const act = async (f: () => Promise<unknown>, ok: string) => { try { await f(); toast.success(ok); await reloadFailures(); } catch (x) { toast.error(errorText(x)); } };

  const stat = (k: string, v: React.ReactNode, note: React.ReactNode, action?: React.ReactNode) => (
    <div key={k} className={`${CARD} flex flex-col`}><dt className="text-xs text-slate-500">{k}</dt><dd className="mt-1 text-2xl font-medium text-slate-900 tabular-nums">{v}</dd><p className="mt-0.5 text-xs text-slate-500">{note}</p>{action && <div className="mt-3">{action}</div>}</div>
  );

  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        {stat('Engine', paused ? 'Paused' : failures ? 'Running' : '—', paused ? `Nothing is being written, reviewed or rendered${failures?.paused.allReason ? ` (${failures.paused.allReason})` : ''}.` : failures ? 'Writing, review and rendering are on.' : 'The pause state could not be read.',
          failures && (paused
            ? <button type="button" className={BTN_PRIMARY} onClick={() => void act(() => post({ action: 'resume', scope: 'all' }), 'Switched back on')}><PlayCircle className="w-4 h-4" aria-hidden /> Switch it back on</button>
            : <button type="button" className={BTN_QUIET} onClick={() => { const why = window.prompt('Why pause everything? (optional)') ; if (why === null) return; void act(() => post({ action: 'pause', scope: 'all', reason: why }), 'Paused'); }}><PauseCircle className="w-4 h-4" aria-hidden /> Pause everything</button>))}
        {stat('Lesson scripts a day', Number.isFinite(cap.scripts.freeLessonsPerDay) ? cap.scripts.freeLessonsPerDay : 0, 'from the free accounts that work')}
        {stat('Videos at once', cap.render.parallel, cap.render.workspaces ? `${cap.render.workspaces} Modal workspace${cap.render.workspaces === 1 ? '' : 's'}, about ${cap.render.perDay} a day` : 'no Modal workspace is set up')}
        {stat('Jobs now', e.queue.running + e.queue.waiting, `${e.queue.running} running, ${e.queue.waiting} waiting`)}
        {stat(`Estimated Modal spend, ${e.spend.month}`, `$${e.spend.estimatedUsd.toFixed(2)}`, `${e.spend.videosRendered} videos at about $${e.spend.perVideoUsd}${b?.monthlyUsd ? ` · budget $${b.monthlyUsd} (${b.pct}% used)` : ' · no monthly budget set (MODAL_BUDGET_USD)'}${failures?.spend ? (failures.spend.allowPaid ? ' · paid use is on' : ' · paid use is off') : ''}`)}
      </dl>

      <section className={`${CARD} space-y-3`} aria-labelledby="eng-attn">
        <div className="flex items-center gap-2"><h2 id="eng-attn" className="text-base font-medium text-slate-900 flex-1">Needs attention</h2>{items.length > 0 && <Chip tone={items.some(i => i.level === 'error') ? 'red' : 'amber'}>{items.length}</Chip>}</div>
        {items.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-slate-600" role="status"><CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden /> Nothing needs you right now.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {items.map(i => { const L = LEVEL[i.level]; return (
              <li key={i.id} className="py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <L.Icon className={`w-4 h-4 shrink-0 ${L.tone}`} aria-hidden /><span className="sr-only">{L.label}: </span>
                <span className="flex-1 min-w-[16rem] text-slate-800">{i.text}</span>
                {i.tab !== 'overview' && <button type="button" className="text-xs font-medium text-indigo-700 underline underline-offset-2 min-h-[32px]" onClick={() => go(i.tab)}>Open</button>}
              </li>
            ); })}
          </ul>
        )}
      </section>
    </div>
  );
}

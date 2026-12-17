import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { engineApi, errorText, PROVIDER_INFO, type Engine, type EngineAccount, type Provider, type SetupStep } from '../../components/engine/engineApi';
import { BTN_PRIMARY } from '../../components/discovery/ui';
import { ModalAccountSelect } from '../../components/builder/ModalAccountSelect';
import { ColabWaiting } from '../../components/engine/ColabWaiting';
import { FailuresPanel, useFailures } from '../../components/engine/FailuresPanel';
import { OverviewTab } from '../../components/engine/OverviewTab';
import { AccountsTab } from '../../components/engine/AccountsTab';
import { CapacityTab } from '../../components/engine/CapacityTab';
import { QueueTab } from '../../components/engine/QueueTab';
import { SpendTab } from '../../components/engine/SpendTab';
import { ModalTab, useWorkspaces } from '../../components/engine/ModalTab';
import { ago, attention, type Tab } from '../../components/engine/engineView';

const TABS: [Tab, string][] = [['overview', 'Overview'], ['accounts', 'Accounts and keys'], ['modal', 'Modal workspaces'], ['capacity', 'Capacity'], ['queue', 'Queue and jobs'], ['failures', 'Failures'], ['spend', 'Spend and settings']];
const fromHash = (): Tab => { const h = (typeof window !== 'undefined' ? window.location.hash : '').replace('#', ''); return (TABS.find(t => t[0] === h)?.[0]) || 'overview'; };

/** The AI engine: one screen of key numbers, then a tab each for accounts, capacity, the queue, failures, and spend. */
export default function AiEnginePage() {
  const [e, setE] = useState<Engine | null>(null);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [steps, setSteps] = useState<{ title: string; steps: SetupStep[] } | null>(null);
  const [tab, setTabState] = useState<Tab>(fromHash);
  const timer = useRef<number | undefined>(undefined);
  const reportedAt = useRef<string | undefined>(undefined);
  const { data: failures, reload: reloadFailures } = useFailures();
  const ws = useWorkspaces();

  useEffect(() => { const on = () => setTabState(fromHash()); window.addEventListener('hashchange', on); return () => window.removeEventListener('hashchange', on); }, []);
  useEffect(() => { document.getElementById(`eng-tab-${tab}`)?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' }); }, [tab]);
  const setTab = (t: Tab) => { setTabState(t); try { window.history.replaceState(null, '', `#${t}`); } catch { /* no history in this view */ } };
  const load = useCallback(async () => { try { const g = await engineApi.get(); setE(g); setError(''); reportedAt.current = g.snapshot?.updatedAt; return g; } catch (x) { setError(errorText(x)); return null; } }, []);
  useEffect(() => { void load(); const t = window.setInterval(() => void load(), 30_000); return () => { window.clearInterval(t); window.clearTimeout(timer.current); }; }, [load]);

  const check = async () => {
    setChecking(true);
    const before = reportedAt.current;
    try {
      const r = await engineApi.check();
      if (!r.started && !r.already) toast.error('No worker could be woken', 'The website has no worker address set. Open the setup steps for a Modal workspace.');
      const t0 = Date.now();
      const poll = async () => {
        const g = await load();
        if (g?.snapshot?.updatedAt && g.snapshot.updatedAt !== before) { setChecking(false); toast.success('The workers reported back'); return; }
        if (Date.now() - t0 > 5 * 60_000) { setChecking(false); toast.error('No answer yet', 'The worker may still be starting. Reload in a minute.'); return; }
        timer.current = window.setTimeout(poll, 4000);
      };
      timer.current = window.setTimeout(poll, 4000);
    } catch (x) { setChecking(false); toast.error(errorText(x)); }
  };

  const save = async (a: Partial<EngineAccount> & { provider: Provider; slot: number; label: string }, quiet = false) => {
    try { const r = await engineApi.saveAccount(a); await load(); if (!quiet) setSteps({ title: `${PROVIDER_INFO[a.provider].name}, slot ${a.slot}`, steps: r.steps }); return true; } catch (x) { toast.error(errorText(x)); return false; }
  };

  if (error && !e) return <p role="alert" className="text-sm text-rose-700">{error}</p>;
  if (!e) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading the engine</div>;

  const reported = e.snapshot?.updatedAt;
  const stale = reported && Date.now() - new Date(reported).getTime() > 24 * 3600_000;
  const needs = attention(e, failures, Date.now(), ws.rows).filter(i => i.level !== 'info').length;

  return (
    <div className="w-full max-w-[1600px] mx-auto space-y-6 pb-16">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-slate-900">AI engine</h1>
          <p className="text-sm text-slate-500 mt-0.5">The accounts that write and build the lessons: which are connected, whether they work, and how much they can make today.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-2 text-xs text-slate-500" role="status"><span className={`w-2 h-2 rounded-full ${!reported || stale ? 'bg-amber-500' : 'bg-emerald-500'}`} aria-hidden />{reported ? `Checked ${ago(reported)}${stale ? ', a long time ago' : ''}` : 'No worker has reported yet'}</span>
          <ModalAccountSelect colab />
          <button type="button" className={BTN_PRIMARY} disabled={checking} onClick={() => void check()}>
            {checking ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <ShieldCheck className="w-4 h-4" aria-hidden />} {checking ? 'Checking' : 'Check everything'}
          </button>
        </div>
      </div>

      <ColabWaiting />
      {!e.snapshot && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">Nothing is known about the worker yet. Press "Check everything": the worker looks at the keys it holds, tries each account with a tiny request, and reports here. Keys are never shown or stored on this page.</p>}
      {!e.vault.ready && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">Keys cannot be stored on this page yet. {e.vault.problem} Until then, keys go into the worker's secret from a terminal (the steps are shown when you add an account).</p>}
      {e.vault.ready && !e.vault.canEdit && <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">You can see which keys are stored and whether they work. Only a superadmin can add, replace or remove a key.</p>}

      <div className="sticky top-0 z-20 -mx-1 px-1 bg-slate-50/95 backdrop-blur-sm"><div role="tablist" aria-label="AI engine sections" className="flex gap-2 overflow-x-auto border-b border-slate-200">
        {TABS.map(([k, name]) => (
          <button key={k} role="tab" id={`eng-tab-${k}`} aria-selected={tab === k} aria-controls="eng-panel" onClick={() => setTab(k)}
            className={`shrink-0 min-h-[44px] px-4 text-sm border-b-2 -mb-px transition-colors ${tab === k ? 'border-indigo-600 text-slate-900 font-medium' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
            {name}{k === 'overview' && needs > 0 ? <span className="ml-1.5 text-xs rounded-full bg-amber-100 text-amber-900 px-1.5 tabular-nums">{needs}</span> : null}
          </button>
        ))}
      </div></div>

      <div id="eng-panel" role="tabpanel" aria-labelledby={`eng-tab-${tab}`}>
        {tab === 'overview' && <OverviewTab e={e} failures={failures} reloadFailures={reloadFailures} go={setTab} workspaces={ws.rows} />}
        {tab === 'accounts' && <AccountsTab e={e} reload={load} save={save} steps={steps} closeSteps={() => setSteps(null)} adding={adding} setAdding={setAdding} check={() => void check()} checking={checking} />}
        {tab === 'modal' && <ModalTab w={ws} />}
        {tab === 'capacity' && <CapacityTab e={e} />}
        {tab === 'queue' && <QueueTab e={e} />}
        {tab === 'failures' && <FailuresPanel show="failures" />}
        {tab === 'spend' && <SpendTab e={e} />}
      </div>
    </div>
  );
}

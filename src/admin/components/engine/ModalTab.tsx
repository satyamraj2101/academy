import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Loader2, Plus, Power, RefreshCw, Rocket, Wrench } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { versionState } from '../../../../functions/api/admin/academy/_aiWorkspaces';
import { renderCapacity } from '../../../../functions/api/admin/academy/_aiEngine';
import { BTN_PRIMARY, BTN_QUIET, CARD, Chip, Field, INPUT } from '../discovery/ui';
import { DataTable, type Column } from './DataTable';
import { errorText, workspacesApi, type DeployRun, type Spend, type WorkerProbe, type Workspaces } from './engineApi';
import { JOB_NAME, RUNNER_SHA, ago, type WorkspaceRow } from './engineView';

const WORKFLOW_URL = 'https://github.com/satyamraj2101/academy/actions/workflows/deploy-modal.yml';
const BTN_SMALL = 'inline-flex items-center gap-1.5 min-h-[32px] px-2.5 rounded-lg text-xs font-medium border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600';

type Probes = Record<string, WorkerProbe | 'checking' | undefined>;

/** The Modal workspaces on their own: what the database knows at once, then each worker is asked for its version, row by row. */
export function useWorkspaces() {
  const [data, setData] = useState<Workspaces | null>(null);
  const [probes, setProbes] = useState<Probes>({});
  const [error, setError] = useState('');
  const asked = useRef<Set<string>>(new Set());

  const probeOne = useCallback(async (id: string) => {
    setProbes(p => ({ ...p, [id]: 'checking' }));
    try { const r = await workspacesApi.probe(id); setProbes(p => ({ ...p, [id]: r.probe })); return r.probe; }
    catch (x) { const probe: WorkerProbe = { state: 'unknown', sha: '', account: '', deployedAt: '', ms: 0, message: errorText(x) }; setProbes(p => ({ ...p, [id]: probe })); return probe; }
  }, []);
  const load = useCallback(async () => {
    try { const d = await workspacesApi.get(); if (d && Array.isArray(d.workspaces)) { setData(d); setError(''); } else setData(null); }
    catch (x) { setError(errorText(x)); }
  }, []);
  const probeAll = useCallback(async (ids?: string[]) => { await Promise.all((ids || data?.workspaces.map(w => w.id) || []).map(probeOne)); }, [data, probeOne]);

  useEffect(() => { void load(); const t = window.setInterval(() => void load(), 30_000); return () => window.clearInterval(t); }, [load]);
  // each worker is asked once when its row first appears; the person can ask again with Test
  useEffect(() => { for (const w of data?.workspaces || []) if (!asked.current.has(w.id)) { asked.current.add(w.id); void probeOne(w.id); } }, [data, probeOne]);

  const rows: WorkspaceRow[] = useMemo(() => (data?.workspaces || []).map(w => {
    const p = probes[w.id];
    const probe = p && p !== 'checking' ? p : null;
    return { ...w, probe, version: probe?.state === 'up' ? (probe.sha ? versionState(probe.sha, RUNNER_SHA) : 'behind') : 'unknown' };   // an answering worker that reports no build is an older one
  }), [data, probes]);
  return { data, rows, probes, error, reload: load, probeOne, probeAll };
}

/** A long random token made in the browser: 32 random bytes as 64 hex characters. It goes to the server with the form and is not shown. */
export const randomToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');

const money = (n: number) => `$${n.toFixed(2)}`;

function SourceChip({ s }: { s: Spend }) {
  return s.source === 'modal' ? <Chip tone="green">From Modal</Chip> : <Chip tone="amber">Estimate</Chip>;
}

function WorkerChip({ r, state }: { r: WorkspaceRow; state: WorkerProbe | 'checking' | undefined }) {
  if (state === 'checking') return <span className="inline-flex items-center gap-1.5 text-xs text-slate-500"><Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> Checking</span>;
  if (!r.probe) return <Chip>Not checked</Chip>;
  const p = r.probe;
  return (
    <div className="space-y-1">
      {p.state === 'up' ? <Chip tone="green">Up{p.ms ? `, ${p.ms} ms` : ''}</Chip> : p.state === 'waking' ? <Chip tone="amber">Waking</Chip> : p.state === 'unreachable' ? <Chip tone="red">Unreachable</Chip> : <Chip>Not checked</Chip>}
      {p.state !== 'up' && <p className="text-xs text-slate-600 max-w-[16rem]">{p.message}</p>}
    </div>
  );
}

function DeployHelp({ r, data, onReplace, onRemove }: { r: WorkspaceRow; data: Workspaces; onReplace: () => void; onRemove: () => void }) {
  const id = r.id;
  const code = 'block w-full overflow-x-auto rounded-lg bg-slate-900 text-slate-100 text-xs px-3 py-2 font-mono whitespace-pre';
  return (
    <div className="space-y-3 text-sm text-slate-700">
      <p className="font-medium text-slate-900">Deploy an update to {id}</p>
      <div className="grid md:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <p>Automatic: run the deploy workflow on GitHub. It tests the worker first, then updates each workspace in turn.</p>
          <a className="text-indigo-700 underline underline-offset-2 text-sm" href={WORKFLOW_URL} target="_blank" rel="noreferrer">Open the deploy workflow</a>
        </div>
        <div className="space-y-1.5">
          <p>By hand, from the repository, with that workspace's Modal profile:</p>
          <code className={code}>{`powershell -File scripts/deploy-modal-all.ps1 -Profiles ${id}`}</code>
          <p className="text-xs text-slate-500">Or one at a time: <span className="font-mono">cd oracle-runner</span>, then <span className="font-mono">python -X utf8 -m modal deploy cloud/modal_app.py</span> with <span className="font-mono">{id}</span> as the active profile.</p>
        </div>
      </div>
      <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 space-y-1.5">
        <p className="text-xs text-slate-600">
          {r.source === 'site' ? 'Its wake address and token are a site setting.' : `Wake token stored here, ends in ${r.jobsLast4 || '…'}.`}{' '}
          {r.hasDeployToken ? 'A Modal token is stored, so the site deploys the worker here automatically.' : 'No Modal token is stored, so the worker is not deployed here automatically.'}
          {r.addedBy ? ` Added by ${r.addedBy}${r.addedAt ? `, ${ago(r.addedAt)}` : ''}.` : ''}
        </p>
        {data.canAdd && <div className="flex flex-wrap gap-2"><button type="button" className={BTN_SMALL} onClick={onReplace}>{r.hasDeployToken ? 'Replace tokens' : 'Add tokens'}</button>{r.source === 'stored' && <button type="button" className={`${BTN_SMALL} !text-rose-700`} onClick={onRemove}>Remove workspace</button>}</div>}
      </div>
      <p className="text-xs text-slate-500">Tokens are never shown again after they are saved. The deploy workflow fetches them from this site, so they are not kept in GitHub.</p>
    </div>
  );
}

/** Starting deploys from this page: one GitHub token, entered once, lets "Save and test" and "Deploy now" run the deploy workflow; its newest run is shown here. */
function AutoDeploy({ data, onChanged, refreshKey }: { data: Workspaces; onChanged: () => void; refreshKey: number }) {
  const d = data.deploy;
  const [token, setToken] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [run, setRun] = useState<DeployRun | null | undefined>(undefined);
  const timer = useRef<number | undefined>(undefined);
  const refresh = useCallback(async () => {
    if (!d.configured) return;
    try { const r = await workspacesApi.deployStatus(); setRun(r.run); window.clearTimeout(timer.current); if (r.run && r.run.status !== 'completed') timer.current = window.setTimeout(() => void refresh(), 15_000); } catch { setRun(null); }
  }, [d.configured]);
  useEffect(() => { void refresh(); return () => window.clearTimeout(timer.current); }, [refresh, refreshKey]);
  const save = async () => { setBusy(true); setError(''); try { await workspacesApi.saveGithub(token); setToken(''); toast.success('GitHub accepted the token'); onChanged(); } catch (x) { setError(errorText(x)); } finally { setBusy(false); } };
  const start = async () => { setBusy(true); try { const r = await workspacesApi.deploy(); toast.success(r.message); window.setTimeout(() => void refresh(), 4000); } catch (x) { toast.error(errorText(x)); } finally { setBusy(false); } };
  const state = !run ? null : run.status !== 'completed' ? { tone: 'amber' as const, text: run.status === 'queued' ? 'Waiting to start' : 'Deploying now' } : run.conclusion === 'success' ? { tone: 'green' as const, text: 'Succeeded' } : { tone: 'red' as const, text: 'Failed' };
  return (
    <section className={`${CARD} space-y-3`} aria-labelledby="ws-auto">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-[16rem]"><h2 id="ws-auto" className="text-base font-medium text-slate-900">Automatic deploys</h2>
          <p className="text-xs text-slate-500">Saving a workspace with its Modal token starts a deploy of the worker there, including its voice apps and secrets. It also runs when the worker code changes, and every day for any workspace that is behind.</p></div>
        {d.configured && <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => void start()}>{busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Rocket className="w-4 h-4" aria-hidden />} Deploy all now</button>}
      </div>
      {d.configured ? (
        <p className="text-sm text-slate-700" role="status">
          GitHub token stored (ends in {d.last4 || '…'}){d.by ? `, by ${d.by}` : ''}. Newest deploy: {run === undefined ? 'checking' : state ? <><Chip tone={state.tone}>{state.text}</Chip> {ago(run!.at)}{' '}<a className="text-indigo-700 underline underline-offset-2" href={run!.url} target="_blank" rel="noreferrer">view the log</a></> : 'none yet'}.
        </p>
      ) : data.canAdd ? (
        <form className="grid sm:grid-cols-[1fr_auto] gap-3 items-end" onSubmit={e => { e.preventDefault(); void save(); }} autoComplete="off">
          <Field label="GitHub token" htmlFor="ws-gh-token" help={`Once only. On GitHub make a fine-grained token for ${d.repo} alone, with Actions set to Read and write. It can run workflows and nothing else`}><input id="ws-gh-token" type="password" className={INPUT} value={token} onChange={e => setToken(e.target.value)} autoComplete="new-password" /></Field>
          <button type="submit" className={BTN_PRIMARY} disabled={busy || !token.trim()}>{busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Rocket className="w-4 h-4" aria-hidden />} Save token and test</button>
        </form>
      ) : <p className="text-sm text-slate-700">No GitHub token is stored, so deploys wait for the daily check. A superadmin can store one here.</p>}
      {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
    </section>
  );
}

function AddWorkspace({ data, onSaved, prefill }: { data: Workspaces; onSaved: () => void; prefill: string }) {
  const empty = { name: '', address: '', jobsToken: '', modalTokenId: '', modalTokenSecret: '' };
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ probe: WorkerProbe | null; note: string } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { if (prefill) setF(x => ({ ...empty, name: prefill })); /* eslint-disable-next-line */ }, [prefill]);
  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement>) => setF(x => ({ ...x, [k]: e.target.value }));
  const known = data.workspaces.find(w => w.id === f.name.trim().toLowerCase());
  const save = async () => {
    setBusy(true); setError(''); setDone(null);
    try { const r = await workspacesApi.save(f); setDone({ probe: r.probe, note: r.note }); setF(empty); onSaved(); } catch (x) { setError(errorText(x)); } finally { setBusy(false); }
  };
  return (
    <section className={`${CARD} space-y-4`} aria-labelledby="ws-add" id="ws-add-form">
      <div>
        <h2 id="ws-add" className="text-base font-medium text-slate-900">Add a workspace or replace its tokens</h2>
        <p className="text-xs text-slate-500 mt-0.5">Everything is entered here, like the AI keys. Tokens are stored encrypted, shown only as their last four characters, and never sent back to a browser. A workspace added here is woken for jobs, and deployed automatically when its Modal token is stored.</p>
      </div>
      {!data.vault.ready ? <p className="text-sm text-amber-900 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2" role="alert">Tokens cannot be stored yet. {data.vault.problem}</p>
        : !data.canAdd ? <p className="text-sm text-slate-700">Only a superadmin can add or change a workspace.</p>
        : !data.room && !known ? <p className="text-sm text-slate-700">The site can wake at most {data.maxWorkspaces} workspaces. Remove one first.</p> : (
          <form className="space-y-3" onSubmit={e => { e.preventDefault(); void save(); }} autoComplete="off">
            <div className="grid md:grid-cols-2 gap-3">
              <Field label="Workspace name" htmlFor="ws-new-name" help="The first part of its Modal address"><input id="ws-new-name" className={INPUT} value={f.name} onChange={set('name')} placeholder="adiroy12266" autoComplete="off" /></Field>
              <Field label="Wake address" htmlFor="ws-new-address" help={known?.source === 'site' ? 'Set on the site already; leave empty' : 'Ends in .modal.run; it is not a secret'}><input id="ws-new-address" className={INPUT} value={f.address} onChange={set('address')} placeholder="https://adiroy12266--academy-video-web.modal.run" autoComplete="off" disabled={known?.source === 'site'} /></Field>
              <Field label="Wake token" htmlFor="ws-new-jobs" help="A brand-new workspace: press Generate and the first deploy puts it in the workspace. A workspace that already has an academy-cloud secret: paste its MODAL_JOBS_TOKEN. Empty keeps the stored one">
                <div className="flex gap-2">
                  <input id="ws-new-jobs" type="password" className={INPUT} value={f.jobsToken} onChange={set('jobsToken')} autoComplete="new-password" disabled={known?.source === 'site'} />
                  <button type="button" className={`${BTN_SMALL} shrink-0`} disabled={known?.source === 'site'} onClick={() => setF(x => ({ ...x, jobsToken: randomToken() }))}>Generate</button>
                </div>
                              </Field>
              <div />
              <Field label="Modal token ID" htmlFor="ws-new-tid" help="Optional. From Modal, Settings, API tokens (starts with ak-). Lets the site deploy the worker there"><input id="ws-new-tid" type="password" className={INPUT} value={f.modalTokenId} onChange={set('modalTokenId')} autoComplete="new-password" /></Field>
              <Field label="Modal token secret" htmlFor="ws-new-tsec" help="Starts with as-. It has full control of that workspace, so make it for this only"><input id="ws-new-tsec" type="password" className={INPUT} value={f.modalTokenSecret} onChange={set('modalTokenSecret')} autoComplete="new-password" /></Field>
            </div>
            <button type="submit" className={BTN_PRIMARY} disabled={busy || !f.name.trim()}>{busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Plus className="w-4 h-4" aria-hidden />} Save and test</button>
          </form>
        )}
      {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
      {done && (
        <p className="text-sm" role="status">
          {done.probe ? (done.probe.state === 'up' ? <Chip tone="green">The worker answered</Chip> : done.probe.state === 'waking' ? <Chip tone="amber">Waking</Chip> : <Chip tone="red">Not reachable</Chip>) : null} <span className="text-slate-700">{done.probe && done.probe.state !== 'up' ? `${done.probe.message} ` : ''}{done.note}</span>
        </p>
      )}
      <p className="text-xs text-slate-500">New workspace? In Modal, the owner makes an API token (Settings, API tokens) and shares it with you through a password manager or a one-time link. The first deploy then sets up the voice apps and the workspace's secrets itself.</p>
    </section>
  );
}

/** One row per Modal workspace, every fact in its own column, with the actions that matter: test, wake, copy the address, and how to deploy an update. */
export function ModalTab({ w }: { w: ReturnType<typeof useWorkspaces> }) {
  const { data, rows, probes, error, reload, probeOne, probeAll } = w;
  const [open, setOpen] = useState<string | null>(null);
  const [waking, setWaking] = useState<string | null>(null);
  const [prefill, setPrefill] = useState('');
  const [deployTick, setDeployTick] = useState(0);
  const [spendBusy, setSpendBusy] = useState(false);

  // Ask for a fresh spend read: now when the button is pressed, and once when the tab opens if the newest read is old. The site starts nothing while one is running.
  const refreshSpend = async (manual: boolean) => {
    if (manual) setSpendBusy(true);
    try {
      const r = await workspacesApi.refreshSpend();
      if (manual) toast.success(r.message);
      for (let i = 0; i < 12; i++) { await new Promise(res => window.setTimeout(res, 10_000)); await reload(); }
    } catch (x) { if (manual) toast.error(errorText(x)); } finally { if (manual) setSpendBusy(false); }
  };
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || !data || !data.deploy.configured) return;
    const stale = data.workspaces.some(w => w.hasDeployToken && (!w.spend.asOf || w.spend.stale));
    if (stale) { asked.current = true; void refreshSpend(false); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  if (error && !data) return <p role="alert" className="text-sm text-rose-700">{error}</p>;
  if (!data) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading the workspaces</div>;

  const up = rows.filter(r => r.probe?.state === 'up').length;
  const rendering = rows.reduce((n, r) => n + r.rendering, 0);
  const behind = rows.filter(r => r.version === 'behind').length;
  const creditLeft = rows.reduce((n, r) => n + r.creditLeftUsd, 0);
  const spentTotal = rows.reduce((n, r) => n + r.spend.usd, 0);
  const real = rows.filter(r => r.spend.source === 'modal').length;
  const oldest = rows.filter(r => r.spend.asOf).map(r => r.spend.asOf as string).sort()[0];
  const perDay = renderCapacity(up, null).perDay;

  const copy = async (a: string) => { try { await navigator.clipboard.writeText(a); toast.success('Address copied'); } catch { toast.error('Copying is not allowed here', a); } };
  const wake = async (id: string) => {
    setWaking(id);
    try { const r = await workspacesApi.wake(id); (r.started ? toast.success : toast.error)(r.message); void probeOne(id); } catch (x) { toast.error(errorText(x)); } finally { setWaking(null); }
  };

  const remove = async (id: string) => {
    if (!window.confirm(`Forget ${id}? Jobs will no longer be sent to it and its stored tokens are deleted. The apps in that Modal workspace keep running until its owner removes them.`)) return;
    try { const r = await workspacesApi.remove(id); toast.success(r.note); setOpen(null); await reload(); } catch (x) { toast.error(errorText(x)); }
  };

  const stat = (k: string, v: React.ReactNode, note: React.ReactNode, tone?: string) => (
    <div key={k} className={`${CARD} flex flex-col min-h-[112px]`}><dt className="text-xs text-slate-500">{k}</dt><dd className={`mt-1 text-2xl font-medium tabular-nums ${tone || 'text-slate-900'}`}>{v}</dd><p className="mt-0.5 text-xs text-slate-500">{note}</p></div>
  );

  const actions = (r: WorkspaceRow) => (
    <div className="flex flex-wrap gap-1.5 mt-2.5">
      <button type="button" className={BTN_SMALL} disabled={probes[r.id] === 'checking'} onClick={() => void probeOne(r.id)} aria-label={`Test ${r.id}`}><RefreshCw className="w-3.5 h-3.5" aria-hidden /> Test</button>
      <button type="button" className={BTN_SMALL} disabled={waking === r.id} onClick={() => void wake(r.id)} aria-label={`Wake ${r.id}`}>{waking === r.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <Power className="w-3.5 h-3.5" aria-hidden />} Wake</button>
      <button type="button" className={BTN_SMALL} onClick={() => void copy(r.address)} aria-label={`Copy the address of ${r.id}`}><Copy className="w-3.5 h-3.5" aria-hidden /> Copy</button>
      <button type="button" className={BTN_SMALL} aria-expanded={open === r.id} onClick={() => setOpen(o => (o === r.id ? null : r.id))} aria-label={`How to deploy an update to ${r.id}`}><Wrench className="w-3.5 h-3.5" aria-hidden /> Deploy</button>
    </div>
  );

  const cols: Column<WorkspaceRow>[] = [
    { id: 'n', header: 'Workspace', sort: r => r.id, className: 'min-w-[19rem]', render: r => <div><span className="text-slate-900 font-medium">{r.id}</span><span className="block text-xs text-slate-500">{r.source === 'stored' ? 'Added here' : 'Site setting'}{r.hasDeployToken ? ', deploys automatically' : ''}</span>{actions(r)}</div> },
    { id: 's', header: 'Worker', sort: r => (r.probe ? ({ up: 0, waking: 1, unknown: 2, unreachable: 3 } as const)[r.probe.state] : 4), className: 'min-w-[12rem]', render: r => <WorkerChip r={r} state={probes[r.id]} /> },
    { id: 'v', header: 'Build', sort: r => ({ behind: 0, unknown: 1, current: 2 } as const)[r.version], className: 'min-w-[11rem]', render: r => (
      <div className="space-y-1">
        {r.version === 'current' ? <Chip tone="green">Current</Chip> : r.version === 'behind' ? <Chip tone="amber">Behind main</Chip> : <Chip>{r.probe?.state === 'up' ? (RUNNER_SHA ? 'No version reported' : 'Not compared') : 'Not known'}</Chip>}
        <p className="text-xs text-slate-500">{r.probe?.sha ? <span className="font-mono">{r.probe.sha.slice(0, 7)}</span> : 'no build id'}{RUNNER_SHA ? <>, main <span className="font-mono">{RUNNER_SHA.slice(0, 7)}</span></> : ''}</p>
      </div>) },
    { id: 'd', header: 'Last deploy', sort: r => r.probe?.deployedAt || '', render: r => (r.probe?.deployedAt ? <span title={r.probe.deployedAt}>{ago(r.probe.deployedAt)}</span> : <span className="text-slate-400">{r.probe?.state === 'up' ? 'Not recorded' : '—'}</span>) },
    { id: 'a', header: 'Videos at once', align: 'right', sort: r => r.rendering, className: 'min-w-[10rem]', render: r => (
      <div className="text-left space-y-0.5"><span className="tabular-nums">{r.rendering} of {data.videosAtOnceEach}</span>
        {r.running.length > 0 ? r.running.map(j => <p key={j.jobId} className="text-xs text-slate-600">{JOB_NAME[j.type] || j.type}{j.lesson ? `: ${j.lesson}` : ''}</p>) : <p className="text-xs text-slate-400">Nothing running</p>}
      </div>) },
    { id: 'g', header: 'Voice GPUs', align: 'right', sort: r => r.gpusInUse, render: r => `${r.gpusInUse} of ${data.gpuLimit}` },
    { id: 'm', header: 'Videos this month', align: 'right', sort: r => r.videosThisMonth, render: r => r.videosThisMonth },
    { id: 'u', header: 'Spend this month', align: 'right', sort: r => r.spend.usd, className: 'min-w-[12rem]', render: r => (
      <div className="text-left space-y-0.5">
        <span className="tabular-nums">{money(r.spend.usd)}</span> <SourceChip s={r.spend} />
        {r.spend.byApp
          ? <p className="text-xs text-slate-600">{[['Video', r.spend.byApp.video], ['Voice', r.spend.byApp.voice], ['Script model', r.spend.byApp.script], ['Other', r.spend.byApp.other]].filter(([, v]) => Number(v) > 0).map(([k, v]) => `${k} ${money(Number(v))}`).join(', ') || 'Nothing spent yet'}</p>
          : <p className="text-xs text-slate-500 max-w-[14rem]">{r.spend.note}</p>}
        {r.spend.asOf && <p className={`text-xs ${r.spend.stale ? 'text-amber-800' : 'text-slate-500'}`}>As of {ago(r.spend.asOf)}{r.spend.stale ? ', old' : ''}</p>}
      </div>) },
    { id: 'l', header: 'Credit left', align: 'right', sort: r => r.creditLeftUsd, render: r => <span className={r.freeCreditUsd > 0 && r.creditLeftUsd / r.freeCreditUsd <= 0.1 ? 'text-rose-700' : ''}>{money(r.creditLeftUsd)}<span className="block text-xs text-slate-500">of {money(r.freeCreditUsd)}{r.spend.source === 'estimate' ? ', estimate' : ''}</span></span> },
    { id: 'j', header: 'Last job', sort: r => r.lastJob?.at || '', className: 'min-w-[12rem]', render: r => (r.lastJob ? (
      <div className="space-y-0.5"><Chip tone={r.lastJob.status === 'done' ? 'green' : 'red'}>{r.lastJob.status === 'done' ? 'Done' : 'Failed'}</Chip>
        <p className="text-xs text-slate-600">{JOB_NAME[r.lastJob.type] || r.lastJob.type}{r.lastJob.lesson ? `: ${r.lastJob.lesson}` : ''}, {ago(r.lastJob.at)}</p>
        {r.lastJob.error && <p className="text-xs text-rose-700 max-w-[16rem] break-words">{r.lastJob.error}</p>}
      </div>) : <span className="text-slate-400">No job yet</span>) },
  ];

  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-4">
        {stat('Workspaces up', `${up} of ${rows.length}`, rows.length ? 'answering right now' : 'none connected yet')}
        {stat('Videos at once', `${rendering} of ${rows.length * data.videosAtOnceEach}`, 'building now, of what the workspaces allow')}
        {stat('Videos a day', perDay, 'what the workspaces that are up can build')}
        {stat('Spend this month', money(spentTotal), real === rows.length && rows.length ? `from Modal${oldest ? `, as of ${ago(oldest)}` : ''}` : `${real} from Modal, ${rows.length - real} estimated`)}
        {stat('Credit left', money(creditLeft), `of ${money(rows.length * data.freeCreditUsd)} free this month (${money(data.freeCreditUsd)} each)`)}
        {stat('Behind main', behind, behind ? 'deploy these again' : 'every build is current', behind ? 'text-amber-800' : undefined)}
      </dl>

      <section className={`${CARD} space-y-3`} aria-labelledby="ws-table">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[16rem]"><h2 id="ws-table" className="text-base font-medium text-slate-900">Modal workspaces</h2>
            <p className="text-xs text-slate-500">Each workspace has its own worker, its own {data.gpuLimit} GPUs and its own free credit. The database facts load at once; each worker is then asked for its version.</p></div>
          <button type="button" className={BTN_QUIET} disabled={spendBusy} onClick={() => void refreshSpend(true)}>{spendBusy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <RefreshCw className="w-4 h-4" aria-hidden />} Refresh spend</button>
          <button type="button" className={BTN_QUIET} onClick={() => { void reload(); void probeAll(); }}><RefreshCw className="w-4 h-4" aria-hidden /> Test all</button>
        </div>
        <DataTable caption="Modal workspaces" columns={cols} rows={rows} rowKey={r => r.id} filterText={r => `${r.id} ${r.address} ${r.probe?.state || ''}`} empty="No workspace is connected yet. Add one below." maxHeight="max-h-[34rem]"
          below={r => (open === r.id ? <DeployHelp r={r} data={data} onReplace={() => { setPrefill(''); window.setTimeout(() => setPrefill(r.id), 0); document.getElementById('ws-add-form')?.scrollIntoView?.({ behavior: 'smooth' }); }} onRemove={() => void remove(r.id)} /> : null)} />
        <p className="text-xs text-slate-500">Spend marked "From Modal" is Modal's own billing report for this month, read with that workspace's token every hour and when you press Refresh spend. It is close to live, not instant: Modal reports whole hours (and whole days for earlier days) and its data can lag, and it shows cost before credits, so credit left is the free credit ({money(data.freeCreditUsd)} per workspace) minus that cost. A workspace with no Modal token stored, or whose plan refuses the report, shows an estimate instead (videos built this month times about {money(data.perVideoUsd)}); the real balance is always on Modal's billing page.{data.unassignedVideos ? ` ${data.unassignedVideos} video${data.unassignedVideos === 1 ? '' : 's'} this month ran before workspaces were recorded and are in no row.` : ''}</p>
      </section>

      <AutoDeploy data={data} onChanged={() => void reload()} refreshKey={deployTick} />
      <AddWorkspace data={data} prefill={prefill} onSaved={() => { void reload(); setDeployTick(t => t + 1); }} />
    </div>
  );
}

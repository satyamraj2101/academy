import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Loader2, Plus, Power, RefreshCw, Wrench } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { versionState } from '../../../../functions/api/admin/academy/_aiWorkspaces';
import { renderCapacity } from '../../../../functions/api/admin/academy/_aiEngine';
import { BTN_PRIMARY, BTN_QUIET, CARD, Chip, Field, INPUT } from '../discovery/ui';
import { DataTable, type Column } from './DataTable';
import { errorText, workspacesApi, type WorkerProbe, type Workspaces } from './engineApi';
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

const money = (n: number) => `$${n.toFixed(2)}`;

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

function DeployHelp({ id }: { id: string }) {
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
      <p className="text-xs text-slate-500">Nothing on this page holds or shows a Modal token. Deploys use the token in GitHub's secrets, or the profile on your own machine.</p>
    </div>
  );
}

function AddWorkspace({ data, onChecked }: { data: Workspaces; onChecked: () => void }) {
  const [name, setName] = useState(''), [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ name: string; address: string; probe: WorkerProbe; next: Workspaces['next'] } | null>(null);
  const [error, setError] = useState('');
  const next = result?.next || data.next;
  const check = async () => {
    setBusy(true); setError(''); setResult(null);
    try { setResult(await workspacesApi.checkNew(name, address)); onChecked(); } catch (x) { setError(errorText(x)); } finally { setBusy(false); }
  };
  const code = 'block w-full overflow-x-auto rounded-lg bg-slate-900 text-slate-100 text-xs px-3 py-2 font-mono whitespace-pre';
  return (
    <section className={`${CARD} space-y-4`} aria-labelledby="ws-add">
      <div>
        <h2 id="ws-add" className="text-base font-medium text-slate-900">Add a workspace</h2>
        <p className="text-xs text-slate-500 mt-0.5">The site's wake token for a workspace lives in the website's own secrets, so it is never typed on this page. This form checks the address first and then shows the exact settings to save.</p>
      </div>
      {!next ? <p className="text-sm text-slate-700">All {5} workspace places are in use. Remove one before adding another.</p> : data.canAdd ? (
        <div className="grid sm:grid-cols-[14rem_1fr_auto] gap-3 items-end">
          <Field label="Workspace name" htmlFor="ws-new-name" help="The first part of its Modal address"><input id="ws-new-name" className={INPUT} value={name} onChange={e => setName(e.target.value)} placeholder="adiroy12266" autoComplete="off" /></Field>
          <Field label="Wake address" htmlFor="ws-new-address" help="Ends in .modal.run; it is not a secret"><input id="ws-new-address" className={INPUT} value={address} onChange={e => setAddress(e.target.value)} placeholder="https://adiroy12266--academy-video-web.modal.run" autoComplete="off" /></Field>
          <button type="button" className={BTN_PRIMARY} disabled={busy || !name.trim() || !address.trim()} onClick={() => void check()}>{busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Plus className="w-4 h-4" aria-hidden />} Check address</button>
        </div>
      ) : <p className="text-sm text-slate-700">Only a superadmin can add a workspace. The steps are below.</p>}
      {error && <p className="text-sm text-rose-700">{error}</p>}
      {result && (
        <p className="text-sm" role="status">
          {result.probe.state === 'up' ? <Chip tone="green">The worker answered</Chip> : result.probe.state === 'waking' ? <Chip tone="amber">Waking</Chip> : <Chip tone="red">Not reachable</Chip>} <span className="text-slate-700">{result.probe.message}</span>
        </p>
      )}
      {next && (
        <ol className="space-y-3 text-sm text-slate-700 list-decimal pl-5">
          <li>In the new workspace, the apps are deployed and the secrets <span className="font-mono">academy-cloud</span> and <span className="font-mono">academy-llm</span> exist (see <span className="font-mono">oracle-runner/docs/modal-accounts.md</span>). In <span className="font-mono">academy-cloud</span> the worker's own <span className="font-mono">MODAL_JOBS_TOKEN</span> is set.</li>
          <li className="space-y-1.5">Save the address on the website as the next numbered setting. Run this in a terminal, paste the address when it asks:
            <code className={code}>{`npx wrangler pages secret put ${next.url} --project-name spotclm-academy`}</code>
          </li>
          <li className="space-y-1.5">Save the same token the workspace holds. Type it into the terminal when it asks; it is not shown there or on this page:
            <code className={code}>{`npx wrangler pages secret put ${next.token} --project-name spotclm-academy`}</code>
          </li>
          <li>Redeploy the site. The workspace then appears in this table and in every "Run on" list.</li>
        </ol>
      )}
    </section>
  );
}

/** One row per Modal workspace, every fact in its own column, with the actions that matter: test, wake, copy the address, and how to deploy an update. */
export function ModalTab({ w }: { w: ReturnType<typeof useWorkspaces> }) {
  const { data, rows, probes, error, reload, probeOne, probeAll } = w;
  const [open, setOpen] = useState<string | null>(null);
  const [waking, setWaking] = useState<string | null>(null);

  if (error && !data) return <p role="alert" className="text-sm text-rose-700">{error}</p>;
  if (!data) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading the workspaces</div>;

  const up = rows.filter(r => r.probe?.state === 'up').length;
  const rendering = rows.reduce((n, r) => n + r.rendering, 0);
  const behind = rows.filter(r => r.version === 'behind').length;
  const creditLeft = rows.reduce((n, r) => n + r.creditLeftUsd, 0);
  const perDay = renderCapacity(up, null).perDay;

  const copy = async (a: string) => { try { await navigator.clipboard.writeText(a); toast.success('Address copied'); } catch { toast.error('Copying is not allowed here', a); } };
  const wake = async (id: string) => {
    setWaking(id);
    try { const r = await workspacesApi.wake(id); (r.started ? toast.success : toast.error)(r.message); void probeOne(id); } catch (x) { toast.error(errorText(x)); } finally { setWaking(null); }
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
    { id: 'n', header: 'Workspace', sort: r => r.id, className: 'min-w-[19rem]', render: r => <div><span className="text-slate-900 font-medium">{r.id}</span><span className="block text-xs text-slate-500">Place {r.slot}</span>{actions(r)}</div> },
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
    { id: 'u', header: 'Credit used', align: 'right', sort: r => r.creditUsedUsd, render: r => <span>{money(r.creditUsedUsd)}<span className="block text-xs text-slate-500">of {money(r.freeCreditUsd)}</span></span> },
    { id: 'l', header: 'Credit left', align: 'right', sort: r => r.creditLeftUsd, render: r => <span className={r.freeCreditUsd > 0 && r.creditLeftUsd / r.freeCreditUsd <= 0.1 ? 'text-rose-700' : ''}>{money(r.creditLeftUsd)}</span> },
    { id: 'j', header: 'Last job', sort: r => r.lastJob?.at || '', className: 'min-w-[12rem]', render: r => (r.lastJob ? (
      <div className="space-y-0.5"><Chip tone={r.lastJob.status === 'done' ? 'green' : 'red'}>{r.lastJob.status === 'done' ? 'Done' : 'Failed'}</Chip>
        <p className="text-xs text-slate-600">{JOB_NAME[r.lastJob.type] || r.lastJob.type}{r.lastJob.lesson ? `: ${r.lastJob.lesson}` : ''}, {ago(r.lastJob.at)}</p>
        {r.lastJob.error && <p className="text-xs text-rose-700 max-w-[16rem] break-words">{r.lastJob.error}</p>}
      </div>) : <span className="text-slate-400">No job yet</span>) },
  ];

  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        {stat('Workspaces up', `${up} of ${rows.length}`, rows.length ? 'answering right now' : 'none connected yet')}
        {stat('Videos at once', `${rendering} of ${rows.length * data.videosAtOnceEach}`, 'building now, of what the workspaces allow')}
        {stat('Videos a day', perDay, 'what the workspaces that are up can build')}
        {stat('Credit left', money(creditLeft), `of ${money(rows.length * data.freeCreditUsd)} free this month; estimated`)}
        {stat('Behind main', behind, behind ? 'deploy these again' : 'every build is current', behind ? 'text-amber-800' : undefined)}
      </dl>

      <section className={`${CARD} space-y-3`} aria-labelledby="ws-table">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[16rem]"><h2 id="ws-table" className="text-base font-medium text-slate-900">Modal workspaces</h2>
            <p className="text-xs text-slate-500">Each workspace has its own worker, its own {data.gpuLimit} GPUs and its own free credit. The database facts load at once; each worker is then asked for its version.</p></div>
          <button type="button" className={BTN_QUIET} onClick={() => { void reload(); void probeAll(); }}><RefreshCw className="w-4 h-4" aria-hidden /> Test all</button>
        </div>
        <DataTable caption="Modal workspaces" columns={cols} rows={rows} rowKey={r => r.id} filterText={r => `${r.id} ${r.address} ${r.probe?.state || ''}`} empty="No workspace is connected yet. Add one below." maxHeight="max-h-[34rem]"
          below={r => (open === r.id ? <DeployHelp id={r.id} /> : null)} />
        <p className="text-xs text-slate-500">Credit is an estimate: videos built this month times about {money(data.perVideoUsd)}, against {money(data.freeCreditUsd)} free ({'MODAL_FREE_CREDIT_USD'} changes it). The real balance is on Modal's billing page.{data.unassignedVideos ? ` ${data.unassignedVideos} video${data.unassignedVideos === 1 ? '' : 's'} this month ran before workspaces were recorded and are in no row.` : ''}</p>
      </section>

      <AddWorkspace data={data} onChecked={() => void reload()} />
    </div>
  );
}

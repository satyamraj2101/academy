import { FailuresPanel } from '../../components/engine/FailuresPanel';
import { ModalAccountSelect } from '../../components/builder/ModalAccountSelect';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, KeyRound, Loader2, Plus, RefreshCw, ShieldCheck, Trash2, X } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { engineApi, errorText, fieldsFor, PROVIDER_INFO, PROVIDERS, LESSON, RENDER, MODAL_GPU_LIMIT, GPUS_PER_VIDEO, planBatch, setupSteps, type Engine, type EngineAccount, type KeyTestResult, type Provider, type SetupStep } from '../../components/engine/engineApi';
import { BTN_PRIMARY, BTN_QUIET, CARD, Chip, Field, INPUT, Meter } from '../../components/discovery/ui';

const TYPE_LABEL: Record<string, string> = {
  lesson_script_write: 'Lesson script', lesson_video_render: 'Video render', lesson_video_edit: 'Video change', discovery_draft: 'Outline draft', ai_engine_check: 'Engine check',
  course_from_prompt: 'Course build', course_from_document: 'Course build', course_from_transcript: 'Course build',
};
const ago = (iso?: string | null) => { if (!iso) return 'never'; const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000)); return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`; };
const took = (j: { started_at?: string | null; finished_at?: string | null }) => { if (!j.started_at || !j.finished_at) return ''; const s = Math.round((new Date(j.finished_at).getTime() - new Date(j.started_at).getTime()) / 1000); return s < 90 ? `${s} s` : `${Math.round(s / 60)} min`; };
const STATUS_TONE: Record<string, 'green' | 'amber' | 'red' | 'slate'> = { done: 'green', running: 'amber', queued: 'slate', failed: 'red', cancelled: 'slate' };

/** The AI engine: which accounts are connected, whether they work, how much they can make today, and what is running. */
export default function AiEnginePage() {
  const [e, setE] = useState<Engine | null>(null);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [steps, setSteps] = useState<{ title: string; steps: SetupStep[] } | null>(null);
  const [lessons, setLessons] = useState(16);
  const timer = useRef<number | undefined>(undefined);
  const reportedAt = useRef<string | undefined>(undefined);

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

  const view = useMemo(() => {
    if (!e) return null;
    const present = new Map((e.snapshot?.accounts || []).map(a => [`${a.provider}#${a.slot}`, a.present]));
    const entriesOf = (p: string, s: number) => (e.snapshot?.entries || []).filter(x => x.provider === p && x.slot === s);
    const rows = e.accounts.map(a => {
      const es = entriesOf(a.provider, a.slot), ok = es.length ? (es.some(x => x.ok === false) ? false : es.some(x => x.ok === true) ? true : null) : null;
      const used = e.today.filter(t => t.key.startsWith(a.slot === 1 ? `${a.provider}:` : `${a.provider}#${a.slot}:`)).reduce((n, t) => n + t.calls, 0);
      const limit = Math.max(0, ...es.map(x => x.limits.rpd || 0)) || PROVIDER_INFO[a.provider].callsPerDay;
      const cooling = e.today.filter(t => t.key.startsWith(a.slot === 1 ? `${a.provider}:` : `${a.provider}#${a.slot}:`) && t.cooldownUntil && new Date(t.cooldownUntil) > new Date()).map(t => t.reason || 'limited')[0] || '';
      return { a, present: present.get(`${a.provider}#${a.slot}`), source: (e.snapshot?.accounts || []).find(x => x.provider === a.provider && x.slot === a.slot)?.source, ok, err: es.find(x => x.error)?.error || null, ms: es.find(x => x.ms)?.ms ?? null, used, limit, cooling };
    });
    const known = new Set(e.accounts.map(a => `${a.provider}#${a.slot}`));
    const detected = (e.snapshot?.accounts || []).filter(a => a.present && !known.has(`${a.provider}#${a.slot}`) && (PROVIDERS as readonly string[]).includes(a.provider));
    return { rows, detected };
  }, [e]);

  if (error && !e) return <p role="alert" className="text-sm text-rose-700">{error}</p>;
  if (!e || !view) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading the engine</div>;

  const cap = e.capacity;
  const plan = planBatch(lessons, cap.scripts.freeLessonsPerDay, cap.render);
  const reported = e.snapshot?.updatedAt;
  const stale = reported && Date.now() - new Date(reported).getTime() > 24 * 3600_000;

  return (
    <div className="w-full max-w-[1600px] mx-auto space-y-6 pb-16">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-slate-900">AI engine</h1>
          <p className="text-sm text-slate-500 mt-0.5">The accounts that write and build the lessons: which are connected, whether they work, and how much they can make today.</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-500" role="status">{reported ? `Checked ${ago(reported)}${stale ? ', a long time ago' : ''}` : 'No worker has reported yet'}</span>
          <ModalAccountSelect />
          <button type="button" className={BTN_PRIMARY} disabled={checking} onClick={() => void check()}>
            {checking ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <ShieldCheck className="w-4 h-4" aria-hidden />} {checking ? 'Checking' : 'Check everything'}
          </button>
        </div>
      </div>
      {!e.snapshot && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">Nothing is known about the worker yet. Press "Check everything": the worker looks at the keys it holds, tries each account with a tiny request, and reports here. Keys are never shown or stored on this page.</p>}

      {!e.vault.ready && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">Keys cannot be stored on this page yet. {e.vault.problem} Until then, keys go into the worker's secret from a terminal (the steps are shown when you add an account).</p>}
      {e.vault.ready && !e.vault.canEdit && <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">You can see which keys are stored and whether they work. Only a superadmin can add, replace or remove a key.</p>}

      <dl className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {([
          ['Lesson scripts a day', Number.isFinite(cap.scripts.freeLessonsPerDay) ? cap.scripts.freeLessonsPerDay : 0, 'from the free accounts that work'],
          ['Videos at once', cap.render.parallel, cap.render.workspaces ? `${cap.render.workspaces} Modal workspace${cap.render.workspaces === 1 ? '' : 's'}, about ${cap.render.perDay} a day` : 'no Modal workspace is set up'],
          ['Jobs now', e.queue.running + e.queue.waiting, `${e.queue.running} running, ${e.queue.waiting} waiting`],
          [`Estimated Modal spend, ${e.spend.month}`, `$${e.spend.estimatedUsd.toFixed(2)}`, `${e.spend.videosRendered} videos at about $${e.spend.perVideoUsd}${e.spend.budget?.monthlyUsd ? ` · budget $${e.spend.budget.monthlyUsd} (${e.spend.budget.pct}% used${e.spend.budget.state === 'over' ? ', reached: new videos are refused' : e.spend.budget.state === 'warn' ? ', nearly used' : ''})` : ' · no monthly budget set (MODAL_BUDGET_USD)'}`],
        ] as const).map(([k, v, s]) => (
          <div key={k} className={CARD}><dt className="text-xs text-slate-500">{k}</dt><dd className="mt-1 text-2xl font-medium text-slate-900 tabular-nums">{v}</dd><p className="mt-0.5 text-xs text-slate-500">{s}</p></div>
        ))}
      </dl>

      <FailuresPanel />

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_400px] gap-6 items-start">
        <div className="space-y-6 min-w-0">
          <section className={`${CARD} space-y-3`} aria-labelledby="eng-acc">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><h2 id="eng-acc" className="text-base font-medium text-slate-900">Accounts</h2><p className="text-xs text-slate-500">Switch an account off to stop using it, or set a daily cap below the provider's own limit. Keys are stored encrypted and never shown again, only their last four characters.</p></div>
              <button type="button" className={BTN_QUIET} onClick={() => setAdding(a => !a)}><Plus className="w-4 h-4" aria-hidden /> Add an account</button>
            </div>
            {adding && <AddAccount accounts={e.accounts} vault={e.vault} onCancel={() => setAdding(false)} onSave={async a => { if (await save(a)) setAdding(false); }} onKeyStored={async () => { await load(); setAdding(false); }} />}
            {!view.rows.length && !view.detected.length && <p className="text-sm text-slate-500">No accounts are listed yet. Add the ones the team has connected, so they can be switched and watched here.</p>}

            <div className="overflow-x-auto -mx-1">
              <table className="w-full text-sm">
                <caption className="sr-only">Connected accounts</caption>
                <thead><tr className="text-left text-xs text-slate-500"><th scope="col" className="px-2 py-2 font-medium">Account</th><th scope="col" className="px-2 font-medium w-72">Key</th><th scope="col" className="px-2 font-medium">Live test</th><th scope="col" className="px-2 font-medium w-56">Used today</th><th scope="col" className="px-2 font-medium">Daily cap</th><th scope="col" className="px-2 font-medium">On</th><th scope="col" className="px-2"><span className="sr-only">Remove</span></th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {view.rows.map(({ a, present, source, ok, err, ms, used, limit, cooling }) => (
                    <tr key={a.id} className={a.enabled ? '' : 'opacity-60'}>
                      <td className="px-2 py-2 align-top"><p className="font-medium text-slate-900">{a.label}</p><p className="text-xs text-slate-500">{PROVIDER_INFO[a.provider].name}, slot {a.slot} <span className="font-mono">{PROVIDER_INFO[a.provider].vars(a.slot)[0]}</span></p></td>
                      <td className="px-2 align-top"><KeyCell a={a} present={present} source={source} vault={e.vault} onChanged={load} /></td>
                      <td className="px-2 align-top">{ok === null ? <Chip>Not tested</Chip> : ok ? <Chip tone="green">Works{ms ? `, ${ms} ms` : ''}</Chip> : <span title={err || ''}><Chip tone="red">Failed</Chip></span>}{err && <p className="mt-1 text-xs text-rose-700 max-w-[16rem]">{err}</p>}</td>
                      <td className="px-2 align-top"><p className="text-xs tabular-nums text-slate-700">{used.toLocaleString('en-US')}{limit ? ` of ${(a.cap ? Math.min(a.cap, limit) : limit).toLocaleString('en-US')} calls` : ' calls'}</p>{limit > 0 && <div className="mt-1"><Meter value={Math.round((used / (a.cap ? Math.min(a.cap, limit) : limit)) * 100)} label={`${a.label} used today`} /></div>}{cooling && <p className="mt-1 text-xs text-amber-800">Waiting: {cooling}</p>}</td>
                      <td className="px-2 align-top"><CapField a={a} onSave={cap => save({ ...a, cap }, true)} /></td>
                      <td className="px-2 align-top"><label className="inline-flex items-center min-h-[32px]"><span className="sr-only">Use {a.label}</span><input type="checkbox" checked={a.enabled} onChange={ev => void save({ ...a, enabled: ev.target.checked }, true)} /></label></td>
                      <td className="px-2 align-top"><button type="button" aria-label={`Remove ${a.label}`} className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-slate-100" onClick={async () => { if (!window.confirm(`Remove "${a.label}" from this list? The key stays on the worker until you remove it from its secret.`)) return; try { const r = await engineApi.deleteAccount(a.id); toast.success('Removed', r.note); await load(); } catch (x) { toast.error(errorText(x)); } }}><Trash2 className="w-4 h-4" aria-hidden /></button></td>
                    </tr>
                  ))}
                  {view.detected.map(d => (
                    <tr key={`${d.provider}#${d.slot}`} className="bg-slate-50">
                      <td className="px-2 py-2" colSpan={5}><p className="font-medium text-slate-900">{PROVIDER_INFO[d.provider as Provider].name}, slot {d.slot}</p><p className="text-xs text-slate-500">The worker holds this key ({d.vars.join(', ')}), but it is not on the list, so it cannot be named, capped or switched off.</p></td>
                      <td colSpan={2} className="px-2"><button type="button" className={BTN_QUIET} onClick={() => void save({ provider: d.provider as Provider, slot: d.slot, label: `${PROVIDER_INFO[d.provider as Provider].name} ${d.slot}` }, true)}>Add to the list</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <Routes e={e} />
          <Usage e={e} />
          <Jobs e={e} />
        </div>

        <aside className="space-y-6 xl:sticky xl:top-4" aria-label="Capacity and setup">
          <section className={`${CARD} space-y-3`} aria-labelledby="eng-cap">
            <h2 id="eng-cap" className="text-base font-medium text-slate-900">What we can make</h2>
            <p className="text-xs text-slate-500">A lesson script takes about {LESSON.calls} requests. A video takes about {RENDER.minutes} minutes and ${RENDER.usd} of Modal credit, and {RENDER.parallelPerWorkspace} can build at once in each workspace (a video uses {GPUS_PER_VIDEO} of the {MODAL_GPU_LIMIT} GPUs Modal allows a workspace; a second video waits its turn).</p>
            {cap.waitingScripts > 0 && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950" role="status">
                {cap.waitingScripts} lesson script{cap.waitingScripts === 1 ? ' is' : 's are'} waiting. {cap.leftToday} can still be written today.{' '}
                {cap.daysToClear === null ? 'No free account can write scripts, so they will not start.' : cap.daysToClear === 0 ? 'They all fit in what is left of today.' : `At this pace the queue clears in about ${cap.daysToClear + 1} days. More accounts shorten it.`}
              </p>
            )}
            <ul className="space-y-1 text-sm">
              {cap.scripts.perAccount.map(c => {
                const lab = e.accounts.find(a => a.provider === c.provider && a.slot === c.slot)?.label || `${PROVIDER_INFO[c.provider].name} ${c.slot}`;
                return <li key={`${c.provider}${c.slot}`} className="flex justify-between gap-3"><span className="text-slate-700 truncate">{lab}</span><span className="text-slate-900 tabular-nums shrink-0">{Number.isFinite(c.lessonsPerDay) ? `${c.lessonsPerDay} a day` : 'your budget'} <span className="text-xs text-slate-500">{c.limitedBy}</span></span></li>;
              })}
              {!cap.scripts.perAccount.length && <li className="text-slate-500">No accounts are listed.</li>}
            </ul>
            <div className="border-t border-slate-100 pt-3 space-y-2">
              <Field label="Plan a batch" help="How many lessons do you want ready?" htmlFor="eng-n"><input id="eng-n" type="number" min={1} max={500} className={INPUT} value={lessons} onChange={ev => setLessons(Math.max(1, Math.min(500, Number(ev.target.value) || 1)))} /></Field>
              <p className="text-sm text-slate-700 tabular-nums" aria-live="polite">
                {plan.scriptDays === null ? 'No free account can write scripts.' : `Scripts: ${plan.scriptDays} day${plan.scriptDays === 1 ? '' : 's'}.`} {plan.renderHours === null ? 'No worker is set up for video.' : `Videos: about ${plan.renderHours} hours.`} Modal credit: about ${plan.renderUsd.toFixed(2)}.
              </p>
              <p className="text-xs text-slate-500">Every extra Gemini project adds about {Math.floor(PROVIDER_INFO.gemini.callsPerDay / LESSON.calls)} scripts a day. Every extra Modal workspace adds {RENDER.parallelPerWorkspace} video at once, its own {MODAL_GPU_LIMIT} GPUs and its own credit.</p>
            </div>
          </section>

          {steps && <Steps steps={steps} onClose={() => setSteps(null)} />}

          <section className={`${CARD} space-y-2`} aria-labelledby="eng-web">
            <h2 id="eng-web" className="text-base font-medium text-slate-900">The website itself</h2>
            <ul className="text-sm text-slate-700 space-y-1">
              <li className="flex justify-between"><span>Gemini keys on the website</span><span className="tabular-nums">{e.pages.geminiKeys}</span></li>
              <li className="flex justify-between"><span>Cloudflare Workers AI</span><span>{e.pages.workersAi ? 'Connected' : 'Not connected'}</span></li>
              <li className="flex justify-between"><span>Modal workspaces woken for each job</span><span className="tabular-nums">{e.pages.workers}</span></li>
            </ul>
            <p className="text-xs text-slate-500">The discovery agent and the course questions use the website's own keys. Lesson scripts and videos use the worker's.</p>
          </section>

          <section className={`${CARD} space-y-2`} aria-labelledby="eng-rules">
            <h2 id="eng-rules" className="text-base font-medium text-slate-900">Rules to keep</h2>
            <ul className="list-disc pl-5 text-xs leading-relaxed text-slate-600 space-y-1">
              <li>Several Groq accounts are connected on the team's confirmation from Groq. Keep Groq's written reply where the team can find it. Each account has its own limits and its own count.</li>
              <li>Google may use free-tier Gemini content to improve its products, and people may read it. Use paid or Cloudflare accounts if the content must stay private.</li>
              <li>Modal's terms point to a "No-Fee Use Limitations" document that has not been read. Read it before opening more workspaces for the free credit.</li>
              <li>NVIDIA's trial is for evaluation only and is never used for real lessons.</li>
              <li>A key entered here is stored encrypted, tried with the provider first, and never shown again. Only a superadmin can add, replace or remove one. Never send a key by chat or email.</li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}

function CapField({ a, onSave }: { a: EngineAccount; onSave: (cap: number | null) => Promise<boolean> }) {
  const [v, setV] = useState(a.cap ? String(a.cap) : '');
  useEffect(() => setV(a.cap ? String(a.cap) : ''), [a.cap]);
  return <input aria-label={`Daily cap for ${a.label}`} inputMode="numeric" placeholder="Provider limit" className="w-28 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 text-sm" value={v} onChange={ev => setV(ev.target.value.replace(/\D/g, ''))}
    onBlur={() => { const n = v ? Number(v) : null; if (n !== a.cap) void onSave(n); }} />;
}

function AddAccount({ accounts, vault, onSave, onKeyStored, onCancel }: { accounts: EngineAccount[]; vault: Engine['vault']; onSave: (a: { provider: Provider; slot: number; label: string; cap: number | null; notes: string }) => Promise<void>; onKeyStored: () => Promise<void>; onCancel: () => void }) {
  const [provider, setProvider] = useState<Provider>('gemini');
  const next = (p: Provider) => { for (let n = 1; n <= 9; n++) if (!accounts.some(a => a.provider === p && a.slot === n)) return n; return 9; };
  const [slot, setSlot] = useState(next('gemini'));
  const [label, setLabel] = useState(''), [cap, setCap] = useState(''), [notes, setNotes] = useState('');
  const info = PROVIDER_INFO[provider];
  const blocked = info.oneAccountOnly && accounts.some(a => a.provider === provider);
  const canKey = vault.ready && vault.canEdit && !blocked;
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3" role="group" aria-label="Add an account">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <Field label="Provider" htmlFor="ea-p"><select id="ea-p" className={INPUT} value={provider} onChange={ev => { const p = ev.target.value as Provider; setProvider(p); setSlot(next(p)); }}>{PROVIDERS.map(p => <option key={p} value={p}>{PROVIDER_INFO[p].name}</option>)}</select></Field>
        <Field label="Slot" help="The number in the variable name." htmlFor="ea-s"><select id="ea-s" className={INPUT} value={slot} onChange={ev => setSlot(Number(ev.target.value))}>{Array.from({ length: 9 }, (_, i) => i + 1).map(n => <option key={n} value={n} disabled={accounts.some(a => a.provider === provider && a.slot === n)}>{n}{n === 1 ? ' (the plain name)' : ''}</option>)}</select></Field>
        <Field label="Name" help="Whose account is it?" htmlFor="ea-l"><input id="ea-l" className={INPUT} value={label} onChange={ev => setLabel(ev.target.value)} placeholder="Aditya's Google project" /></Field>
        <Field label="Daily cap" help="Optional, in calls." htmlFor="ea-c"><input id="ea-c" inputMode="numeric" className={INPUT} value={cap} onChange={ev => setCap(ev.target.value.replace(/\D/g, ''))} /></Field>
      </div>
      <p className="text-xs text-slate-600"><strong className="font-medium">{info.name}.</strong> {info.limits}</p>
      <p className={`text-xs ${blocked ? 'text-rose-700' : 'text-slate-500'}`}>{blocked ? `${info.name} already has an account, and its terms allow only one.` : info.terms}</p>
      {canKey && <KeyForm provider={provider} slot={slot} label={label} submitLabel="Test and store the key" onStored={onKeyStored} />}
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
        <button type="button" className={canKey ? BTN_QUIET : BTN_PRIMARY} disabled={!label.trim() || blocked} onClick={() => void onSave({ provider, slot, label, cap: cap ? Number(cap) : null, notes })}>{canKey ? 'Only list it, I will set the key from a terminal' : 'Add and show the steps'}</button>
        <button type="button" className={BTN_QUIET} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

/** The fields of one account's key. The key is typed here, sent once over HTTPS, tried by the server, stored encrypted, and never shown again. */
function KeyForm({ provider, slot, label, submitLabel, onStored }: { provider: Provider; slot: number; label?: string; submitLabel: string; onStored: () => Promise<void> }) {
  const fields = fieldsFor(provider, slot);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  useEffect(() => { setVals({}); setErr(''); }, [provider, slot]);
  const filled = fields.every(f => (vals[f.env] || '').trim());
  const submit = async () => {
    setBusy(true); setErr('');
    try {
      const r = await engineApi.saveKey(provider, slot, vals, label?.trim() || undefined);
      setVals({});
      toast.success(r.replaced ? 'The key was replaced' : 'The key was stored', `${r.test.message} It ends in ${r.last4 || 'hidden'}.`);
      await onStored();
    } catch (x) { setErr(errorText(x)); } finally { setBusy(false); }
  };
  return (
    <form className="space-y-3 rounded-lg border border-slate-200 bg-white p-3" aria-label={`Key for ${PROVIDER_INFO[provider].name}, slot ${slot}`} autoComplete="off" onSubmit={ev => { ev.preventDefault(); if (filled && !busy) void submit(); }}>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {fields.map(f => (
          <Field key={f.env} label={f.label} help={f.hint} htmlFor={`k-${f.env}`}>
            <input id={`k-${f.env}`} name={`k-${f.env}-${slot}`} type={f.secret ? 'password' : 'text'} autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true" className={`${INPUT} font-mono`} value={vals[f.env] || ''} onChange={ev => setVals(v => ({ ...v, [f.env]: ev.target.value }))} />
          </Field>
        ))}
      </div>
      <p className="text-xs text-slate-500">The key is sent once, tried with the provider, and kept encrypted. It is never shown again, only its last four characters.</p>
      {err && <p role="alert" className="text-sm text-rose-700">{err}</p>}
      <button type="submit" className={BTN_PRIMARY} disabled={!filled || busy}>{busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <KeyRound className="w-4 h-4" aria-hidden />} {busy ? 'Trying the key' : submitLabel}</button>
    </form>
  );
}

const testChip = (t: { ok: boolean | null; message?: string | null; at?: string | null; ms?: number | null }) => (
  <span title={t.message || ''}><Chip tone={t.ok === true ? 'green' : t.ok === false ? 'red' : 'amber'}>{t.ok === true ? `Accepted${t.ms ? `, ${t.ms} ms` : ''}` : t.ok === false ? 'Refused' : 'Not verified'}{t.at ? `, ${ago(t.at)}` : ''}</Chip></span>
);

function KeyCell({ a, present, source, vault, onChanged }: { a: EngineAccount; present: boolean | undefined; source?: 'vault' | 'secret'; vault: Engine['vault']; onChanged: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const k = a.key;
  const edit = vault.ready && vault.canEdit;
  const test = async () => {
    setBusy(true);
    try { const r = await engineApi.testKey(a.provider, a.slot); r.test.ok === false ? toast.error('The provider refused the key', r.test.message) : toast.success('Tested', r.test.message); await onChanged(); } catch (x) { toast.error(errorText(x)); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm(`Remove the stored key of "${a.label}"? Workers stop using it within 5 minutes unless the same key is still in the worker's own secret.`)) return;
    try { const r = await engineApi.deleteKey(a.provider, a.slot); toast.success('The key was removed', r.note); await onChanged(); } catch (x) { toast.error(errorText(x)); }
  };
  return (
    <div className="space-y-1.5">
      {k ? (
        <>
          <p className="text-sm text-slate-800"><span className="font-mono text-xs">{k.last4 ? `…${k.last4}` : 'stored'}</span> <span className="text-xs text-slate-500">stored here</span></p>
          <div className="flex flex-wrap items-center gap-1.5">{testChip({ ok: k.test.ok, message: k.test.message, at: k.test.at, ms: k.test.ms })}{present === false && <Chip tone="amber">Worker has not picked it up yet</Chip>}{present && source === 'vault' && <Chip tone="green">Worker uses it</Chip>}{present && source === 'secret' && <Chip tone="amber">Worker still uses its own secret</Chip>}</div>
          <p className="text-xs text-slate-500">Added by {k.addedBy || 'unknown'}, {ago(k.replacedAt || k.addedAt)}{k.replacedAt ? ' (replaced)' : ''}</p>
        </>
      ) : present === undefined ? <Chip>Not checked</Chip> : present ? (
        <><Chip tone="green">On the worker</Chip><p className="text-xs text-slate-500">Set from a terminal, so it is not managed here. {edit ? 'Store it here to test and replace it from this page.' : ''}</p></>
      ) : <Chip tone="red">No key</Chip>}
      {edit && (
        <div className="flex flex-wrap gap-x-3">
          {k && <button type="button" className="text-xs font-medium text-indigo-700 underline underline-offset-2 min-h-[32px] disabled:opacity-50" disabled={busy} onClick={() => void test()}>{busy ? 'Testing' : 'Test now'}</button>}
          <button type="button" className="text-xs font-medium text-indigo-700 underline underline-offset-2 min-h-[32px]" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? 'Close' : k ? 'Replace the key' : 'Add the key here'}</button>
          {k && <button type="button" className="text-xs font-medium text-rose-700 underline underline-offset-2 min-h-[32px]" onClick={() => void remove()}>Remove the key</button>}
        </div>
      )}
      {open && edit && <KeyForm provider={a.provider} slot={a.slot} submitLabel={k ? 'Test and replace the key' : 'Test and store the key'} onStored={async () => { setOpen(false); await onChanged(); }} />}
    </div>
  );
}

function Steps({ steps, onClose }: { steps: { title: string; steps: SetupStep[] }; onClose: () => void }) {
  return (
    <section className={`${CARD} space-y-3`} aria-labelledby="eng-steps">
      <div className="flex items-start justify-between gap-2"><div><h2 id="eng-steps" className="text-base font-medium text-slate-900">Connect {steps.title}</h2><p className="text-xs text-slate-500">The account is listed. It starts working once its key is on the worker.</p></div>
        <button type="button" aria-label="Close the steps" className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100" onClick={onClose}><X className="w-4 h-4" aria-hidden /></button></div>
      <ol className="space-y-3">
        {steps.steps.map((s, i) => (
          <li key={i} className="text-sm"><p className="font-medium text-slate-900"><span className="text-xs text-slate-400 tabular-nums mr-2">{i + 1}</span>{s.title}</p><p className="text-xs leading-relaxed text-slate-600">{s.text}</p>
            {s.command && <div className="mt-1.5 flex items-start gap-2 rounded-lg bg-slate-900 px-3 py-2"><code className="flex-1 text-xs text-slate-100 break-all">{s.command}</code><button type="button" aria-label="Copy the command" className="text-slate-300 hover:text-white" onClick={() => { void navigator.clipboard?.writeText(s.command!); toast.success('Copied'); }}><Copy className="w-4 h-4" aria-hidden /></button></div>}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Routes({ e }: { e: Engine }) {
  const snap = e.snapshot;
  if (!snap) return null;
  const entry = new Map(snap.entries.map(x => [x.key, x]));
  const off = new Set(e.accounts.filter(a => !a.enabled).map(a => `${a.provider}#${a.slot}`));
  const ROLE: Record<string, string> = { script: 'Writing lesson scripts', script_strong: 'Hard scenes (second chance)', judge: 'Reviewing scripts', analyze: 'Reading documents', outline: 'Drafting outlines', fast: 'Quick tasks' };
  return (
    <section className={`${CARD} space-y-3`} aria-labelledby="eng-routes">
      <div><h2 id="eng-routes" className="text-base font-medium text-slate-900">Who does what</h2><p className="text-xs text-slate-500">For each task, the accounts are tried in this order. When one is out of quota or fails, the next takes over.</p></div>
      <ul className="divide-y divide-slate-100">
        {Object.entries(snap.routes).map(([role, keys]) => (
          <li key={role} className="py-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="w-52 text-sm font-medium text-slate-800 shrink-0">{ROLE[role] || role}</span>
            <ol className="flex flex-wrap items-center gap-1.5">
              {keys.map((k, i) => { const x = entry.get(k); const isOff = x && off.has(`${x.provider}#${x.slot}`); return (
                <li key={k} className="flex items-center gap-1.5">{i > 0 && <span className="text-slate-300" aria-hidden>›</span>}
                  <Chip tone={isOff ? 'slate' : x?.ok === false ? 'red' : x?.cooldownUntil ? 'amber' : x?.ok ? 'green' : 'slate'}>{x ? `${x.provider}${x.slot > 1 ? ` ${x.slot}` : ''}: ${x.model.replace('@cf/', '').replace('openai/', '')}` : k}{isOff ? ' (off)' : ''}</Chip></li>
              ); })}
            </ol>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Usage({ e }: { e: Engine }) {
  const days = useMemo(() => { const m = new Map<string, number>(); for (const u of e.usage) m.set(u.day, (m.get(u.day) || 0) + u.calls); return [...m.entries()].sort(); }, [e.usage]);
  const max = Math.max(1, ...days.map(d => d[1]));
  const byProvider = useMemo(() => { const m = new Map<string, { calls: number; tokens: number }>(); for (const u of e.usage) { const k = `${u.provider}${u.slot && u.slot > 1 ? ` ${u.slot}` : ''}`; const c = m.get(k) || { calls: 0, tokens: 0 }; c.calls += u.calls; c.tokens += u.tokens; m.set(k, c); } return [...m.entries()].sort((a, b) => b[1].calls - a[1].calls); }, [e.usage]);
  return (
    <section className={`${CARD} space-y-3`} aria-labelledby="eng-use">
      <div><h2 id="eng-use" className="text-base font-medium text-slate-900">Use, last 14 days</h2><p className="text-xs text-slate-500">Requests sent to the providers by the workers. History starts from the day this page was added.</p></div>
      {!days.length ? <p className="text-sm text-slate-500">No use recorded yet.</p> : (
        <>
          <div className="flex items-end gap-1.5 h-28" role="img" aria-label={`Requests per day, most ${max}`}>
            {days.map(([d, n]) => <div key={d} className="flex-1 min-w-0 flex flex-col items-center justify-end h-full" title={`${d}: ${n} requests`}><div className="w-full rounded-t bg-indigo-500" style={{ height: `${Math.max(3, (n / max) * 100)}%` }} /><span className="mt-1 text-[10px] text-slate-400 tabular-nums">{d.slice(8)}</span></div>)}
          </div>
          <table className="w-full text-sm"><caption className="sr-only">Use by account</caption><thead><tr className="text-left text-xs text-slate-500"><th scope="col" className="py-1 font-medium">Provider</th><th scope="col" className="font-medium text-right">Requests</th><th scope="col" className="font-medium text-right">Tokens</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{byProvider.map(([k, v]) => <tr key={k}><td className="py-1.5 text-slate-800">{k}</td><td className="text-right tabular-nums">{v.calls.toLocaleString('en-US')}</td><td className="text-right tabular-nums text-slate-600">{v.tokens.toLocaleString('en-US')}</td></tr>)}</tbody></table>
        </>
      )}
    </section>
  );
}

function Jobs({ e }: { e: Engine }) {
  return (
    <section className={`${CARD} space-y-3`} aria-labelledby="eng-jobs">
      <div className="flex items-center justify-between"><div><h2 id="eng-jobs" className="text-base font-medium text-slate-900">Recent jobs</h2><p className="text-xs text-slate-500">Everything the workers were asked to do, newest first.</p></div><RefreshCw className="w-4 h-4 text-slate-300" aria-hidden /></div>
      {!e.jobs.length ? <p className="text-sm text-slate-500">No jobs yet.</p> : (
        <ul className="divide-y divide-slate-100">
          {e.jobs.slice(0, 15).map(j => (
            <li key={j.id} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="w-32 font-medium text-slate-800 shrink-0">{TYPE_LABEL[j.type] || j.type}</span>
              <Chip tone={STATUS_TONE[j.status] || 'slate'}>{j.status}</Chip>
              <span className="text-xs text-slate-500 tabular-nums">{ago(j.created_at)}{took(j) ? `, took ${took(j)}` : ''}</span>
              {(j.status === 'running' || j.status === 'queued') && j.progress?.step && <span className="text-xs text-slate-600 truncate max-w-[24rem]">{j.progress.step}</span>}
              {j.error && <span className="basis-full text-xs text-rose-700 break-words">{j.error}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

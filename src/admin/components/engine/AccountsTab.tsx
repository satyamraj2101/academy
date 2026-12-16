import { useEffect, useMemo, useState } from 'react';
import { Copy, KeyRound, Loader2, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { engineApi, errorText, fieldsFor, PROVIDER_INFO, PROVIDERS, type Engine, type EngineAccount, type Provider, type SetupStep } from './engineApi';
import { BTN_PRIMARY, BTN_QUIET, CARD, Chip, Field, INPUT, Meter } from '../discovery/ui';
import { DataTable, type Column } from './DataTable';
import { accountRows, ago, clock, STATUS_TEXT, type AccountRow } from './engineView';

type SaveAccount = (a: Partial<EngineAccount> & { provider: Provider; slot: number; label: string }, quiet?: boolean) => Promise<boolean>;

const num = (n: number) => n.toLocaleString('en-US');
const TONE: Record<AccountRow['status'], 'green' | 'red' | 'amber' | 'slate'> = { working: 'green', not_working: 'red', not_tested: 'slate', no_key: 'red', off: 'slate' };

/**
 * Accounts and keys: every account on one table, with every fact in its own column. Keys are typed here, tried by the server and kept encrypted; they are never shown again.
 */
export function AccountsTab({ e, reload, save, steps, closeSteps, adding, setAdding, check, checking }: {
  e: Engine; reload: () => Promise<unknown>; save: SaveAccount; steps: { title: string; steps: SetupStep[] } | null; closeSteps: () => void;
  adding: boolean; setAdding: (v: boolean) => void; check: () => void; checking: boolean;
}) {
  const rows = useMemo(() => accountRows(e), [e]);
  const [replacing, setReplacing] = useState<string | null>(null);
  const edit = e.vault.ready && e.vault.canEdit;

  const remove = async (a: EngineAccount) => {
    if (!window.confirm(`Remove "${a.label}" from this list? The key stays on the worker until you remove it from its secret.`)) return;
    try { const r = await engineApi.deleteAccount(a.id); toast.success('Removed', r.note); await reload(); } catch (x) { toast.error(errorText(x)); }
  };
  const testKey = async (a: EngineAccount) => {
    try { const r = await engineApi.testKey(a.provider, a.slot); r.test.ok === false ? toast.error('The provider refused the key', r.test.message) : toast.success('Tested', r.test.message); await reload(); } catch (x) { toast.error(errorText(x)); }
  };
  const removeKey = async (a: EngineAccount) => {
    if (!window.confirm(`Remove the stored key of "${a.label}"? Workers stop using it within 5 minutes unless the same key is still in the worker's own secret.`)) return;
    try { const r = await engineApi.deleteKey(a.provider, a.slot); toast.success('The key was removed', r.note); await reload(); } catch (x) { toast.error(errorText(x)); }
  };

  const columns: Column<AccountRow>[] = [
    { id: 'account', header: 'Account', className: 'min-w-[14rem]', sort: r => r.label.toLowerCase(), render: r => (
      <div><p className="font-medium text-slate-900">{r.label}</p><p className="text-xs text-slate-500">{r.providerName}, slot {r.slot} <span className="font-mono">{r.variable}</span></p></div>
    ) },
    { id: 'status', header: 'Status', sort: r => r.status, render: r => (
      <div className="space-y-1">
        <Chip tone={TONE[r.status]}>{r.account && r.status === 'working' ? `Works${r.ms ? `, ${r.ms} ms` : ''}` : r.account && r.status === 'not_working' ? 'Failed' : STATUS_TEXT[r.status]}</Chip>
        {r.account && <label className="flex items-center gap-1.5 text-xs text-slate-600 min-h-[28px]"><input type="checkbox" checked={r.enabled} onChange={ev => void save({ ...r.account!, enabled: ev.target.checked }, true)} /><span className="sr-only">Use {r.label}</span><span aria-hidden>In use</span></label>}
      </div>
    ) },
    { id: 'key', header: 'Key', className: 'min-w-[14rem]', render: r => r.account ? (
      <KeyCell a={r.account} row={r} edit={edit} onTest={() => testKey(r.account!)} onRemove={() => removeKey(r.account!)} replacing={replacing === r.id} setReplacing={v => setReplacing(v ? r.id : null)} />
    ) : (
      <div className="space-y-1"><Chip tone="amber">Not on the list</Chip><p className="text-xs text-slate-500">The worker holds this key ({r.variable}), but it is not on the list, so it cannot be named, capped or switched off.</p>
        <button type="button" className={BTN_QUIET} onClick={() => void save({ provider: r.provider, slot: r.slot, label: `${r.providerName} ${r.slot}` }, true)}>Add to the list</button></div>
    ) },
    { id: 'calls', header: 'Calls today', align: 'right', className: 'min-w-[9rem]', sort: r => r.callsToday, render: r => (
      <div className="text-right"><p className="text-xs text-slate-700">{num(r.callsToday)}{r.callsLimit ? ` of ${num(r.callsLimit)} calls` : ' calls'}</p>
        {r.callsLimit > 0 && <div className="mt-1 ml-auto w-24"><Meter value={Math.min(100, Math.round((r.callsToday / r.callsLimit) * 100))} label={`${r.label} calls today`} /></div>}</div>
    ) },
    { id: 'tokens', header: 'Tokens today', align: 'right', className: 'min-w-[8rem]', sort: r => r.tokensToday, render: r => (
      <p className="text-xs text-slate-700">{num(r.tokensToday)}{r.tokensLimit ? ` of ${num(r.tokensLimit)}` : ''}</p>
    ) },
    { id: 'conc', header: 'At once', align: 'right', sort: r => r.concurrency, render: r => <span className="text-xs text-slate-700">{r.concurrency ?? '—'}</span> },
    { id: 'cool', header: 'Waiting', sort: r => r.cooldownUntil || '', render: r => r.cooldownUntil ? <p className="text-xs text-amber-800">Until {clock(r.cooldownUntil)}{r.cooldownReason ? ` (${r.cooldownReason})` : ''}</p> : <span className="text-xs text-slate-400">—</span> },
    { id: 'err', header: 'Last error', className: 'min-w-[9rem]', render: r => r.lastError ? <p className="text-xs text-rose-700 max-w-[14rem] break-words">{r.lastError}</p> : <span className="text-xs text-slate-400">—</span> },
    { id: 'cap', header: 'Daily cap', render: r => r.account ? <CapField a={r.account} onSave={cap => save({ ...r.account!, cap }, true)} /> : null },
    { id: 'rm', header: '', render: r => r.account ? <button type="button" aria-label={`Remove ${r.label}`} className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-slate-100" onClick={() => void remove(r.account!)}><Trash2 className="w-4 h-4" aria-hidden /></button> : null },
  ];

  return (
    <div className="space-y-4">
      <section className={`${CARD} space-y-3`} aria-labelledby="eng-acc">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 id="eng-acc" className="text-base font-medium text-slate-900">Accounts and keys</h2><p className="text-xs text-slate-500">Switch an account off to stop using it, or set a daily cap below the provider's own limit. Keys are stored encrypted and never shown again, only their last four characters.</p></div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BTN_QUIET} disabled={checking} onClick={check}>{checking ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <ShieldCheck className="w-4 h-4" aria-hidden />} {checking ? 'Checking' : 'Check all'}</button>
            <button type="button" className={BTN_PRIMARY} onClick={() => setAdding(!adding)}><Plus className="w-4 h-4" aria-hidden /> Add an account</button>
          </div>
        </div>
        {adding && <AddAccount accounts={e.accounts} vault={e.vault} onCancel={() => setAdding(false)} onSave={async a => { if (await save(a)) setAdding(false); }} onKeyStored={async () => { await reload(); setAdding(false); }} />}
        {!rows.length && <p className="text-sm text-slate-500">No accounts are listed yet. Add the ones the team has connected, so they can be switched and watched here.</p>}
        {rows.length > 0 && (
          <DataTable caption="Connected accounts" columns={columns} rows={rows} rowKey={r => r.id} rowClass={r => (r.account && !r.enabled ? 'opacity-60' : r.account ? '' : 'bg-slate-50')}
            filterText={r => `${r.label} ${r.providerName} ${r.slot} ${STATUS_TEXT[r.status]} ${r.lastError}`} initialSort={{ id: 'account', dir: 'asc' }}
            below={r => (r.account && replacing === r.id && edit ? <KeyForm provider={r.provider} slot={r.slot} submitLabel={r.account.key ? 'Test and replace the key' : 'Test and store the key'} onStored={async () => { setReplacing(null); await reload(); }} /> : null)} />
        )}
      </section>
      {steps && <Steps steps={steps} onClose={closeSteps} />}
    </div>
  );
}

function CapField({ a, onSave }: { a: EngineAccount; onSave: (cap: number | null) => Promise<boolean> }) {
  const [v, setV] = useState(a.cap ? String(a.cap) : '');
  useEffect(() => setV(a.cap ? String(a.cap) : ''), [a.cap]);
  return <input aria-label={`Daily cap for ${a.label}`} inputMode="numeric" placeholder="Provider limit" className="w-28 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 text-sm" value={v} onChange={ev => setV(ev.target.value.replace(/\D/g, ''))}
    onBlur={() => { const n = v ? Number(v) : null; if (n !== a.cap) void onSave(n); }} />;
}

const testChip = (t: { ok: boolean | null; message?: string | null; at?: string | null; ms?: number | null }) => (
  <span title={t.message || ''}><Chip tone={t.ok === true ? 'green' : t.ok === false ? 'red' : 'amber'}>{t.ok === true ? `Accepted${t.ms ? `, ${t.ms} ms` : ''}` : t.ok === false ? 'Refused' : 'Not verified'}{t.at ? `, ${ago(t.at)}` : ''}</Chip></span>
);

/** The key of one account, all in view: where it lives, whether the worker uses it, who added it, and the buttons to test, replace or remove it. */
function KeyCell({ a, row, edit, onTest, onRemove, replacing, setReplacing }: { a: EngineAccount; row: AccountRow; edit: boolean; onTest: () => Promise<void>; onRemove: () => Promise<void>; replacing: boolean; setReplacing: (v: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const k = a.key, present = row.present, source = row.source;
  return (
    <div className="space-y-1.5">
      {k ? (
        <>
          <p className="text-sm text-slate-800"><span className="font-mono text-xs">{k.last4 ? `…${k.last4}` : 'stored'}</span> <span className="text-xs text-slate-500">stored here</span></p>
          <div className="flex flex-wrap items-center gap-1.5">{testChip({ ok: k.test.ok, message: k.test.message, at: k.test.at, ms: k.test.ms })}{present === false && <Chip tone="amber">Worker has not picked it up yet</Chip>}{present && source === 'vault' && <Chip tone="green">Worker uses it</Chip>}{present && source === 'secret' && <Chip tone="amber">Worker still uses its own secret</Chip>}</div>
          <p className="text-xs text-slate-500">Added by {k.addedBy || 'unknown'}, {ago(k.replacedAt || k.addedAt)}{k.replacedAt ? ' (replaced)' : ''}</p>
        </>
      ) : present === undefined ? <Chip>Not checked</Chip> : present ? (
        <><Chip tone="green">On the worker</Chip><p className="text-xs text-slate-500">Set from a terminal, so it is not managed here.{edit ? ' Store it here to test and replace it from this page.' : ''}</p></>
      ) : <Chip tone="red">No key</Chip>}
      {edit && (
        <div className="flex flex-wrap gap-x-3">
          {k && <button type="button" className="text-xs font-medium text-indigo-700 underline underline-offset-2 min-h-[32px] disabled:opacity-50" disabled={busy} onClick={async () => { setBusy(true); await onTest(); setBusy(false); }}>{busy ? 'Testing' : 'Test now'}</button>}
          <button type="button" className="text-xs font-medium text-indigo-700 underline underline-offset-2 min-h-[32px]" aria-expanded={replacing} onClick={() => setReplacing(!replacing)}>{replacing ? 'Close' : k ? 'Replace the key' : 'Add the key here'}</button>
          {k && <button type="button" className="text-xs font-medium text-rose-700 underline underline-offset-2 min-h-[32px]" onClick={() => void onRemove()}>Remove the key</button>}
        </div>
      )}
    </div>
  );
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

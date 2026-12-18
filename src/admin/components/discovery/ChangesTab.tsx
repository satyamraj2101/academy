import { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { planChangesApi, parseError, SOURCE_NAMES, type PlanChangeList, type PlanChangeRow, type PlanChange } from './discoveryApi';
import { BTN_PRIMARY, BTN_QUIET, CARD, Chip, INPUT } from './ui';

const when = (iso: string | null) => { if (!iso) return ''; const d = new Date(iso); return isNaN(+d) ? '' : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
const KIND_TONE = { added: 'green', removed: 'red', changed: 'amber', moved: 'slate' } as const;

/** Pending changes count, kept fresh for the tab badge. */
export function usePendingChanges(id: string) {
  const [n, setN] = useState(0);
  const refresh = useCallback(async () => { try { setN((await planChangesApi.list(id)).pending.length); } catch { /* the badge is optional */ } }, [id]);
  useEffect(() => { void refresh(); window.addEventListener('plan-changes-updated', refresh); return () => window.removeEventListener('plan-changes-updated', refresh); }, [refresh]);
  return { count: n, refresh };
}

/** Everything that wants to change the plan waits here (T8): what it was, what it becomes, what it affects. An admin decides; every decision is kept (T10). */
export function ChangesTab({ id, flush, reload, onCount }: { id: string; flush: () => Promise<boolean>; reload: () => Promise<void> | void; onCount: () => void }) {
  const [data, setData] = useState<PlanChangeList | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setData(await planChangesApi.list(id)); setError(''); } catch (e) { setError(parseError(e).message); }
  }, [id]);
  useEffect(() => { void load(); window.addEventListener('plan-changes-updated', load); return () => window.removeEventListener('plan-changes-updated', load); }, [load]);
  const done = async () => { await load(); onCount(); await reload(); };

  if (error) return <p className="text-sm text-rose-700" role="alert">{error} <button className="underline" onClick={() => void load()}>Try again</button></p>;
  if (!data) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading the changes</div>;

  return (
    <div className="space-y-5">
      <section className={`${CARD} space-y-1`}>
        <h2 className="text-base font-medium text-slate-900">Changes waiting for approval</h2>
        <p className="text-xs text-slate-500">The plan is what the course follows. A change from the course builder, an import or an outside AI never reaches it by itself: you see what it was and what it becomes, and what it would make out of date, then approve or reject it.</p>
      </section>

      {data.pending.length === 0 && <p className="text-sm text-slate-600" role="status">Nothing is waiting. The plan matches what was last approved.</p>}
      {data.pending.map(p => <Proposal key={p.id} p={p} flush={flush} done={done} />)}

      {data.stale.length > 0 && (
        <section className={`${CARD} space-y-3`} aria-label="Out of date">
          <div>
            <h2 className="text-base font-medium text-slate-900">Out of date ({data.stale.length})</h2>
            <p className="text-xs text-slate-500">Work that was built on something that has since changed. Check each one, then mark it as still fine, or rewrite it.</p>
          </div>
          <ul className="divide-y divide-slate-100">
            {data.stale.map(s => (
              <li key={s.id} className="py-2 flex flex-wrap items-center gap-2 text-sm">
                <Chip tone="amber">{s.kind}</Chip>
                <span className="font-medium text-slate-800">{s.lesson_title || (s.kind === 'quiz' ? 'A module quiz' : 'A lesson')}</span>
                <span className="text-xs text-slate-500 flex-1 min-w-[12rem]">{s.reason}</span>
                <button type="button" className={BTN_QUIET} onClick={async () => { try { await planChangesApi.clearStale(s.id); await load(); } catch (e) { toast.error(parseError(e).message); } }}>Checked, still fine</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={`${CARD} space-y-3`} aria-label="Change log">
        <h2 className="text-base font-medium text-slate-900">Change log</h2>
        {data.log.length === 0 ? <p className="text-sm text-slate-500">No changes recorded yet.</p> : (
          <ol className="space-y-2">
            {data.log.map(l => (
              <li key={l.id} className="text-sm">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-xs text-slate-400 tabular-nums">{when(l.at)}</span>
                  <span className="font-medium text-slate-800">{l.actor}</span>
                  <span className="text-slate-700">{l.summary}</span>
                  {l.version != null && <span className="text-xs text-slate-400">plan v{l.version}</span>}
                </div>
                {l.reason && <p className="text-xs text-slate-500 pl-1">Reason: {l.reason}</p>}
                {l.detail && l.detail.length > 0 && (
                  <details className="text-xs text-slate-600 pl-1">
                    <summary className="cursor-pointer text-slate-500">{l.detail.length} item{l.detail.length === 1 ? '' : 's'}</summary>
                    <ul className="mt-1 space-y-1">{l.detail.map((d, i) => <li key={i}><span className="font-medium">{d.label}</span>: {d.before} → {d.after}</li>)}</ul>
                  </details>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

function Proposal({ p, flush, done }: { p: PlanChangeRow; flush: () => Promise<boolean>; done: () => Promise<void> }) {
  const [picked, setPicked] = useState<Set<string>>(new Set(p.changes.map(c => c.id)));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const fx = p.affects, t = fx.totals as { text?: number; scripts?: number; videos?: number; quizzes?: number };
  const nothingAffected = !fx.lessons.length && !fx.quizzes.length;
  const toggle = (c: PlanChange) => setPicked(s => { const n = new Set(s); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; });

  const approve = async () => {
    setBusy(true);
    try {
      if (!(await flush())) { toast.error('Your latest edits could not be saved first.'); return; }
      const r = await planChangesApi.approve(p.id, picked.size === p.changes.length ? undefined : [...picked], reason);
      toast.success(`${r.applied} item${r.applied === 1 ? '' : 's'} approved`, r.conflicts.length ? `${r.conflicts.length} could not be applied because the plan was edited since.` : r.staleMarked ? `${r.staleMarked} later items are now marked out of date.` : undefined);
      await done();
    } catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); }
  };
  const reject = async () => {
    setBusy(true);
    try { await planChangesApi.reject(p.id, reason); toast.success('Rejected and kept in the log'); await done(); }
    catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); }
  };

  return (
    <section className={`${CARD} space-y-4`} aria-label={`Change from ${SOURCE_NAMES[p.source as keyof typeof SOURCE_NAMES] || p.source}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-900">{SOURCE_NAMES[p.source as keyof typeof SOURCE_NAMES] || p.source} wants to change the plan</h3>
        <Chip>{p.summary}</Chip>
        <span className="text-xs text-slate-500">{p.proposedBy} · {when(p.proposedAt)}</span>
      </div>
      {p.why && <p className="text-xs text-slate-500">Why: {p.why}</p>}

      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950" role="note">
        {nothingAffected ? 'Nothing built on this plan would go out of date.' : (
          <>
            <p className="font-medium">If you approve, this makes out of date: {t.text || 0} lesson text{(t.text || 0) === 1 ? '' : 's'}, {t.scripts || 0} script{(t.scripts || 0) === 1 ? '' : 's'}, {t.videos || 0} video{(t.videos || 0) === 1 ? '' : 's'}, {t.quizzes || 0} quiz question{(t.quizzes || 0) === 1 ? '' : 's'}.</p>
            <ul className="mt-1 text-xs space-y-0.5">
              {fx.lessons.slice(0, 12).map(l => <li key={l.planLessonId}>{l.title}: {[l.text && 'text', l.script && 'script', l.video && 'video'].filter(Boolean).join(', ')} ({l.reasons.join(', ')})</li>)}
              {fx.lessons.length > 12 && <li>and {fx.lessons.length - 12} more lessons</li>}
              {fx.quizzes.map(q => <li key={q.moduleId}>Module "{q.title}": {q.count} quiz question{q.count === 1 ? '' : 's'}</li>)}
            </ul>
          </>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-slate-500"><th className="w-8 py-1"><span className="sr-only">Approve this item</span></th><th className="py-1 pr-3">What</th><th className="py-1 pr-3">It was</th><th className="py-1">It will become</th></tr></thead>
          <tbody className="divide-y divide-slate-100 align-top">
            {p.changes.map(c => (
              <tr key={c.id}>
                <td className="py-2"><input type="checkbox" aria-label={`Approve: ${c.label}`} checked={picked.has(c.id)} onChange={() => toggle(c)} /></td>
                <td className="py-2 pr-3"><Chip tone={KIND_TONE[c.kind]}>{c.kind}</Chip><div className="mt-1 text-slate-800">{c.label}</div></td>
                <td className="py-2 pr-3 whitespace-pre-wrap text-slate-600 max-w-[28ch] sm:max-w-none">{c.before}</td>
                <td className="py-2 whitespace-pre-wrap text-slate-900">{c.after}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex-1 min-w-[14rem] text-xs text-slate-600">Reason (optional, kept in the log)
          <input className={`${INPUT} mt-1`} value={reason} maxLength={600} onChange={e => setReason(e.target.value)} placeholder="For example: the client case changed" />
        </label>
        <button type="button" className={BTN_PRIMARY} disabled={busy || picked.size === 0} onClick={() => void approve()}><Check className="w-4 h-4" aria-hidden /> Approve {picked.size === p.changes.length ? 'all' : `${picked.size} of ${p.changes.length}`}</button>
        <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => void reject()}><X className="w-4 h-4" aria-hidden /> Reject</button>
      </div>
    </section>
  );
}

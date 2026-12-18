import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, PauseCircle, PlayCircle, RefreshCw, Trash2 } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { BTN_PRIMARY, BTN_QUIET, CARD, Chip, INPUT } from '../discovery/ui';
import { DataTable, type Column } from './DataTable';
import { errorText, jobQueueApi, type ActionName, type ActionResult, type JobFilterState, type JobPage, type JobView, type Proposal } from './engineApi';
import { ago } from './engineView';

const STATUSES = ['queued', 'running', 'failed', 'done'] as const;
const TONE: Record<string, 'green' | 'amber' | 'red' | 'slate'> = { done: 'green', running: 'amber', queued: 'slate', failed: 'red' };
const TYPE_NAME: Record<string, string> = {
  lesson_script_write: 'Write a script', lesson_script_review: 'Review a script', lesson_video_render: 'Render a video', lesson_video_edit: 'Rebuild a video',
  course_from_prompt: 'Course from a prompt', course_from_document: 'Course from a document', course_from_transcript: 'Course from a transcript', discovery_draft: 'Draft a plan', ai_engine_check: 'Engine check',
};
const SELECT_MAX = 200;
const DANGER = 'inline-flex items-center justify-center gap-2 min-h-[40px] px-4 rounded-lg text-sm font-medium bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50';
const SMALL = 'inline-flex items-center gap-1 min-h-[32px] px-3 rounded-lg text-xs font-medium border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-50';
const when = (iso?: string | null) => { if (!iso) return '—'; const d = new Date(iso); return isNaN(+d) ? '—' : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
const EMPTY: JobFilterState = { status: [], type: '', courseId: '', courseTitle: '', q: '', from: '', to: '', mine: false, older: false, sort: 'newest' };
const SHORT = 110;

const ACTION_TEXT: Record<ActionName, { title: string; button: string; what: string }> = {
  retry: { title: 'Retry now', button: 'Retry now', what: 'Failed jobs go back in the queue with no tries used and start at once.' },
  stop: { title: 'Stop', button: 'Stop these jobs', what: 'Waiting and failed jobs are marked stopped and will not run. Nothing that is running is killed.' },
  delay: { title: 'Delay until', button: 'Delay them', what: 'Waiting jobs will not start before the time you choose.' },
  next: { title: 'Run next', button: 'Run next', what: 'Waiting jobs move ahead of the others, and any wait for free quota is cleared.' },
  release: { title: 'Release the lock', button: 'Release the lock', what: 'A running job whose worker stopped answering goes back in the queue now, instead of waiting for another worker to take it over.' },
  delete: { title: 'Delete old rows', button: 'Delete these rows', what: 'Removes finished and failed rows older than the age you choose. Waiting and running jobs are never deleted.' },
};

/** The queue manager: every engine job with its filters, counts, the reason it waits, and the actions on one job or many. Nobody needs SQL. */
export function JobsManager() {
  const [draft, setDraft] = useState<JobFilterState>(EMPTY);
  const [applied, setApplied] = useState<JobFilterState>(EMPTY);
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<JobPage | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [allMatching, setAllMatching] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<{ action: ActionName; ids: string[]; all: boolean; proposal?: Proposal } | null>(null);
  const seq = useRef(0);

  const load = useCallback(async (f: JobFilterState, off: number) => {
    const my = ++seq.current;
    setLoading(true);
    try { const r = await jobQueueApi.get(f, off); if (!r || !Array.isArray(r.jobs) || !r.paused) throw new Error('The queue is not available right now.'); if (my === seq.current) { setPage(r); setError(''); } }
    catch (e) { if (my === seq.current) setError(errorText(e)); }
    finally { if (my === seq.current) setLoading(false); }
  }, []);
  useEffect(() => { void load(applied, offset); }, [load, applied, offset]);

  const apply = (f: JobFilterState) => { setDraft(f); setApplied(f); setOffset(0); setPicked(new Set()); setAllMatching(false); };
  const refresh = () => { setPicked(new Set()); setAllMatching(false); void load(applied, offset); };
  const toggleStatus = (s: string) => apply({ ...draft, status: draft.status.includes(s) ? draft.status.filter(x => x !== s) : [...draft.status, s] });

  const jobs = page?.jobs || [];
  const canBulk = !!page?.me.bulk, person = page?.me.person !== false;
  const toggle = (id: string) => { setAllMatching(false); setPicked(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; }); };
  const pagePicked = jobs.length > 0 && jobs.every(j => picked.has(j.id));
  const count = allMatching ? Math.min(page?.total || 0, SELECT_MAX) : picked.size;
  const pausedCourse = (id: string) => !!page?.paused.courses.includes(id);

  const pause = async (courseId: string | null, on: boolean) => {
    try { await jobQueueApi.pause(courseId, on, on ? 'Paused from the queue manager' : ''); toast.success(on ? (courseId ? 'This course is paused' : 'The whole engine is paused') : 'Switched back on'); void load(applied, offset); }
    catch (e) { toast.error(errorText(e)); }
  };

  const cols: Column<JobView>[] = [
    { id: 'pick', header: 'Pick', className: 'w-10', render: j => <input type="checkbox" aria-label={`Select ${j.typeName} ${j.lessonTitle || j.id}`} checked={picked.has(j.id)} onChange={() => toggle(j.id)} className="w-4 h-4" /> },
    { id: 'type', header: 'Job', className: 'min-w-[9rem]', render: j => <div><div className="font-medium text-slate-900">{j.typeName}</div><div className="text-[11px] text-slate-400 font-mono" title={j.id}>{j.id.slice(0, 8)}</div></div> },
    { id: 'status', header: 'Status and why', className: 'min-w-[16rem]', render: j => (
      <div className="space-y-1"><Chip tone={TONE[j.status] || 'slate'}>{j.status}</Chip>{j.state === 'parked' || j.state === 'stuck' ? <span className="ml-1 text-[11px] text-amber-800">{j.state}</span> : null}
        <p className="text-xs text-slate-600 max-w-[22rem]">{j.why.text}</p></div>) },
    { id: 'course', header: 'Course', className: 'min-w-[9rem]', render: j => j.courseId ? (
      <div className="space-y-1">
        <button type="button" className="text-left text-sm text-indigo-700 hover:underline" title="Show only this course" onClick={() => apply({ ...draft, courseId: j.courseId, courseTitle: j.courseTitle || j.courseId })}>{j.courseTitle || j.courseId.slice(0, 8)}</button>
        {person && <button type="button" className="block text-[11px] text-slate-500 hover:text-slate-900 underline" onClick={() => void pause(j.courseId, !pausedCourse(j.courseId))}>{pausedCourse(j.courseId) ? 'Resume this course' : 'Pause this course'}</button>}
      </div>) : <span className="text-xs text-slate-400">—</span> },
    { id: 'lesson', header: 'Lesson', className: 'min-w-[9rem]', render: j => <span className="text-sm text-slate-800">{j.lessonTitle || (j.lessonId ? j.lessonId.slice(0, 8) : '—')}</span> },
    { id: 'tries', header: 'Tries', align: 'right', render: j => <span className="text-xs">{j.attempts}</span> },
    { id: 'created', header: 'Created', render: j => <span className="text-xs text-slate-600 whitespace-nowrap" title={j.createdAt}>{when(j.createdAt)}<br /><span className="text-slate-400">{ago(j.createdAt)}</span></span> },
    { id: 'started', header: 'Started', render: j => <span className="text-xs text-slate-600 whitespace-nowrap">{when(j.startedAt)}</span> },
    { id: 'finished', header: 'Finished', render: j => <span className="text-xs text-slate-600 whitespace-nowrap">{when(j.finishedAt)}</span> },
    { id: 'wait', header: 'Wait until', render: j => <span className="text-xs text-slate-600 whitespace-nowrap">{j.runAfter && j.status === 'queued' && Date.parse(j.runAfter) > Date.parse(page?.now || '') ? when(j.runAfter) : '—'}</span> },
    { id: 'ran', header: 'Ran on', render: j => <span className="text-xs text-slate-600">{j.ranOn || (j.account ? `pinned: ${j.account}` : '—')}</span> },
    { id: 'by', header: 'Created by', render: j => <span className="text-xs text-slate-600 break-all">{j.createdBy || '—'}</span> },
    { id: 'err', header: 'What went wrong', className: 'min-w-[16rem]', render: j => <ErrorCell j={j} open={open.has(j.id)} toggle={() => setOpen(o => { const n = new Set(o); if (n.has(j.id)) n.delete(j.id); else n.add(j.id); return n; })} /> },
  ];

  const counts = page?.counts;
  const byType = useMemo(() => Object.entries(counts?.byType || {}).sort((a, b) => b[1] - a[1]), [counts]);
  const needsPerson = !person;

  return (
    <section className={`${CARD} space-y-4`} aria-labelledby="eng-jobs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 id="eng-jobs" className="text-base font-medium text-slate-900">Jobs</h2><p className="text-xs text-slate-500">Every job the workers were asked to do. Retry, stop, delay or reorder them here; nothing needs a database command. The page refreshes when you press Refresh or act, not by itself.</p></div>
        <button type="button" className={BTN_QUIET} onClick={refresh} disabled={loading}>{loading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <RefreshCw className="w-4 h-4" aria-hidden />} Refresh</button>
      </div>

      {page?.paused.all && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <PauseCircle className="w-4 h-4" aria-hidden /> <span className="flex-1">The whole engine is paused{page.paused.allReason ? ` (${page.paused.allReason})` : ''}. Nothing is taken from the queue until a person switches it back on.</span>
          {person && <button type="button" className={SMALL} onClick={() => void pause(null, false)}><PlayCircle className="w-4 h-4" aria-hidden /> Switch it back on</button>}
        </div>
      )}
      {!!page?.paused.courses.length && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{page.paused.courses.length} course{page.paused.courses.length === 1 ? ' is' : 's are'} paused: their jobs wait in the queue. Each job in a paused course says so below.</p>}
      {needsPerson && <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">This is a read-only connection: it can look at the queue but not change it.</p>}

      {!!page?.proposals.length && (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3 space-y-2" aria-label="Offers waiting for a person">
          <h3 className="text-sm font-medium text-slate-900">Offered by an outside AI, waiting for you</h3>
          {page.proposals.map(p => (
            <div key={p.id} className="flex flex-wrap items-center gap-3 text-sm">
              <span className="flex-1 min-w-[16rem]"><strong>{p.action === 'retry' ? 'Retry' : 'Stop'} {p.jobIds.length} job{p.jobIds.length === 1 ? '' : 's'}</strong> <span className="text-slate-600">· {p.reason} · offered by {p.proposedBy}, {ago(p.proposedAt)}</span></span>
              {person && <><button type="button" className={SMALL} onClick={() => setDialog({ action: p.action, ids: p.jobIds, all: false, proposal: p })}>Review and approve</button>
              <button type="button" className={SMALL} onClick={async () => { try { await jobQueueApi.dismiss(p.id); toast.success('Offer dismissed'); void load(applied, offset); } catch (e) { toast.error(errorText(e)); } }}>Dismiss</button></>}
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2" aria-label="Counts">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500">By status{counts?.windowDays ? `, last ${counts.windowDays} days` : ', all time'}:</span>
          {STATUSES.map(s => (
            <button key={s} type="button" aria-pressed={applied.status.includes(s)} onClick={() => toggleStatus(s)}
              className={`rounded-full border px-3 py-1 text-xs tabular-nums ${applied.status.includes(s) ? 'border-indigo-500 bg-indigo-50 text-indigo-900' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>{s} <strong>{counts?.byStatus[s] ?? 0}</strong></button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500">By kind:</span>
          {byType.length === 0 && <span className="text-xs text-slate-400">none</span>}
          {byType.map(([t, n]) => (
            <button key={t} type="button" aria-pressed={applied.type === t} onClick={() => apply({ ...draft, type: applied.type === t ? '' : t })}
              className={`rounded-full border px-3 py-1 text-xs tabular-nums ${applied.type === t ? 'border-indigo-500 bg-indigo-50 text-indigo-900' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>{TYPE_NAME[t] || t} <strong>{n}</strong></button>
          ))}
        </div>
        {!!counts?.olderActive && <p className="text-xs text-amber-800">{counts.olderActive} waiting or running job{counts.olderActive === 1 ? ' is' : 's are'} older than {counts.windowDays} days and hidden. Tick "Include older jobs" to see {counts.olderActive === 1 ? 'it' : 'them'}.</p>}
      </div>

      <form className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end" onSubmit={e => { e.preventDefault(); apply(draft); }} aria-label="Filters">
        <label className="text-xs text-slate-600 space-y-1 block">Lesson title or job id<input className={INPUT} value={draft.q} onChange={e => setDraft({ ...draft, q: e.target.value })} placeholder="for example payment terms" /></label>
        <label className="text-xs text-slate-600 space-y-1 block">From<input type="date" className={INPUT} value={draft.from} onChange={e => setDraft({ ...draft, from: e.target.value })} /></label>
        <label className="text-xs text-slate-600 space-y-1 block">To<input type="date" className={INPUT} value={draft.to} onChange={e => setDraft({ ...draft, to: e.target.value })} /></label>
        <label className="text-xs text-slate-600 space-y-1 block">Order<select className={INPUT} value={draft.sort} onChange={e => apply({ ...draft, sort: e.target.value as 'newest' | 'next' })}><option value="newest">Newest first</option><option value="next">Next to run first</option></select></label>
        <label className="inline-flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={draft.mine} onChange={e => apply({ ...draft, mine: e.target.checked })} className="w-4 h-4" /> Only jobs I started</label>
        <label className="inline-flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={draft.older} onChange={e => apply({ ...draft, older: e.target.checked })} className="w-4 h-4" /> Include older jobs</label>
        <div className="flex flex-wrap items-center gap-2 lg:col-span-2">
          {applied.courseId && <button type="button" className={SMALL} onClick={() => apply({ ...draft, courseId: '', courseTitle: '' })}>Course: {applied.courseTitle || applied.courseId.slice(0, 8)} ✕</button>}
          <button type="submit" className={BTN_PRIMARY}>Apply filters</button>
          <button type="button" className={BTN_QUIET} onClick={() => apply(EMPTY)}>Clear</button>
        </div>
      </form>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2" aria-label="Actions on the selected jobs">
        <span className="text-sm text-slate-700 tabular-nums" role="status">{count ? `${count} selected${allMatching ? ' (all matching, at most 200)' : ''}` : 'Nothing selected'}</span>
        <button type="button" className={SMALL} disabled={!jobs.length} onClick={() => { setAllMatching(false); setPicked(pagePicked ? new Set() : new Set(jobs.map(j => j.id))); }}>{pagePicked ? 'Clear this page' : 'Select this page'}</button>
        {(page?.total || 0) > jobs.length && <button type="button" className={SMALL} onClick={() => { setAllMatching(true); setPicked(new Set(jobs.map(j => j.id))); }}>Select all {Math.min(page!.total, SELECT_MAX)} matching this filter{page!.total > SELECT_MAX ? ` (of ${page!.total}${page!.more ? '+' : ''}, capped at ${SELECT_MAX})` : ''}</button>}
        <span className="flex-1" />
        {(['retry', 'stop', 'delay', 'next', 'release'] as const).map(a => (
          <button key={a} type="button" className={SMALL} disabled={!person || !count || (count > 1 && !canBulk)} onClick={() => setDialog({ action: a, ids: [...picked], all: allMatching })}>{ACTION_TEXT[a].title}</button>
        ))}
        <button type="button" className={`${SMALL} text-rose-700`} disabled={!person || !canBulk} title={canBulk ? '' : 'Only a superadmin can delete jobs'} onClick={() => setDialog({ action: 'delete', ids: [], all: false })}><Trash2 className="w-3.5 h-3.5" aria-hidden /> Delete old rows…</button>
      </div>
      {count > 1 && !canBulk && <p className="text-xs text-amber-800">Acting on several jobs at once needs a superadmin. Pick one job, or ask a superadmin.</p>}

      {error && !page ? <p role="alert" className="text-sm text-rose-700">{error}</p> : (
        <>
          {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
          <DataTable caption="Jobs in the queue" columns={cols} rows={jobs} rowKey={j => j.id} empty={loading ? 'Loading the jobs' : 'No job matches this filter.'} rowClass={j => (picked.has(j.id) ? 'bg-indigo-50/50' : '')} maxHeight="max-h-[75vh]" />
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <span className="tabular-nums" role="status">{jobs.length ? `Showing ${(page?.offset || 0) + 1} to ${(page?.offset || 0) + jobs.length} of ${page?.total}${page?.more ? '+' : ''}` : 'Nothing to show'} (at most {page?.pageMax || 100} at a time)</span>
            <button type="button" className={SMALL} disabled={!offset || loading} onClick={() => setOffset(Math.max(0, offset - (page?.limit || 50)))}>Newer page</button>
            <button type="button" className={SMALL} disabled={loading || !page || offset + jobs.length >= page.total} onClick={() => setOffset(offset + (page?.limit || 50))}>Next page</button>
          </div>
        </>
      )}

      {dialog && <ActionDialog dialog={dialog} filter={applied} total={page?.total || 0} canBulk={canBulk} close={() => setDialog(null)} done={() => { setDialog(null); refresh(); }} />}
    </section>
  );
}

function ErrorCell({ j, open, toggle }: { j: JobView; open: boolean; toggle: () => void }) {
  const text = j.errorPlain || j.error;
  if (!text) return <span className="text-xs text-slate-400">—</span>;
  const long = text.length > SHORT || (!!j.error && j.error !== text) || !!j.errorNext;
  return (
    <div className="text-xs text-rose-700 break-words max-w-[24rem] space-y-1">
      <p>{open ? text : text.slice(0, SHORT) + (text.length > SHORT ? '…' : '')}</p>
      {open && j.errorNext && <p className="text-slate-700">What to do: {j.errorNext}</p>}
      {open && j.error && j.error !== text && <p className="text-slate-500 font-mono">Recorded: {j.error}</p>}
      {long && <button type="button" className="text-indigo-700 hover:underline" aria-expanded={open} onClick={toggle}>{open ? 'Show less' : 'Show more'}</button>}
    </div>
  );
}

/** One screen for every action: what will change, what is skipped and why, the warnings that need a tick, and the reason that is kept in the log. */
function ActionDialog({ dialog, filter, total, canBulk, close, done }: { dialog: { action: ActionName; ids: string[]; all: boolean; proposal?: Proposal }; filter: JobFilterState; total: number; canBulk: boolean; close: () => void; done: () => void }) {
  const { action } = dialog;
  const [reason, setReason] = useState(dialog.proposal?.reason && action === 'stop' ? dialog.proposal.reason : '');
  const [until, setUntil] = useState('');
  const [days, setDays] = useState(30);
  const [confirm, setConfirm] = useState('');
  const [ackV, setAckV] = useState(false);
  const [ackR, setAckR] = useState(false);
  const [over, setOver] = useState(false);
  const [plan, setPlan] = useState<ActionResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const first = useRef<HTMLDivElement>(null);

  const body = useCallback((extra: Record<string, unknown> = {}) => ({
    action, ...(dialog.proposal ? { proposalId: dialog.proposal.id } : dialog.all ? { all: true, filter: filterBody(filter) } : { ids: dialog.ids }),
    ...(action === 'delete' ? { filter: filterBody(filter), olderThanDays: days } : {}), reason, ...(action === 'delay' && until ? { until: new Date(until).toISOString() } : {}), ...extra,
  }), [action, dialog, filter, days, reason, until]);

  // what would happen, before anything does (a preview writes nothing)
  useEffect(() => {
    let alive = true;
    if (action === 'delay' && !until) { setPlan(null); return; }
    setErr('');
    jobQueueApi.act(body({ preview: true })).then(r => { if (alive) { setPlan(r); setErr(r.error || ''); } }).catch(e => { if (alive) { setPlan(null); setErr(errorText(e)); } });
    return () => { alive = false; };
  }, [action, days, until, body]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { first.current?.focus(); }, []);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [close]);

  const hasVersion = !!plan?.needs.ackVersions, hasRender = !!plan?.needs.ackRenders;
  const mustReason = action === 'stop' || action === 'delete';
  const renderCount = plan?.needs.ackRenders || 0;
  const ready = !!plan && (action === 'delete' ? (plan.deleteCount || 0) > 0 && confirm.trim().toLowerCase() === plan.needs.confirm : plan.eligible > 0)
    && (!hasVersion || ackV) && (!hasRender || ackR) && (!mustReason || reason.trim().length >= 5) && (action !== 'delay' || !!until);

  const run = async () => {
    setBusy(true); setErr('');
    try {
      const r = await jobQueueApi.act(body({ ackVersions: ackV, ackRenders: ackR ? renderCount : undefined, overBudgetOk: over || undefined, confirm: action === 'delete' ? confirm : undefined }));
      if (r.error) { setErr(r.error); setPlan(r); return; }
      toast.success(`${r.changed} changed${r.skipped ? `, ${r.skipped} skipped` : ''}`, r.skipped ? Object.keys(r.skippedBy).slice(0, 2).join('; ') : undefined);
      done();
    } catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };
  const t = ACTION_TEXT[action];
  const budgetStopped = !!plan && plan.renders !== null && plan.eligible === 0 && Object.keys(plan.skippedBy).some(k => /budget|credit/i.test(k));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="job-dialog-title" className="w-full max-w-xl max-h-[90vh] overflow-auto rounded-xl bg-white p-5 shadow-xl space-y-4">
        <div><h3 id="job-dialog-title" className="text-lg font-medium text-slate-900">{t.title}{dialog.proposal ? ' (offered by an outside AI)' : ''}</h3><p className="text-sm text-slate-600">{t.what}</p></div>
        {action !== 'delete' && <p className="text-sm text-slate-800">{dialog.all ? `All jobs matching the filter, at most ${SELECT_MAX} of ${total}.` : `${dialog.ids.length} job${dialog.ids.length === 1 ? '' : 's'} picked.`}{!canBulk && dialog.ids.length > 1 ? ' Several at once needs a superadmin.' : ''}</p>}

        {action === 'delay' && <label className="block text-sm text-slate-700 space-y-1">Do not start before<input ref={first as any} type="datetime-local" className={INPUT} value={until} onChange={e => setUntil(e.target.value)} /><span className="text-xs text-slate-500">Within the next 30 days, in your own time zone.</span></label>}
        {action === 'delete' && (
          <label className="block text-sm text-slate-700 space-y-1">Delete finished and failed rows older than
            <select className={INPUT} value={days} onChange={e => setDays(Number(e.target.value))}>{[7, 14, 30, 60, 90, 180, 365].map(d => <option key={d} value={d}>{d} days</option>)}</select>
            <span className="text-xs text-slate-500">Uses the filter above for kind and course. Failed rows give up their history in the "rendered too often" count. At most 500 go at once.</span>
          </label>
        )}
        {(mustReason || action === 'retry' || action === 'next' || action === 'release' || action === 'delay') && (
          <label className="block text-sm text-slate-700 space-y-1">Reason{mustReason ? '' : ' (optional)'}
            <input ref={action !== 'delay' ? first as any : undefined} className={INPUT} value={reason} onChange={e => setReason(e.target.value)} placeholder={action === 'stop' ? 'for example: wrong course, will be redone' : 'kept in the log'} />
          </label>
        )}

        {err && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{err}</p>}
        {plan && (
          <div className="space-y-2 text-sm" aria-live="polite">
            <p className="text-slate-900"><strong>{action === 'delete' ? plan.deleteCount : plan.eligible}</strong> {action === 'delete' ? 'rows would be deleted' : `of ${plan.requested} would change`}{plan.skipped ? `; ${plan.skipped} would be skipped` : ''}.</p>
            {Object.entries(plan.skippedBy).slice(0, 5).map(([why, n]) => <p key={why} className="text-xs text-slate-600">{n} skipped: {why}</p>)}
            {plan.warnings.map((w, i) => <p key={i} className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">{w.text}</p>)}
            {hasVersion && <label className="flex items-start gap-2 text-slate-800"><input type="checkbox" className="mt-1 w-4 h-4" checked={ackV} onChange={e => setAckV(e.target.checked)} /> I understand this makes a newer version of a script that is waiting for review.</label>}
            {hasRender && <label className="flex items-start gap-2 text-slate-800"><input type="checkbox" className="mt-1 w-4 h-4" checked={ackR} onChange={e => setAckR(e.target.checked)} /> I confirm {renderCount} render{renderCount === 1 ? '' : 's'}, about ${plan.renders?.usd.toFixed(2)} of Modal credit.</label>}
            {budgetStopped && canBulk && <label className="flex items-start gap-2 text-slate-800"><input type="checkbox" className="mt-1 w-4 h-4" checked={over} onChange={e => setOver(e.target.checked)} /> Go over the budget anyway (needs a reason above).</label>}
            {action === 'delete' && !!plan.deleteCount && (
              <label className="block text-slate-700 space-y-1">Type <code className="px-1 rounded bg-slate-100">{plan.needs.confirm}</code> to confirm<input ref={first as any} className={INPUT} value={confirm} onChange={e => setConfirm(e.target.value)} autoComplete="off" /></label>
            )}
          </div>
        )}
        {!plan && !err && action !== 'delay' && <p className="text-sm text-slate-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Checking what would change</p>}

        <div className="flex justify-end gap-2">
          <button type="button" className={BTN_QUIET} onClick={close}>Cancel</button>
          <button type="button" className={action === 'delete' || action === 'stop' ? DANGER : BTN_PRIMARY} disabled={!ready || busy} onClick={() => void run()}>{busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}{t.button}</button>
        </div>
      </div>
    </div>
  );
}

const filterBody = (f: JobFilterState) => ({ status: f.status, type: f.type, courseId: f.courseId, q: f.q, from: f.from, to: f.to, mine: f.mine, older: f.older });

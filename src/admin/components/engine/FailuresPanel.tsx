import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Loader2, PauseCircle, PlayCircle } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { toast } from '../../../lib/toast';
import type { FailureItem, Summary } from '../../../../functions/api/admin/academy/_failures';

const CARD = 'bg-white rounded-xl border border-slate-200 shadow-sm p-4 sm:p-5';
const BTN = 'inline-flex items-center justify-center gap-2 min-h-[40px] px-4 rounded-lg text-sm font-medium disabled:opacity-50';
const QUIET = `${BTN} border border-slate-200 bg-white hover:bg-slate-50 text-slate-700`, DANGER = `${BTN} bg-rose-600 hover:bg-rose-700 text-white`, PRIMARY = `${BTN} bg-indigo-600 hover:bg-indigo-700 text-white`;
const when = (iso?: string | null) => { if (!iso) return ''; const d = new Date(iso); return isNaN(+d) ? '' : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };

export interface FailuresData {
  paused: { all: boolean; allReason: string; courses: string[] }; isPaused: boolean;
  items: (FailureItem & { lessonTitle: string })[]; repeats: { lessonId: string; title: string; n: number; next: string }[]; unrebuildable: { lessonId: string; title: string }[];
  spend?: { allowPaid: boolean; freeCreditUsd: number; by: string | null; reason: string };
  summary: Summary; feed: { id: string; at: string; kind: string; level: string; text: string }[]; unseen: number; unseenErrors: number; backup: { note: string };
}
const errMsg = (e: unknown) => { const raw = e instanceof Error ? e.message : String(e); try { return String(JSON.parse(raw).error || raw); } catch { return raw.slice(0, 200); } };
const post = (body: unknown) => adminFetch('/academy/failures', { method: 'POST', body: JSON.stringify(body) });

/** Count of what happened since this admin last looked (the badge on the tab). */
export function useUnseen(courseId?: string) {
  const [n, setN] = useState(0);
  useEffect(() => { let alive = true; adminFetch(`/academy/failures${courseId ? `?courseId=${encodeURIComponent(courseId)}` : ''}`).then((r: any) => alive && setN(r.unseenErrors || 0)).catch(() => {}); return () => { alive = false; }; }, [courseId]);
  return n;
}

/** What stopped and why, in plain words with one next step (F3), what waits for free quota (F1), the pause switch (X7), and what happened while you were away (S9, F9). */
export function FailuresPanel({ courseId, show = 'all' }: { courseId?: string; show?: 'all' | 'failures' | 'spending' }) {
  const [d, setD] = useState<FailuresData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const load = useCallback(async () => {
    try {
      const r = await adminFetch(`/academy/failures${courseId ? `?courseId=${encodeURIComponent(courseId)}` : ''}`) as FailuresData;
      if (!r?.paused || !Array.isArray(r.items)) throw new Error('The failures view is not available right now.');
      setD(r); setError('');
    } catch (e) { setError(errMsg(e)); }
  }, [courseId]);
  useEffect(() => { void load(); }, [load]);
  if (error && !d) return <p className="text-xs text-slate-500">{error}</p>;
  if (!d) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading</div>;

  const act = async (f: () => Promise<unknown>, ok: string) => { setBusy(true); try { await f(); toast.success(ok); await load(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); } };
  const scope = courseId ? { scope: 'course', courseId } : { scope: 'all' };
  const paused = courseId ? d.paused.all || d.paused.courses.includes(courseId) : d.paused.all;
  const s = d.summary;
  const again = (i: FailureItem) => act(() => adminFetch('/academy/video-drafts', { method: 'POST', body: JSON.stringify({ action: 'write', courseId: i.courseId, lessonId: i.lessonId }) }), 'Writing it again');

  const showFailures = show !== 'spending', showSpending = show !== 'failures';
  return (
    <div className="space-y-5">
      {showFailures && <>
      <section className={`${CARD} space-y-3`} aria-label="Engine switch">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[14rem]">
            <h2 className="text-base font-medium text-slate-900">{courseId ? 'This course' : 'The whole engine'}: {paused ? 'paused' : 'running'}</h2>
            <p className="text-xs text-slate-500">{paused ? `Nothing is being written, reviewed or rendered${d.paused.allReason ? ` (${d.paused.allReason})` : ''}. Waiting jobs stay queued and nothing is lost.` : 'Pausing stops writing, review and rendering at once. Waiting jobs stay queued and nothing is lost.'}</p>
          </div>
          {!paused && <input aria-label="Why pause" className="rounded-lg border border-slate-200 px-3 py-2 text-sm w-56" placeholder="Why (optional)" value={reason} onChange={e => setReason(e.target.value)} maxLength={200} />}
          {paused
            ? <button type="button" className={PRIMARY} disabled={busy} onClick={() => void act(() => post({ action: 'resume', ...scope }), 'Switched back on')}><PlayCircle className="w-4 h-4" aria-hidden /> Switch it back on</button>
            : <button type="button" className={DANGER} disabled={busy} onClick={() => void act(() => post({ action: 'pause', ...scope, reason }), 'Paused')}><PauseCircle className="w-4 h-4" aria-hidden /> Pause {courseId ? 'this course' : 'everything'}</button>}
        </div>
        <p className="text-sm text-slate-700" role="status">
          Last 24 hours: {s.moved.scriptsWritten} script{s.moved.scriptsWritten === 1 ? '' : 's'} written, {s.moved.scriptsReviewed} reviewed, {s.moved.videosMade} video{s.moved.videosMade === 1 ? '' : 's'} made · {s.failed} failed · {s.parked} parked · {s.waiting} waiting for free quota{s.stuck ? ` · ${s.stuck} stuck` : ''}
        </p>
      </section>

      </>}

      {showSpending && !courseId && d.spend && (
        <section className={`${CARD} space-y-2`} aria-label="Spending">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[14rem]">
              <h2 className="text-base font-medium text-slate-900">Spending: {d.spend.allowPaid ? 'paid use is ON' : 'zero'}</h2>
              <p className="text-xs text-slate-500">{d.spend.allowPaid ? `Switched on by ${d.spend.by || 'a person'}${d.spend.reason ? `: ${d.spend.reason}` : ''}. Renders may go past the free credit.` : `No paid model is used, and rendering stops when the free Modal credit (about $${d.spend.freeCreditUsd} a month) is used. Writing and review use free accounts only.`}</p>
            </div>
            {d.spend.allowPaid
              ? <button type="button" className={QUIET} disabled={busy} onClick={() => void act(() => post({ action: 'allow-paid', on: false }), 'Spending is zero again')}>Back to zero spend</button>
              : <button type="button" className={QUIET} disabled={busy} onClick={() => { const why = (window.prompt('Why is paid use needed? (kept in the log). Renders may then go past the free credit.') || '').trim(); if (why.length < 5) { toast.error('A reason is needed'); return; } void act(() => post({ action: 'allow-paid', on: true, reason: why }), 'Paid use is on'); }}>Allow paid use…</button>}
          </div>
        </section>
      )}

      {showFailures && <>
      {d.feed.length > 0 && (
        <section className={`${CARD} space-y-2`} aria-label="While you were away">
          <div className="flex items-center gap-2"><h2 className="text-base font-medium text-slate-900 flex-1">{d.unseen ? `While you were away (${d.unseen} new)` : 'Recent'}</h2>
            {d.unseen > 0 && <button type="button" className={QUIET} onClick={() => void act(() => post({ action: 'seen' }), 'Marked as read')}>Mark as read</button>}</div>
          <ul className="space-y-1 text-sm">{d.feed.slice(0, 12).map(e => <li key={e.id} className={e.level === 'error' ? 'text-rose-800' : e.level === 'warn' ? 'text-amber-900' : 'text-slate-700'}><span className="text-xs text-slate-400 tabular-nums">{when(e.at)}</span> {e.text}</li>)}</ul>
        </section>
      )}

      <section className={`${CARD} space-y-3`} aria-label="What stopped">
        <h2 className="text-base font-medium text-slate-900">What stopped or is waiting ({d.items.length})</h2>
        {d.items.length === 0 ? <p className="text-sm text-slate-500">Nothing has failed, and nothing is waiting for free quota.</p> : (
          <ul className="divide-y divide-slate-100">
            {d.items.map(i => (
              <li key={i.jobId} className="py-3 space-y-1 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <AlertTriangle className={`w-4 h-4 ${i.state === 'waiting' ? 'text-slate-400' : 'text-amber-600'}`} aria-hidden />
                  <span className="font-medium text-slate-900">{i.lessonTitle || 'A lesson'}</span>
                  <span className="text-xs rounded-full bg-slate-100 text-slate-700 px-2 py-0.5">{i.state === 'waiting' ? 'waiting' : i.state === 'parked' ? 'parked after repeated failures' : i.state}</span>
                  <span className="text-xs text-slate-400">{when(i.at)}</span>
                </div>
                <p className="text-slate-800">{i.title}. <span className="text-slate-600">{i.why}</span></p>
                <p className="text-slate-700"><span className="font-medium">Next:</span> {i.next}{i.resumesAt ? ` It resumes about ${when(i.resumesAt)}.` : ''}</p>
                {i.type === 'lesson_script_write' && i.lessonId && (i.retry === 'safe' || i.retry === 'after_fix') && <button type="button" className={QUIET} disabled={busy || d.isPaused} onClick={() => void again(i)}>Write the script again</button>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {d.repeats.length > 0 && <section className={`${CARD} space-y-1`} aria-label="Rendered too often"><h2 className="text-base font-medium text-slate-900">Rendered too often</h2><ul className="text-sm text-slate-700 space-y-1">{d.repeats.map(r => <li key={r.lessonId}><span className="font-medium">{r.title || 'A lesson'}:</span> {r.next}</li>)}</ul></section>}
      {d.unrebuildable.length > 0 && <section className={`${CARD} space-y-1`} aria-label="Cannot be rebuilt"><h2 className="text-base font-medium text-slate-900">Videos that could not be rebuilt</h2><p className="text-xs text-slate-500">The script this video was made from was not kept.</p><ul className="text-sm text-slate-700">{d.unrebuildable.map(r => <li key={r.lessonId}>{r.title}</li>)}</ul></section>}
      <p className="text-xs text-slate-500">{d.backup.note}</p>
      </>}
    </div>
  );
}

/** The failures data on its own, for the overview (pause state, what failed, what waits). A page that does not answer in the right shape gives null. */
export function useFailures(courseId?: string) {
  const [d, setD] = useState<FailuresData | null>(null);
  const load = useCallback(async () => {
    try { const r = await adminFetch(`/academy/failures${courseId ? `?courseId=${encodeURIComponent(courseId)}` : ''}`) as FailuresData; setD(r?.paused && Array.isArray(r.items) ? r : null); } catch { setD(null); }
  }, [courseId]);
  useEffect(() => { void load(); const t = window.setInterval(() => void load(), 30_000); return () => window.clearInterval(t); }, [load]);
  return { data: d, reload: load };
}

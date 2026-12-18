import { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, RotateCcw, X } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { errorText, incomingApi, type IncomingDetail, type IncomingRow } from '../../components/publish/incomingApi';

const CARD = 'bg-white rounded-xl border border-slate-200 shadow-sm p-4 sm:p-5';
const BTN = 'inline-flex items-center justify-center gap-2 min-h-[40px] px-4 rounded-lg text-sm font-medium disabled:opacity-50';
const PRIMARY = `${BTN} bg-indigo-600 hover:bg-indigo-700 text-white`, QUIET = `${BTN} border border-slate-200 bg-white hover:bg-slate-50 text-slate-700`;
const when = (iso?: string) => { if (!iso) return ''; const d = new Date(iso); return isNaN(+d) ? '' : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };

/** Prod's Incoming courses (P1): the whole course is reviewed here, and approving makes it live. Nothing here edits a lesson: a fix is made on dev and published again (P8). */
export default function IncomingCoursesPage() {
  const [list, setList] = useState<{ incoming: IncomingRow[]; recent: IncomingRow[] } | null>(null);
  const [open, setOpen] = useState<string>('');
  const [error, setError] = useState('');
  const load = useCallback(async () => { try { setList(await incomingApi.incoming()); setError(''); } catch (e) { setError(errorText(e).message); } }, []);
  useEffect(() => { void load(); }, [load]);
  if (error && !list) return <p className="text-sm text-rose-700" role="alert">{error}</p>;
  if (!list) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading</div>;
  return (
    <div className="max-w-4xl mx-auto space-y-5 pb-16">
      <div><h1 className="text-xl font-semibold text-slate-900">Incoming courses</h1><p className="text-sm text-slate-500">Courses sent from the studio wait here. Review the whole course, then approve it to make it live, or send it back with notes.</p></div>
      {list.incoming.length === 0 && <p className="text-sm text-slate-600" role="status">Nothing is waiting.</p>}
      {list.incoming.map(r => (
        <section key={r.id} className={CARD}>
          <button type="button" className="w-full text-left flex flex-wrap items-baseline gap-x-3" onClick={() => setOpen(open === r.id ? '' : r.id)} aria-expanded={open === r.id}>
            <span className="font-medium text-slate-900">{r.title || r.course_id}</span><span className="text-sm text-slate-600">version {r.version}</span><span className="text-xs text-slate-400">sent {when(r.created_at)} by {r.created_by}</span>
          </button>
          {open === r.id && <Review id={r.id} onDone={async () => { setOpen(''); await load(); }} />}
        </section>
      ))}
      {list.recent.length > 0 && (
        <section className={`${CARD} space-y-2`} aria-label="Recent decisions">
          <h2 className="text-base font-medium text-slate-900">Recent</h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {list.recent.map(r => (
              <li key={r.id} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium text-slate-900">{r.title || r.course_id}</span><span className="text-slate-600">v{r.version}</span><span className="text-slate-700">{r.status.replace('_', ' ')}</span><span className="text-xs text-slate-400">{when(r.decided_at || r.created_at)}</span>
                {r.status === 'live' && <button type="button" className="ml-auto text-xs underline text-rose-700 inline-flex items-center gap-1" onClick={async () => { if (!window.confirm('Put the previous version back? The course goes back to how it was before this version.')) return; try { const x = await incomingApi.rollback(r.course_id); toast.success(`Version ${x.version} is live again`); await load(); } catch (e) { toast.error(errorText(e).message); } }}><RotateCcw className="w-3 h-3" aria-hidden /> Roll back</button>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Review({ id, onDone }: { id: string; onDone: () => Promise<void> }) {
  const [d, setD] = useState<IncomingDetail | null>(null);
  const [error, setError] = useState('');
  const [why, setWhy] = useState('');
  const [date, setDate] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { let alive = true; incomingApi.detail(id).then(x => alive && setD(x)).catch(e => alive && setError(errorText(e).message)); return () => { alive = false; }; }, [id]);
  if (error) return <p className="mt-3 text-sm text-rose-700" role="alert">{error}</p>;
  if (!d) return <div className="mt-3 flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Reading the course</div>;
  const block = d.findings.filter(f => f.level === 'block'), warn = d.findings.filter(f => f.level === 'warn');
  const df = d.diff;
  const list = (title: string, items: string[]) => items.length ? <li><span className="font-medium">{title}:</span> {items.slice(0, 8).join(', ')}{items.length > 8 ? `, and ${items.length - 8} more` : ''}</li> : null;
  const act = async (f: () => Promise<unknown>, ok: string) => { setBusy(true); try { await f(); toast.success(ok); await onDone(); } catch (e) { toast.error(errorText(e).message); } finally { setBusy(false); } };
  return (
    <div className="mt-4 space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-slate-900">{df.first ? 'A new course' : `Changes since version ${d.liveVersion ?? 'the live one'}`}</h2>
        {df.empty && !df.first ? <p className="text-sm text-slate-600">Nothing differs from the live version.</p> : (
          <ul className="mt-1 text-sm text-slate-700 space-y-1">
            {df.first && <li>{d.counts.modules} modules, {d.counts.lessons} lessons, {d.counts.quizzes} quizzes, {d.counts.media} files.</li>}
            {df.course.length > 0 && <li><span className="font-medium">Course details:</span> {df.course.map(c => c.field).join(', ')}</li>}
            {!df.first && list('New lessons', df.lessons.added)}{!df.first && list('Changed lessons', df.lessons.changed)}{!df.first && list('Removed lessons (hidden, learners keep their progress)', df.lessons.removed)}{!df.first && list('Moved lessons', df.lessons.moved)}
            {!df.first && list('Modules added', df.modules.added)}{!df.first && list('Modules changed', df.modules.changed)}{!df.first && list('Modules removed', df.modules.removed)}
            {!df.first && list('Quizzes', [...df.quizzes.added.map(x => `${x} (new)`), ...df.quizzes.changed.map(x => `${x} (changed)`), ...df.quizzes.removed.map(x => `${x} (removed)`)])}
            {df.replacedVideos.length > 0 && <li className="text-amber-900">Replaced videos: {df.replacedVideos.join(', ')}. Learners keep lesson completion; where they were in the video starts again.</li>}
          </ul>
        )}
      </div>
      {d.missingMedia.length > 0 && <p className="text-sm text-rose-800 bg-rose-50 rounded-lg p-2" role="alert">{d.missingMedia.length} file{d.missingMedia.length === 1 ? ' has' : 's have'} not arrived. Send the course again from the studio.</p>}
      {block.length > 0 && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900" role="alert"><p className="font-medium">Fix these in the studio, then publish again</p><ul className="list-disc pl-5">{block.map(f => <li key={f.id}>{f.text}</li>)}</ul></div>}
      {warn.length > 0 && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><p className="font-medium">{warn.length} warning{warn.length === 1 ? '' : 's'}: you can approve past them with a reason</p><ul className="list-disc pl-5">{warn.map(f => <li key={f.id}>{f.text}</li>)}</ul>
        <label className="block mt-2 text-xs">One-line reason (kept in the log)<input className="mt-1 w-full rounded-lg border border-amber-300 px-3 py-2 text-sm" value={why} maxLength={200} onChange={e => setWhy(e.target.value)} /></label></div>}
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs text-slate-600">Launch date (optional)<input type="date" className="mt-1 block rounded-lg border border-slate-200 px-3 py-2 text-sm" value={date} onChange={e => setDate(e.target.value)} /></label>
        <button type="button" className={PRIMARY} disabled={busy || block.length > 0 || d.missingMedia.length > 0 || (warn.length > 0 && why.trim().length < 5)}
          onClick={() => void act(() => incomingApi.approve(id, Object.fromEntries(warn.map(f => [f.id, why.trim()])), date ? new Date(`${date}T00:00:00`).toISOString() : undefined), date ? 'Approved: it goes live on its launch date' : 'Approved and live')}><Check className="w-4 h-4" aria-hidden /> Approve{date ? '' : ' and make it live'}</button>
      </div>
      <div className="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-3">
        <label className="flex-1 min-w-[14rem] text-xs text-slate-600">Send it back to the studio with notes<input className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" value={notes} maxLength={600} onChange={e => setNotes(e.target.value)} placeholder="What must be fixed" /></label>
        <button type="button" className={QUIET} disabled={busy || notes.trim().length < 5} onClick={() => void act(() => incomingApi.reject(id, notes), 'Sent back with your notes')}><X className="w-4 h-4" aria-hidden /> Reject</button>
      </div>
    </div>
  );
}

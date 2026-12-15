import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { boardApi, videoFirstApi, memoryApi, filterRows, parseError, type TimelineEvent, type Board, type BoardRow, type FilterKey, type ViewKey } from './discoveryApi';
import { BTN_QUIET, CARD, Chip, INPUT } from './ui';

const VIEWS: [ViewKey, string, string][] = [
  ['everything', 'Everything', 'Text, script and video for each lesson, one lesson at a time or the whole course'],
  ['videos', 'Videos', 'Script, review, render and video, without the lesson text'],
  ['text', 'Lesson text', 'The written lessons and where each stands'],
  ['plan', 'Plan', 'The plan record of every lesson'],
];
const FILTERS: [FilterKey, string][] = [['all', 'All'], ['mine', 'Waiting on me'], ['engine', 'Engine working'], ['stale', 'Out of date'], ['failed', 'Failed or rejected'], ['done', 'Done']];

const TEXT_LABEL = { none: 'No text', short: 'Too short', written: 'Written, not reviewed', reviewed: 'Reviewed', stale: 'Changed since review' } as const;
const VIDEO_LABEL = { none: 'No script', writing: 'Script being written', review: 'Script in review', approved: 'Approved, waiting to render', rendering: 'Rendering', failed: 'Failed', rejected: 'Script rejected', live: 'Video live' } as const;
const tone = (ok: boolean, bad = false): 'green' | 'amber' | 'red' | 'slate' => (bad ? 'red' : ok ? 'green' : 'slate');

type Saved = { view: ViewKey; filter: FilterKey; module: string; lesson: string };
const KEY = (id: string) => `academy:board:${id}`;
const load = (id: string): Saved => { try { return { view: 'everything', filter: 'all', module: '', lesson: '', ...JSON.parse(localStorage.getItem(KEY(id)) || '{}') }; } catch { return { view: 'everything', filter: 'all', module: '', lesson: '' }; } };

/** The board: every lesson of the course on one list (ST-A). The view, the filter and the open lesson are remembered per course (V6). */
export function LessonBoard({ id, courseId }: { id: string; courseId: string | null }) {
  const [board, setBoard] = useState<Board | null>(null);
  const [order, setOrder] = useState<{ kind: string; lessonIds: string[]; text: string }[]>([]);
  const [error, setError] = useState('');
  const [st, setSt] = useState<Saved>(() => load(id));
  const [q, setQ] = useState('');
  const set = (p: Partial<Saved>) => setSt(s => { const n = { ...s, ...p }; try { localStorage.setItem(KEY(id), JSON.stringify(n)); } catch { /* private mode */ } return n; });

  const refresh = useCallback(async () => {
    try { const r = await boardApi.get(id); setBoard(r.board); setOrder(r.order || []); setError(r.error || ''); } catch (e) { setError(parseError(e).message); }
  }, [id]);
  useEffect(() => { void refresh(); window.addEventListener('plan-changes-updated', refresh); return () => window.removeEventListener('plan-changes-updated', refresh); }, [refresh]);

  const rows = useMemo(() => (board ? filterRows(board.rows, { view: st.view, filter: st.filter, module: st.module, q }) : []), [board, st.view, st.filter, st.module, q]);
  if (error && !board) return <p className="text-sm text-rose-700" role="alert">{error} <button className="underline" onClick={() => void refresh()}>Try again</button></p>;
  if (!board) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading the board</div>;
  if (!courseId) return <section className={CARD}><h2 className="text-base font-medium text-slate-900">The board opens once the course exists</h2><p className="text-sm text-slate-500">Create the course from this plan first. Every lesson then shows up here with its text, script and video.</p></section>;

  const c = board.counts;
  const modules = [...new Map(board.rows.map(r => [r.moduleItemId, `${r.moduleNo}. ${r.moduleTitle}`])).entries()];
  const open = board.rows.find(r => r.itemId === st.lesson) || null;
  const idx = open ? rows.findIndex(r => r.itemId === open.itemId) : -1;
  const builder = `/admin/academy/courses/${courseId}?tab=curriculum`;

  return (
    <div className="space-y-4">
      <section className={`${CARD} space-y-3`} aria-label="Course progress">
        <h2 className="text-base font-medium text-slate-900">Lesson board</h2>
        <p className="text-sm text-slate-700" role="status">
          Text: {c.textReviewed} of {c.lessons} reviewed · Scripts: {c.scriptsApproved} of {c.videosWanted} approved · Videos: {c.videosLive} of {c.videosWanted} live
          {c.waitingOnPerson ? ` · ${c.waitingOnPerson} waiting on a person` : ''}{c.outOfDate ? ` · ${c.outOfDate} out of date` : ''}{c.failed ? ` · ${c.failed} failed` : ''}{c.notCreated ? ` · ${c.notCreated} not in the course yet` : ''}
        </p>
        <div role="tablist" aria-label="Views" className="flex flex-wrap gap-1">
          {VIEWS.map(([k, name, help]) => (
            <button key={k} role="tab" aria-selected={st.view === k} title={help} onClick={() => set({ view: k })}
              className={`min-h-[40px] px-3 rounded-lg text-sm border ${st.view === k ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'}`}>{name}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs text-slate-600">Show <select aria-label="Filter lessons" className={`${INPUT} !w-auto inline-block ml-1`} value={st.filter} onChange={e => set({ filter: e.target.value as FilterKey })}>{FILTERS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
          <label className="text-xs text-slate-600">Module <select aria-label="Filter by module" className={`${INPUT} !w-auto inline-block ml-1`} value={st.module} onChange={e => set({ module: e.target.value })}><option value="">All modules</option>{modules.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
          <input aria-label="Search lessons" className={`${INPUT} !w-48`} placeholder="Search lessons" value={q} onChange={e => setQ(e.target.value)} />
          <span className="text-xs text-slate-500 ml-auto">{rows.length} of {board.rows.length} lessons</span>
        </div>
        <p className="text-xs text-slate-500">Every view reads the same records. To edit, open the lesson in the <Link className="underline" to={builder}>course builder</Link>; changes to the plan go through the Changes tab.</p>
      </section>

      {order.length > 0 && (
        <details className={`${CARD} text-sm`} aria-label="Order check">
          <summary className="cursor-pointer font-medium text-slate-900">Order check: {order.length} thing{order.length === 1 ? '' : 's'} to look at</summary>
          <p className="text-xs text-slate-500 mt-1">An idea used before the lesson that teaches it, and lessons that cover almost the same ground. Read from the plan.</p>
          <ul className="mt-2 space-y-1 text-slate-700">{order.map((o, i) => <li key={i}><Chip tone={o.kind === 'ahead' ? 'amber' : 'slate'}>{o.kind === 'ahead' ? 'used too early' : 'overlap'}</Chip> {o.text}</li>)}</ul>
        </details>
      )}

      {open && (
        <LessonDetail courseId={courseId} row={open} pos={idx} total={rows.length} builder={builder} refresh={refresh}
          onPrev={() => idx > 0 && set({ lesson: rows[idx - 1].itemId })} onNext={() => idx >= 0 && idx < rows.length - 1 && set({ lesson: rows[idx + 1].itemId })} onClose={() => set({ lesson: '' })} />
      )}

      {rows.length === 0 ? <p className="text-sm text-slate-500" role="status">No lessons match this filter.</p> : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500 bg-slate-50"><tr>
              <th className="p-2 w-14">No.</th><th className="p-2">Lesson</th>
              {st.view !== 'videos' && st.view !== 'plan' && <th className="p-2">Text</th>}
              {st.view !== 'text' && st.view !== 'plan' && <th className="p-2">Video</th>}
              {st.view === 'plan' && <th className="p-2">Plan record</th>}
              <th className="p-2">Next</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100 align-top">
              {rows.map((r, i) => {
                const prev = rows[i - 1];
                return (
                  <FragmentRow key={r.itemId} showModule={!prev || prev.moduleItemId !== r.moduleItemId} row={r} cols={st.view === 'plan' ? 4 : st.view === 'everything' ? 5 : 4}>
                    <td className="p-2 text-slate-400 tabular-nums">{r.moduleNo}.{r.no}</td>
                    <td className="p-2"><button type="button" className="text-left font-medium text-slate-900 hover:underline" onClick={() => set({ lesson: r.itemId })}>{r.title}</button>
                      {r.outOfDate.text || r.outOfDate.script || r.outOfDate.video ? <div className="mt-1"><Chip tone="amber">Out of date: {[r.outOfDate.text && 'text', r.outOfDate.script && 'script', r.outOfDate.video && 'video'].filter(Boolean).join(', ')}</Chip></div> : null}
                      {st.view === 'text' && r.text.snippet && <p className="mt-1 text-xs text-slate-500 max-w-prose">{r.text.snippet}</p>}
                    </td>
                    {st.view !== 'videos' && st.view !== 'plan' && <td className="p-2"><Chip tone={tone(r.text.state === 'reviewed', r.text.state === 'stale')}>{TEXT_LABEL[r.text.state]}</Chip>{r.text.chars ? <span className="ml-1 text-xs text-slate-400">{r.text.chars} chars</span> : null}</td>}
                    {st.view !== 'text' && st.view !== 'plan' && <td className="p-2">{r.wantVideo ? <Chip tone={tone(r.video.state === 'live', r.video.state === 'failed' || r.video.state === 'rejected')}>{VIDEO_LABEL[r.video.state]}</Chip> : <span className="text-xs text-slate-400">No video planned</span>}</td>}
                    {st.view === 'plan' && <td className="p-2 text-xs text-slate-600 max-w-prose">{r.plan.summary || <span className="text-slate-400">No summary</span>}{r.plan.objectives.length ? <span className="text-slate-400"> · {r.plan.objectives.length} goals</span> : null}{r.plan.keyPoints.length ? <span className="text-slate-400"> · {r.plan.keyPoints.length} key points</span> : null}</td>}
                    <td className="p-2"><span className={r.next.owner === 'person' ? 'text-slate-900' : 'text-slate-500'}>{r.next.label}</span>{r.next.owner === 'engine' && <span className="ml-1 text-xs text-slate-400">(engine)</span>}</td>
                  </FragmentRow>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** A table row, with a module heading row above the first lesson of each module. */
function FragmentRow({ showModule, row, cols, children }: { showModule: boolean; row: BoardRow; cols: number; children: React.ReactNode }) {
  return (
    <>
      {showModule && <tr className="bg-slate-50/70"><th colSpan={cols} scope="colgroup" className="p-2 text-left text-xs font-semibold text-slate-600">Module {row.moduleNo}: {row.moduleTitle}</th></tr>}
      <tr>{children}</tr>
    </>
  );
}

/** One lesson with its plan record, text and video side by side (the Everything view, V4). */
function LessonDetail({ courseId, row: r, pos, total, builder, refresh, onPrev, onNext, onClose }: { row: BoardRow; pos: number; total: number; builder: string; courseId: string; refresh: () => Promise<void>; onPrev: () => void; onNext: () => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [timeline, setTimeline] = useState<TimelineEvent[] | null>(null);
  useEffect(() => { let alive = true; setTimeline(null); if (r.lessonId) memoryApi.timeline(courseId, r.lessonId).then(e => alive && setTimeline(e)).catch(() => alive && setTimeline([])); return () => { alive = false; }; }, [courseId, r.lessonId]);
  const draftText = async () => {
    if (!r.video.scriptId) return;
    let replace = false;
    if (r.text.chars >= 120) { if (!window.confirm('This lesson already has text. Write it again from the script? The current text is kept in the lesson history.')) return; replace = true; }
    setBusy(true);
    try { await videoFirstApi.textFromScript(r.video.scriptId, replace); toast.success('Text drafted from the script', 'It still needs your review before the lesson can go live.'); await refresh(); }
    catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); }
  };
  return (
    <section className={`${CARD} space-y-3`} aria-label={`Lesson ${r.title}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-900 flex-1 min-w-[12rem]">{r.moduleNo}.{r.no} {r.title}</h3>
        <button type="button" className={BTN_QUIET} onClick={onPrev} disabled={pos <= 0} aria-label="Previous lesson"><ChevronLeft className="w-4 h-4" aria-hidden /></button>
        <span className="text-xs text-slate-500 tabular-nums">{pos >= 0 ? `${pos + 1} of ${total}` : 'not in this filter'}</span>
        <button type="button" className={BTN_QUIET} onClick={onNext} disabled={pos < 0 || pos >= total - 1} aria-label="Next lesson"><ChevronRight className="w-4 h-4" aria-hidden /></button>
        <button type="button" className={BTN_QUIET} onClick={onClose}>Close</button>
      </div>
      <p className="text-sm"><span className="font-medium">Next:</span> {r.next.label}{r.next.owner === 'engine' ? ' (engine)' : ''}</p>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-sm">
        <div className="space-y-1"><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Plan</h4>
          <p className="text-slate-700">{r.plan.summary || 'No summary in the plan.'}</p>
          {r.plan.objectives.length > 0 && <ul className="list-disc pl-5 text-slate-600">{r.plan.objectives.map((o, i) => <li key={i}>{o}</li>)}</ul>}
          {r.plan.keyPoints.length > 0 && <><p className="text-xs text-slate-500 pt-1">Key points</p><ul className="list-disc pl-5 text-slate-600">{r.plan.keyPoints.map((o, i) => <li key={i}>{o}</li>)}</ul></>}
        </div>
        <div className="space-y-1"><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Lesson text</h4>
          <Chip tone={tone(r.text.state === 'reviewed', r.text.state === 'stale')}>{TEXT_LABEL[r.text.state]}</Chip>
          <p className="text-slate-600 whitespace-pre-wrap">{r.text.snippet || 'No text yet.'}</p>
          {r.video.scriptId && <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => void draftText()}>{r.text.chars ? 'Write the text again from the script' : 'Draft the text from the script'}</button>}
        </div>
        <div className="space-y-1"><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Video</h4>
          {r.wantVideo ? <Chip tone={tone(r.video.state === 'live', r.video.state === 'failed' || r.video.state === 'rejected')}>{VIDEO_LABEL[r.video.state]}</Chip> : <span className="text-slate-500">No video planned for this lesson.</span>}
          {(r.outOfDate.text || r.outOfDate.script || r.outOfDate.video) && <p className="text-amber-900 text-xs">Out of date: {r.outOfDate.reasons.join('; ')}</p>}
        </div>
      </div>
      <details className="text-sm" open={false}>
        <summary className="cursor-pointer text-slate-600">History of this lesson{timeline ? ` (${timeline.length})` : ''}</summary>
        {timeline === null ? <p className="text-xs text-slate-500 mt-1">Loading</p> : timeline.length === 0 ? <p className="text-xs text-slate-500 mt-1">Nothing has happened to this lesson yet.</p> : (
          <ol className="mt-2 space-y-1.5">
            {timeline.map((e, i) => (
              <li key={i} className="text-xs text-slate-700"><span className="text-slate-400 tabular-nums">{new Date(e.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span> <Chip tone={e.kind === 'rejection' || e.kind === 'feedback' ? 'amber' : 'slate'}>{e.kind}</Chip> {e.who && <span className="font-medium">{e.who}</span>} {e.what}{e.why ? <span className="text-slate-500"> ({e.why})</span> : null}</li>
            ))}
          </ol>
        )}
      </details>
      {r.lessonId && <Link className="text-sm underline text-indigo-700" to={builder}>Open the course builder to edit this lesson</Link>}
    </section>
  );
}

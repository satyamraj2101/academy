import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Loader2, RefreshCw, Star } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { toast } from '../../../lib/toast';
import { parseContent, type IVChapter } from '../../../lib/interactiveVideo';
import { commentsFromLearnerFeedback } from '../../../../functions/api/admin/academy/_videoWorkflow';
import { errorText, mmss, post, stamp, type DraftRow, type LearnerFeedback } from './videoWorkflowApi';
import type { ModuleLite } from './ScriptsPanel';

const CATEGORY: Record<string, string> = { wrong: 'Something is wrong', unclear: 'Hard to understand', typo: 'Spelling or wording', audio_video: 'Sound or picture', idea: 'An idea', love: 'Liked this' };
const TABS = [['new', 'New'], ['in_revision', 'Being improved'], ['done', 'Fixed'], ['dismissed', 'Set aside']] as const;
type Tab = typeof TABS[number][0];

/** What learners said while watching, grouped by lesson. Pick the ones that matter and the AI revises the scenes they were about. */
export function FeedbackInbox({ courseId, modules, onChanged, onReview }: { courseId: string; modules: ModuleLite[]; onChanged: () => void; onReview: (lessonId: string) => void }) {
  const [tab, setTab] = useState<Tab>('new');
  const [items, setItems] = useState<LearnerFeedback[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [drafts, setDrafts] = useState<DraftRow[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [f, d] = await Promise.all([
        adminFetch(`/academy/content-feedback?courseId=${encodeURIComponent(courseId)}`) as Promise<{ items: LearnerFeedback[]; counts: Record<string, number> }>,
        adminFetch(`/academy/video-drafts?courseId=${encodeURIComponent(courseId)}`).catch(() => []) as Promise<DraftRow[]>,
      ]);
      setItems(f.items); setCounts(f.counts || {}); setDrafts(d); setError('');
    } catch (e) { setError(errorText(e, 'The feedback could not be loaded.')); }
  }, [courseId]);
  useEffect(() => { void load(); }, [load]);

  const shown = useMemo(() => (items || []).filter(i => i.status === tab), [items, tab]);
  const byLesson = useMemo(() => {
    const m = new Map<string, LearnerFeedback[]>();
    for (const i of shown) m.set(i.lesson_id, [...(m.get(i.lesson_id) || []), i]);
    return [...m.entries()];
  }, [shown]);
  const draftOf = useMemo(() => new Map(drafts.map(d => [d.lesson_id, d])), [drafts]);
  const chaptersOf = (lessonId: string, videoId?: string | null): IVChapter[] => {
    for (const m of modules) for (const l of m.lessons || []) {
      if (l.id !== lessonId) continue;
      for (const s of l.sections || []) if (s.section_type === 'interactive_video') { const c = parseContent(s.content); if (c && (!videoId || c.videoId === videoId)) return c.chapters; }
    }
    return [];
  };

  const toggle = (id: string) => setPicked(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const triage = async (ids: string[], status: 'new' | 'done' | 'dismissed') => {
    try { await post('/academy/content-feedback', { ids, status }, 'PATCH'); setPicked(new Set()); await load(); } catch (e) { toast.error('Not updated', errorText(e)); }
  };

  /** One revision per lesson: the picked feedback becomes comments on the scenes it was about. */
  const improve = async (lessonId: string, rows: LearnerFeedback[]) => {
    const chosen = rows.filter(r => picked.has(r.id));
    if (!chosen.length) return;
    setBusy(lessonId);
    try {
      const base = draftOf.get(lessonId);
      const comments = commentsFromLearnerFeedback(chosen, chaptersOf(lessonId, chosen[0].video_id).map(c => ({ id: c.id, start: c.start, end: c.end })));
      const canRevise = !!base && ['published', 'review', 'approved', 'rejected', 'failed'].includes(base.status);
      const body = canRevise
        ? { action: 'write', courseId, lessonId, basedOn: base!.id, feedback: comments, feedbackIds: chosen.map(c => c.id) }
        : { action: 'write', courseId, lessonId, note: comments.map(c => c.text).join(' ').slice(0, 1500), feedbackIds: chosen.map(c => c.id) };
      await post('/academy/video-drafts', body);
      toast.success('Revision started', 'A new script version will be ready for your review in a few minutes. Nothing changes for learners until you approve it.');
      setPicked(new Set()); await load(); onChanged();
    } catch (e) { toast.error('Could not start the revision', errorText(e)); } finally { setBusy(''); }
  };

  if (error) return <p className="p-6 text-sm text-rose-700" role="alert">{error}</p>;
  if (!items) return <div className="p-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-slate-400" aria-label="Loading" /></div>;

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-4 sm:px-6 pt-4 border-b border-slate-200 bg-slate-50">
        <p className="text-sm text-slate-700 max-w-3xl">Learners send feedback from the lesson page. Tick what you want acted on and choose Improve: the AI rewrites only the scenes the feedback was about, and you review the new version before it replaces the video.</p>
        <div role="tablist" aria-label="Feedback status" className="mt-3 flex gap-1 overflow-x-auto">
          {TABS.map(([k, label]) => (
            <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => { setTab(k); setPicked(new Set()); }} className={`min-h-[40px] px-3 text-sm whitespace-nowrap border-b-2 ${tab === k ? 'border-indigo-600 text-slate-900 font-medium' : 'border-transparent text-slate-600'}`}>
              {label} <span className="tabular-nums text-slate-500">{counts[k] || 0}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
        {!byLesson.length && <p className="py-8 text-center text-sm text-slate-500">{tab === 'new' ? 'No new feedback. When a learner sends some, it appears here.' : 'Nothing here.'}</p>}
        {byLesson.map(([lessonId, rows]) => {
          const n = rows.filter(r => picked.has(r.id)).length, d = draftOf.get(lessonId);
          return (
            <section key={lessonId} className="rounded-xl border border-slate-200 bg-white">
              <header className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center gap-2 justify-between">
                <h3 className="text-sm font-semibold text-slate-900">{rows[0].lesson_title} <span className="font-normal text-slate-500">· {rows.length}</span></h3>
                {tab === 'new' && (
                  <button type="button" onClick={() => improve(lessonId, rows)} disabled={!n || busy === lessonId} className="min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-50">
                    {busy === lessonId ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="w-4 h-4" aria-hidden="true" />} Improve the lesson from {n || 'the'} ticked
                  </button>
                )}
                {tab === 'in_revision' && d?.status === 'review' && <button type="button" onClick={() => onReview(lessonId)} className="min-h-[40px] px-3 rounded-lg border border-slate-300 text-sm font-medium">Review the new script</button>}
              </header>
              <ul className="divide-y divide-slate-100">
                {rows.map(r => (
                  <li key={r.id} className="px-4 py-3 flex gap-3">
                    {tab === 'new' && <input type="checkbox" checked={picked.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select feedback from ${r.user_name}`} className="mt-1 w-5 h-5 shrink-0" />}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-slate-900 whitespace-pre-line">{r.message}</p>
                      <p className="mt-1 text-xs text-slate-500 flex flex-wrap items-center gap-x-2">
                        <span className={r.category === 'love' ? 'text-emerald-800' : r.category === 'wrong' ? 'text-rose-800' : ''}>{CATEGORY[r.category] || r.category}</span>
                        {r.video_time != null && <span>at {mmss(r.video_time)}</span>}
                        {r.rating ? <span className="inline-flex items-center gap-0.5"><Star className="w-3 h-3 fill-amber-400 text-amber-400" aria-hidden="true" />{r.rating}</span> : null}
                        <span>{r.user_name} · {stamp(r.created_at)}</span>
                      </p>
                    </div>
                    {tab === 'new' && <button type="button" onClick={() => triage([r.id], 'dismissed')} className="self-start text-xs text-slate-500 hover:text-slate-800 px-2 py-1">Set aside</button>}
                    {tab === 'in_revision' && <button type="button" onClick={() => triage([r.id], 'done')} className="self-start inline-flex items-center gap-1 text-xs text-emerald-800 px-2 py-1"><CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Mark fixed</button>}
                    {(tab === 'dismissed' || tab === 'done') && <button type="button" onClick={() => triage([r.id], 'new')} className="self-start text-xs text-slate-500 hover:text-slate-800 px-2 py-1">Move back to new</button>}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

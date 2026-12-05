import { useEffect, useMemo, useState } from 'react';
import { Clapperboard } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { openVideoStudio } from './VideoStudio';

interface LessonLite { id: string; title: string; sections?: { section_type: string; content: string }[] }
interface ModuleLite { lessons?: LessonLite[] }
interface Row { id: string; status: string; lesson_id: string; error?: string | null; created_at: string; progress?: { step?: string } | null }

export const MIN_TEXT = 120; // the video script needs this much lesson text to work from

/** Lessons that have no video and enough saved text to make one from. */
export function lessonsNeedingVideo(modules: ModuleLite[]): { ready: LessonLite[]; noText: LessonLite[] } {
  const ready: LessonLite[] = [], noText: LessonLite[] = [];
  for (const m of modules) for (const l of m.lessons || []) {
    const secs = l.sections || [];
    if (secs.some(s => s.section_type === 'interactive_video')) continue;
    const chars = secs.filter(s => s.section_type === 'markdown').reduce((n, s) => n + (s.content || '').replace(/\s+/g, ' ').trim().length, 0);
    (chars >= MIN_TEXT ? ready : noText).push(l);
  }
  return { ready, noText };
}

/** Latest job per lesson among those started for this batch. */
export function summarise(rows: Row[], ids: string[], since: number) {
  const latest = new Map<string, Row>();
  for (const r of rows) {
    if (!ids.includes(r.lesson_id) || Date.parse(r.created_at) < since) continue;
    const have = latest.get(r.lesson_id);
    if (!have || r.created_at > have.created_at) latest.set(r.lesson_id, r);
  }
  const all = [...latest.values()];
  const count = (st: string[]) => all.filter(r => st.includes(r.status)).length;
  return { total: ids.length, done: count(['done']), failed: count(['failed', 'cancelled']), running: count(['running']), queued: count(['queued']) + (ids.length - all.length), failures: all.filter(r => r.status === 'failed') };
}

interface DraftLite { status: string }

/** The course's video pipeline in one line, and the way into the Video Studio. Nothing is written or rendered from here: the studio asks the questions first. */
export function CourseVideosBar({ courseId, modules, onDone }: { courseId: string; modules: ModuleLite[]; onDone: () => void }) {
  const { ready, noText } = useMemo(() => lessonsNeedingVideo(modules), [modules]);
  const [drafts, setDrafts] = useState<DraftLite[] | null>(null);
  const [feedbackNew, setFeedbackNew] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = () => {
      adminFetch(`/academy/video-drafts?courseId=${encodeURIComponent(courseId)}`).then(r => alive && setDrafts(r as DraftLite[])).catch(() => alive && setDrafts([]));
      adminFetch(`/academy/content-feedback?courseId=${encodeURIComponent(courseId)}&status=new`).then((r: any) => alive && setFeedbackNew(r?.counts?.new || 0)).catch(() => {});
    };
    load();
    const t = window.setInterval(load, 15000);
    return () => { alive = false; clearInterval(t); };
  }, [courseId]);
  const published = drafts?.filter(d => d.status === 'published').length || 0;
  const [seen, setSeen] = useState<number | null>(null);
  useEffect(() => { if (drafts === null) return; if (seen !== null && published > seen) onDone(); setSeen(published); }, [published]); // eslint-disable-line react-hooks/exhaustive-deps

  const count = (st: string[]) => drafts?.filter(d => st.includes(d.status)).length || 0;
  const review = count(['review']), busy = count(['writing', 'rendering', 'approved']);
  if (!ready.length && !noText.length && !drafts?.length && !feedbackNew) return null;

  const parts = [
    review ? `${review} script${review === 1 ? '' : 's'} waiting for your review` : '',
    busy ? `${busy} being written or made` : '',
    ready.length ? `${ready.length} lesson${ready.length === 1 ? '' : 's'} without a video` : '',
    feedbackNew ? `${feedbackNew} new learner feedback` : '',
  ].filter(Boolean);

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4 flex flex-wrap items-center gap-3 justify-between">
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-sm font-medium text-slate-900"><Clapperboard className="w-4 h-4" aria-hidden="true" /> Videos for this course</p>
        <p className="mt-0.5 text-xs text-slate-600">{parts.length ? `${parts.join(' · ')}.` : 'All lessons with enough text have a video.'} You answer questions first, review each script, and approve before any video is made.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {feedbackNew > 0 && <button type="button" onClick={() => openVideoStudio({ tab: 'feedback' })} className="min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-800 hover:bg-slate-50">Learner feedback</button>}
        <button type="button" onClick={() => openVideoStudio({ tab: review ? 'scripts' : 'brief' })} className="min-h-[44px] inline-flex items-center gap-2 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium">{review ? 'Review scripts' : 'Plan videos'}</button>
      </div>
    </div>
  );
}

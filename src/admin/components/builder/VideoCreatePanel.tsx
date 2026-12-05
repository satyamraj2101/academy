import { useCallback, useEffect, useRef, useState } from 'react';
import { Clapperboard, Loader2, TriangleAlert } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { toast } from '../../../lib/toast';
import { openVideoStudio } from './VideoStudio';
import { STATUS_LABEL, TONE_CLASS, type DraftRow } from './videoWorkflowApi';

interface Props {
  courseId: string;
  lessonId: string;
  /** Called with the new video's data once it is live, so the editor shows it and a later Save keeps it. */
  onCreated: (videoJson: string) => void;
}

const POLL_MS = 6000;

/** "This lesson has no video yet": the way in is the Video Studio, where the creator answers questions, reviews the written script and approves it. Nothing renders from here. */
export function VideoCreatePanel({ courseId, lessonId, onCreated }: Props) {
  const [latest, setLatest] = useState<DraftRow | null | undefined>(undefined);
  const attached = useRef<string>('');
  const busy = latest?.status === 'writing' || latest?.status === 'rendering' || latest?.status === 'approved';

  const attach = useCallback(async (videoId: string) => {
    try {
      const res = await adminFetch(`/academy/courses/${encodeURIComponent(courseId)}/structure`) as any;
      for (const m of res.structure || []) {
        const lesson = (m.lessons || []).find((l: any) => l.id === lessonId);
        const sec = (lesson?.sections || []).find((s: any) => { if (s.section_type !== 'interactive_video') return false; try { return JSON.parse(s.content).videoId === videoId; } catch { return false; } });
        if (sec) { onCreated(sec.content); toast.success('Video created', 'It is now part of this lesson.'); return; }
      }
      toast.error('The video was made but could not be shown here', 'Reload the lesson to see it.');
    } catch (e: any) {
      toast.error('The video was made but could not be shown here', e?.message || 'Reload the lesson to see it.');
    }
  }, [courseId, lessonId, onCreated]);

  const load = useCallback(async () => {
    try {
      const rows = await adminFetch(`/academy/video-drafts?lessonId=${encodeURIComponent(lessonId)}`) as DraftRow[];
      const cur = rows.find(r => r.status !== 'superseded') || null;
      setLatest(cur);
      if (cur?.status === 'published' && cur.video_id && attached.current !== cur.id) { attached.current = cur.id; void attach(cur.video_id); }
    } catch { setLatest(null); }
  }, [lessonId, attach]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!busy) return;
    const t = window.setInterval(() => { void load(); }, POLL_MS);
    return () => clearInterval(t);
  }, [busy, load]);

  const st = STATUS_LABEL[latest?.status || 'none'];
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
      <p className="flex items-center gap-1.5 text-sm font-medium text-slate-900"><Clapperboard className="w-4 h-4" aria-hidden="true" /> This lesson has no video yet</p>
      <p className="mt-0.5 text-xs text-slate-600">First you answer a few questions so the video is accurate. The AI then writes a script from your answers and the saved lesson text. You read it, change any scene you want, and approve it. Only then is the video made, which takes about 8 to 25 minutes. Click Save Content first if you edited the text.</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {latest !== undefined && <span className={`text-xs font-medium px-2 py-1 rounded-md ${TONE_CLASS[st.tone]}`}>{st.label}</span>}
        {busy && <span className="inline-flex items-center gap-2 text-xs text-slate-600" role="status"><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> You can leave this page; it will be here when you return.</span>}
        {latest?.status === 'review' ? (
          <button type="button" onClick={() => openVideoStudio({ tab: 'scripts', lessonId })} className="min-h-[44px] px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium">Review the script</button>
        ) : !busy && (
          <button type="button" onClick={() => openVideoStudio({ tab: 'brief', lessonId })} className="min-h-[44px] px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium">{latest ? 'Open the video studio' : 'Answer questions and write the script'}</button>
        )}
      </div>
      {latest?.status === 'failed' && latest.error && <p className="mt-2 flex items-start gap-1.5 text-xs text-rose-700" role="alert"><TriangleAlert className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" /> The last try failed: {latest.error}</p>}
    </div>
  );
}

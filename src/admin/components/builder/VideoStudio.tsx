import { useEffect, useRef, useState } from 'react';
import { ClipboardList, MessageSquareText, Mic, PenLine, X } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { CourseBriefPanel } from './CourseBriefPanel';
import { ScriptsPanel, type ModuleLite } from './ScriptsPanel';
import { FeedbackInbox } from './FeedbackInbox';
import { CourseVoicePanel } from './CourseVoicePanel';
import { ModalAccountSelect } from './ModalAccountSelect';
import type { BriefProgress } from './videoWorkflowApi';

export type StudioTab = 'brief' | 'scripts' | 'feedback' | 'voice';
export const OPEN_STUDIO = 'open-video-studio';
export interface OpenStudio { tab?: StudioTab; lessonId?: string }

/** Any screen can ask for the studio: `openVideoStudio({ tab: 'scripts', lessonId })`. The host below listens for it. */
export const openVideoStudio = (d: OpenStudio = {}) => window.dispatchEvent(new CustomEvent<OpenStudio>(OPEN_STUDIO, { detail: d }));

const TABS: { key: StudioTab; label: string; icon: typeof PenLine }[] = [
  { key: 'brief', label: '1. Questions', icon: ClipboardList },
  { key: 'scripts', label: '2. Scripts and videos', icon: PenLine },
  { key: 'feedback', label: '3. Learner feedback', icon: MessageSquareText },
  { key: 'voice', label: 'Voice and pronunciation', icon: Mic },
];

/** The place a course's videos are planned, written, reviewed and improved: one full-screen window with three steps. */
export function VideoStudioHost({ courseId, modules, onChanged }: { courseId: string; modules: ModuleLite[]; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<StudioTab>('brief');
  const [lessonId, setLessonId] = useState<string | undefined>();
  const [brief, setBrief] = useState<BriefProgress | null>(null);
  const [newFeedback, setNewFeedback] = useState(0);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<OpenStudio>).detail || {};
      setTab(d.tab || 'brief'); setLessonId(d.lessonId); setOpen(true);
    };
    window.addEventListener(OPEN_STUDIO, h);
    return () => window.removeEventListener(OPEN_STUDIO, h);
  }, []);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', esc);
    adminFetch(`/academy/course-brief?courseId=${encodeURIComponent(courseId)}`).then((r: any) => setBrief(r?.progress || null)).catch(() => {});
    adminFetch(`/academy/content-feedback?courseId=${encodeURIComponent(courseId)}&status=new`).then((r: any) => setNewFeedback(r?.counts?.new || 0)).catch(() => {});
    return () => window.removeEventListener('keydown', esc);
  }, [open, courseId]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex sm:p-4" role="dialog" aria-modal="true" aria-label="Video studio">
      <div className="bg-white sm:rounded-xl w-full max-w-6xl mx-auto flex flex-col overflow-hidden shadow-lg">
        <div className="px-4 sm:px-6 pt-3 border-b border-slate-200 flex items-start justify-between gap-3">
          <div role="tablist" aria-label="Steps" className="flex gap-1 overflow-x-auto">
            {TABS.map(t => (
              <button key={t.key} role="tab" type="button" aria-selected={tab === t.key} onClick={() => { setTab(t.key); if (t.key !== 'scripts') setLessonId(undefined); }}
                className={`min-h-[44px] px-3 inline-flex items-center gap-2 text-sm whitespace-nowrap border-b-2 ${tab === t.key ? 'border-indigo-600 text-slate-900 font-medium' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>
                <t.icon className="w-4 h-4" aria-hidden="true" /> {t.label}{t.key === 'feedback' && newFeedback > 0 ? <span className="tabular-nums text-xs rounded-full bg-indigo-600 text-white px-1.5">{newFeedback}</span> : null}
              </button>
            ))}
          </div>
          <div className="flex items-start gap-2">
            <ModalAccountSelect colab className="hidden sm:inline-flex pt-1" />
            <button ref={closeRef} type="button" onClick={() => setOpen(false)} aria-label="Close the video studio" className="p-2 text-slate-500 hover:text-slate-900"><X className="w-5 h-5" /></button>
          </div>
        </div>
        <div className="flex-1 min-h-0">
          {tab === 'brief' && <CourseBriefPanel courseId={courseId} onProgress={setBrief} focusLessonId={lessonId} />}
          {tab === 'scripts' && <ScriptsPanel courseId={courseId} modules={modules} brief={brief} onNeedBrief={() => setTab('brief')} onChanged={onChanged} openLessonId={lessonId} />}
          {tab === 'voice' && <CourseVoicePanel courseId={courseId} />}
          {tab === 'feedback' && <FeedbackInbox courseId={courseId} modules={modules} onChanged={onChanged} onReview={(id) => { setLessonId(id); setTab('scripts'); }} />}
        </div>
      </div>
    </div>
  );
}

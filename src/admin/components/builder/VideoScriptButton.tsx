import { useState } from 'react';
import { Loader2, ScrollText } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { toast } from '../../../lib/toast';
import { openVideoStudio } from './VideoStudio';
import { errorText, post, type DraftRow } from './videoWorkflowApi';

/**
 * Every video block can show its script. A video made through the studio already has its script kept as a draft; a video made earlier only has
 * the address of its script file, so the first click reads that file and keeps it as a draft. Then the studio opens on it, where the words can be
 * edited and a new version made.
 */
export function VideoScriptButton({ lessonId, videoId }: { lessonId: string; videoId?: string }) {
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    try {
      const drafts = await adminFetch(`/academy/video-drafts?lessonId=${encodeURIComponent(lessonId)}`) as DraftRow[];
      const have = drafts.some(d => d.status === 'review' || (d.status === 'published' && (!videoId || d.video_id === videoId)) );
      if (!have) await post('/academy/video-drafts', { action: 'import', lessonId });
      openVideoStudio({ tab: 'scripts', lessonId });
    } catch (e) { toast.error('The script could not be opened', errorText(e)); } finally { setBusy(false); }
  };
  return (
    <button type="button" onClick={() => void open()} disabled={busy} className="inline-flex items-center gap-2 min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60">
      {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <ScrollText className="w-4 h-4" aria-hidden="true" />} Script and languages
    </button>
  );
}

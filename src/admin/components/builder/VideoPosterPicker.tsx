// X10: the picture learners see before a lesson video plays, taken from one of the script's scenes.
// The frame is drawn from the video in the browser, saved as a picture in the course files, and kept in the video block (saved with the lesson).
import { useMemo, useRef, useState } from 'react';
import { ImageIcon, Loader2 } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { toast } from '../../../lib/toast';
import { posterTimeIn, suggestPosterAt } from '../../../../functions/api/academy/_interactiveVideo';

interface Scene { id: string; title: string; start: number; end: number; keyPoint?: string | null }
interface Props { video: { src: string; title?: string; duration: number; chapters?: Scene[]; poster?: string | null; posterAt?: number | null }; onChange: (poster: { poster: string; posterAt: number } | null) => void }

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** One frame of a video as a JPEG, drawn at `at` seconds. The video must be on this site, or a canvas refuses to read it. */
export function grabFrame(src: string, at: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.muted = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'; v.src = src;
    const fail = () => reject(new Error('The video could not be read here.'));
    v.onerror = fail;
    v.onloadedmetadata = () => { v.currentTime = Math.min(at, Math.max(0, v.duration - 0.1)); };
    v.onseeked = () => {
      try {
        const c = document.createElement('canvas');
        c.width = v.videoWidth || 1280; c.height = v.videoHeight || 720;
        c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
        c.toBlob(b => (b ? resolve(b) : fail()), 'image/jpeg', 0.85);
      } catch { fail(); }
    };
  });
}

export function VideoPosterPicker({ video, onChange }: Props) {
  const scenes = video.chapters || [];
  const suggested = useMemo(() => suggestPosterAt({ chapters: scenes as any, duration: video.duration }), [scenes, video.duration]);
  const [sceneId, setSceneId] = useState(suggested.chapterId || '');
  const [busy, setBusy] = useState(false);
  const keyRef = useRef(0);
  const scene = scenes.find(s => s.id === sceneId);
  const at = scene ? posterTimeIn(scene) : suggested.at;

  const take = async () => {
    setBusy(true); const k = ++keyRef.current;
    try {
      const blob = await grabFrame(video.src, at);
      const form = new FormData();
      form.append('file', new File([blob], `${(video.title || 'video').replace(/[^\w-]+/g, '-').slice(0, 40)}-poster.jpg`, { type: 'image/jpeg' }));
      const { url } = await adminFetch('/academy/upload', { method: 'POST', body: form }) as { url: string };
      if (k === keyRef.current) { onChange({ poster: url, posterAt: at }); toast.success('Poster frame set', 'Save the lesson to keep it.'); }
    } catch (e) { toast.error('Could not take the frame', (e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="rounded-lg border border-slate-200 p-3 space-y-2">
      <p className="flex items-center gap-1.5 text-sm font-medium text-slate-800"><ImageIcon className="w-4 h-4 text-slate-500" aria-hidden /> Poster frame</p>
      <p className="text-xs text-slate-500">The picture learners see before they press play. Learners jump between scenes from the video's chapter list.</p>
      {video.poster && <img src={video.poster} alt={`Poster frame of ${video.title || 'the video'}`} className="w-48 rounded border border-slate-200" />}
      <div className="flex flex-col sm:flex-row gap-2">
        <label className="text-xs text-slate-600 flex-1">Take it from the scene
          <select className="mt-1 w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 text-sm" value={sceneId} onChange={e => setSceneId(e.target.value)}>
            {scenes.map((s, i) => <option key={s.id} value={s.id}>{i + 1}. {s.title} ({clock(s.start)}){s.id === suggested.chapterId ? ', suggested' : ''}</option>)}
          </select>
        </label>
        <div className="flex gap-2 sm:self-end">
          <button type="button" onClick={() => void take()} disabled={busy} className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg border border-slate-200 bg-white text-sm hover:bg-slate-50 disabled:opacity-50">
            {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} {video.poster ? 'Use this scene instead' : 'Use this scene'}
          </button>
          {video.poster && <button type="button" onClick={() => onChange(null)} className="min-h-[36px] px-3 rounded-lg text-sm text-slate-600 hover:text-rose-700">Remove</button>}
        </div>
      </div>
      <p className="text-xs text-slate-500">The frame is taken {clock(at)} into the video.</p>
    </div>
  );
}

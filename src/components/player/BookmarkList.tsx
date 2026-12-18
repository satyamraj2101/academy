import { useEffect, useState } from 'react';
import { Bookmark as BookmarkIcon, Trash2 } from 'lucide-react';
import { addBookmark, loadBookmarks, removeBookmark, saveBookmarks, type Bookmark } from '../../lib/playerPrefs';
import { requestSeek, useVideoClock } from '../../lib/videoClock';
import { clock } from '../../../functions/api/academy/_lessonCompletion';

/** The learner's own bookmarks for one lesson, under their notes. A bookmark at a video moment jumps the video back there. */
export function BookmarkList({ userId, lessonId, hasVideo, addSignal }: { userId?: string | null; lessonId: string; hasVideo: boolean; /** Bumps when the B shortcut is pressed. */ addSignal: number }) {
  const [list, setList] = useState<Bookmark[]>(() => loadBookmarks(userId, lessonId));
  const [label, setLabel] = useState('');
  const vc = useVideoClock();
  const time = hasVideo && vc.lessonId === lessonId ? vc.time : null;
  useEffect(() => { setList(loadBookmarks(userId, lessonId)); setLabel(''); }, [userId, lessonId]);
  const update = (next: Bookmark[]) => { setList(next); saveBookmarks(userId, lessonId, next); };
  const add = () => { update(addBookmark(list, time, label)); setLabel(''); };
  // The B shortcut adds one straight away, with the moment as its name.
  useEffect(() => { if (addSignal > 0) setList(cur => { const next = addBookmark(cur, time, ''); saveBookmarks(userId, lessonId, next); return next; }); }, [addSignal]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section aria-label="Bookmarks" className="border-t border-slate-200 p-4 dark:border-slate-800">
      <h5 className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-white"><BookmarkIcon className="h-4 w-4 text-slate-500" aria-hidden="true" />Bookmarks</h5>
      <form onSubmit={e => { e.preventDefault(); add(); }} className="flex gap-2">
        <input value={label} onChange={e => setLabel(e.target.value)} maxLength={120} aria-label="Bookmark name" placeholder={time !== null ? `Name this moment (${clock(time)})` : 'Name this place'}
          className="h-11 min-w-0 flex-1 rounded-control border border-slate-300 bg-transparent px-3 text-sm text-slate-800 placeholder-slate-400 dark:border-slate-700 dark:text-slate-200" />
        <button type="submit" className="h-11 shrink-0 rounded-control bg-slate-900 px-4 text-sm font-medium text-white dark:bg-white dark:text-slate-900">Add</button>
      </form>
      {list.length === 0 ? <p className="mt-3 text-sm text-slate-500">Nothing bookmarked yet. Press B in the lesson to mark the moment you are at.</p> : (
        <ul className="mt-2 divide-y divide-slate-200 dark:divide-slate-800">
          {list.map(b => (
            <li key={b.id} className="flex items-center gap-1">
              <button onClick={() => b.time !== null && requestSeek({ lessonId, time: b.time })} disabled={b.time === null} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left text-sm disabled:cursor-default">
                <span className="tabular w-12 shrink-0 font-mono text-xs text-slate-500">{b.time === null ? 'Notes' : clock(b.time)}</span>
                <span className="truncate text-slate-800 dark:text-slate-200">{b.label}</span>
              </button>
              <button onClick={() => update(removeBookmark(list, b.id))} aria-label={`Remove bookmark: ${b.label}`} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

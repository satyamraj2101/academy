// What the lesson player remembers on this device (playback speed, bookmarks) and the small pure rules behind its keyboard
// shortcuts, section frame and locked-lesson messages. Caption size and text size live in readingPrefs.ts. Everything here is unit-tested.
import { clock } from '../../functions/api/academy/_lessonCompletion';

export const SPEED_KEY = 'spotclm:player:speed';
export const OUTLINE_KEY = 'spotclm:player:outline';
const ALLOWED_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

/** The saved playback speed, or 1 when nothing usable is saved. */
export function loadSpeed(): number {
  try { const n = Number(localStorage.getItem(SPEED_KEY)); return ALLOWED_SPEEDS.includes(n) ? n : 1; } catch { return 1; }
}
export function saveSpeed(rate: number) {
  try { localStorage.setItem(SPEED_KEY, String(rate)); } catch { /* private mode: it lasts for this visit only */ }
}

/** Whether the outline column is open on a wide screen. Open unless the learner collapsed it. */
export const loadOutlineOpen = (): boolean => { try { return localStorage.getItem(OUTLINE_KEY) !== 'closed'; } catch { return true; } };
export const saveOutlineOpen = (open: boolean) => { try { localStorage.setItem(OUTLINE_KEY, open ? 'open' : 'closed'); } catch { /* not remembered */ } };

// ---- bookmarks: private to the learner, per lesson, kept on this device ----
export interface Bookmark { id: string; /** Seconds into the video, or null when it marks a place in the notes. */ time: number | null; label: string; createdAt: number }
export const bookmarkKey = (userId: string | null | undefined, lessonId: string) => `spotclm:bookmarks:${userId || 'anon'}:${lessonId}`;
const MAX_BOOKMARKS = 50;

export function parseBookmarks(raw: string | null): Bookmark[] {
  try {
    const v = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(v)) return [];
    return v
      .filter(b => b && typeof b.id === 'string' && typeof b.label === 'string' && (b.time === null || Number.isFinite(b.time)))
      .map(b => ({ id: b.id, time: b.time === null ? null : Math.max(0, Math.floor(b.time)), label: b.label.slice(0, 120), createdAt: Number(b.createdAt) || 0 }))
      .slice(0, MAX_BOOKMARKS);
  } catch { return []; }
}
export const loadBookmarks = (userId: string | null | undefined, lessonId: string): Bookmark[] => {
  try { return parseBookmarks(localStorage.getItem(bookmarkKey(userId, lessonId))); } catch { return []; }
};
export const saveBookmarks = (userId: string | null | undefined, lessonId: string, list: Bookmark[]) => {
  try { localStorage.setItem(bookmarkKey(userId, lessonId), JSON.stringify(list.slice(0, MAX_BOOKMARKS))); } catch { /* not remembered */ }
};
/** Adds a bookmark, ordered by video time (place-in-notes ones last). Marking the same second twice keeps one. */
export function addBookmark(list: Bookmark[], time: number | null, label: string, now = Date.now()): Bookmark[] {
  const t = time === null ? null : Math.max(0, Math.floor(time));
  if (t !== null && list.some(b => b.time === t)) return list;
  const text = label.trim().slice(0, 120) || (t === null ? 'Marked place' : `At ${clock(t)}`);
  const next = [...list, { id: `${now}-${list.length}`, time: t, label: text, createdAt: now }];
  return next.sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity)).slice(0, MAX_BOOKMARKS);
}
export const removeBookmark = (list: Bookmark[], id: string) => list.filter(b => b.id !== id);

// ---- keyboard shortcuts ----
export type ShortcutAction = 'toggle' | 'back' | 'forward' | 'next-section' | 'help' | 'panel' | 'bookmark';
export const SHORTCUTS: { keys: string; does: string }[] = [
  { keys: 'Space', does: 'Play or pause the video' },
  { keys: '← / →', does: 'Back or forward 5 seconds' },
  { keys: 'N', does: 'Jump to the next section' },
  { keys: 'B', does: 'Bookmark this moment' },
  { keys: '/', does: 'Open or close Ask Soomy' },
  { keys: '?', does: 'Show this list' },
];

/** Which player action a key press means, or null. Typing in a field, and pressing a button or link with Space, are never shortcuts. */
export function shortcutFor(e: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; target?: unknown }): ShortcutAction | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  const t = e.target as { tagName?: string; isContentEditable?: boolean; closest?: (s: string) => unknown } | null;
  const tag = String(t?.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t?.isContentEditable) return null;
  const onControl = tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY' || !!t?.closest?.('[role="dialog"],[role="menu"],[role="slider"]');
  switch (e.key) {
    case ' ': return onControl ? null : 'toggle';
    case 'ArrowLeft': return 'back';
    case 'ArrowRight': return 'forward';
    case 'n': case 'N': return 'next-section';
    case 'b': case 'B': return 'bookmark';
    case '/': return 'panel';
    case '?': return 'help';
    default: return null;
  }
}

// ---- the section frame: one look for every kind of section ----
export type SectionKind = 'video' | 'reading' | 'quiz' | 'assignment' | 'exercise' | 'image' | 'slides' | 'check';
export const SECTION_LABEL: Record<SectionKind, string> = { video: 'Video', reading: 'Reading', quiz: 'Quiz', assignment: 'Assignment', exercise: 'Exercise', image: 'Picture', slides: 'Slides', check: 'Check' };
/** Plain estimates, so the frame can say how long a section takes. Reading is 200 words a minute. */
export function sectionMinutes(kind: SectionKind, o: { text?: string; videoMinutes?: number } = {}): number {
  if (kind === 'reading') { const words = (o.text || '').trim().split(/\s+/).filter(Boolean).length; return words ? Math.max(1, Math.round(words / 200)) : 0; }
  if (kind === 'video') return Math.max(0, Math.round(o.videoMinutes || 0));
  return ({ quiz: 5, assignment: 15, exercise: 10, slides: 3, check: 1, image: 0 } as Record<string, number>)[kind] || 0;
}
export const minutesLabel = (m: number) => (m > 0 ? `${m} min` : '');

// ---- the time gate and locked lessons ----
/** What the Next button says while the time gate is still running. */
export const nextUnlocksIn = (secondsLeft: number) => `Next unlocks in ${clock(secondsLeft)}`;

/** For a lesson the learner cannot open yet: the first earlier lesson still to finish, in a sentence. Null when it is open. */
export function finishFirstText(lessons: { id: string; title: string; completed: boolean; isPreview?: boolean }[], lessonId: string): { title: string; id: string; sentence: string } | null {
  const at = lessons.findIndex(l => l.id === lessonId);
  if (at < 0) return null;
  const me = lessons[at];
  if (me.completed || me.isPreview) return null;
  const blocker = lessons.slice(0, at).find(l => !l.completed);
  return blocker ? { id: blocker.id, title: blocker.title, sentence: `Finish "${blocker.title}" first. This lesson opens right after.` } : null;
}

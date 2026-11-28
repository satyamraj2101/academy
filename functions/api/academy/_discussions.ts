// Rules for lesson Q&A posts. Pure, so they are unit-tested and shared by the endpoint and the player.

export const MAX_MESSAGE = 4000;
export const MAX_VIDEO_SECONDS = 4 * 3600;

/** A moment in the video, in seconds, rounded to a tenth. Null when it is missing or not a believable time. */
export function cleanVideoTime(x: unknown): number | null {
  if (x === null || x === undefined || x === '') return null;
  const n = typeof x === 'number' ? x : Number(x);
  if (!Number.isFinite(n) || n < 0 || n > MAX_VIDEO_SECONDS) return null;
  return Math.round(n * 10) / 10;
}

/** The video a time belongs to: the video's own id, kept short and plain. */
export function cleanVideoId(x: unknown): string | null {
  return typeof x === 'string' && /^[\w.-]{1,80}$/.test(x) ? x : null;
}

/** A moment only makes sense on a question or comment of its own, not on a reply in someone else's thread. */
export function postTiming(input: { parentId?: unknown; videoTime?: unknown; videoId?: unknown }): { videoTime: number | null; videoId: string | null } {
  if (input.parentId) return { videoTime: null, videoId: null };
  const videoTime = cleanVideoTime(input.videoTime);
  return videoTime === null ? { videoTime: null, videoId: null } : { videoTime, videoId: cleanVideoId(input.videoId) };
}

export type ThreadOrder = 'newest' | 'time';
/** Orders top-level posts: oldest first as stored, or by the moment in the video (posts without a moment after the timed ones). */
export function orderThreads<T extends { video_time?: number | null; created_at: string }>(threads: T[], order: ThreadOrder): T[] {
  if (order === 'newest') return [...threads].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
  return [...threads].sort((a, b) => {
    const ta = a.video_time ?? Infinity, tb = b.video_time ?? Infinity;
    return ta === tb ? (a.created_at < b.created_at ? -1 : 1) : ta - tb;
  });
}

/** Posts tied to a moment within `window` seconds of the current moment. */
export function nearMoment<T extends { video_time?: number | null }>(threads: T[], now: number, window = 15): T[] {
  return threads.filter(t => t.video_time !== null && t.video_time !== undefined && Math.abs(t.video_time - now) <= window);
}

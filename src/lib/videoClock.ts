// How the lesson video and the Q&A panel talk to each other without knowing about each other. The player publishes where it is (the "clock")
// and listens for requests to jump somewhere; the Q&A panel reads the clock to tie a question to a moment, and asks the player to jump when
// a timestamp is clicked. The same pattern as the player's "open my next question" event.
import { useSyncExternalStore } from 'react';

/** Ask the player to jump to a moment and play. detail: { lessonId, time, videoId? } */
export const SEEK_VIDEO = 'academy:seek-video';
/** The player asks the page to open Q&A, with the current moment attached. detail: { lessonId, time, videoId } */
export const ASK_IN_QA = 'academy:ask-in-qa';

export interface VideoClock { lessonId: string | null; videoId: string | null; /** Seconds. */ time: number; playing: boolean }
const idle: VideoClock = { lessonId: null, videoId: null, time: 0, playing: false };
let clock: VideoClock = idle;
const listeners = new Set<() => void>();

export const getVideoClock = () => clock;

/** Called by the player. It only notifies when the whole second changes or play/pause changes, so panels do not redraw ten times a second. */
export function setVideoClock(next: VideoClock) {
  const changed = next.lessonId !== clock.lessonId || next.videoId !== clock.videoId || next.playing !== clock.playing || Math.floor(next.time) !== Math.floor(clock.time);
  clock = next;
  if (changed) listeners.forEach(l => l());
}

export function clearVideoClock(lessonId: string) {
  if (clock.lessonId === lessonId) { clock = idle; listeners.forEach(l => l()); }
}

export function useVideoClock(): VideoClock {
  return useSyncExternalStore(l => { listeners.add(l); return () => listeners.delete(l); }, () => clock, () => idle);
}

export const requestSeek = (detail: { lessonId: string; time: number; videoId?: string | null }) => window.dispatchEvent(new CustomEvent(SEEK_VIDEO, { detail }));

/** A command for the lesson video from outside it (the page's keyboard shortcuts). detail: { lessonId, cmd: 'toggle' | 'skip', seconds? } */
export const PLAYER_COMMAND = 'academy:player-command';
export type PlayerCommand = { lessonId: string; cmd: 'toggle' } | { lessonId: string; cmd: 'skip'; seconds: number };
export const sendPlayerCommand = (detail: PlayerCommand) => window.dispatchEvent(new CustomEvent(PLAYER_COMMAND, { detail }));

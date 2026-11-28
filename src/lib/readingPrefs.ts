// A learner's reading comfort: how big the lesson text and the captions are, and which caption language they chose. Remembered per learner
// (keyed by the learner's id, on this device), shared by every part of the player through one small store, so the reader and the video
// always agree. Pure helpers are unit-tested.
import { useSyncExternalStore } from 'react';

/** Lesson text sizes in px. The middle one is the default. */
export const TEXT_STEPS = [15, 16, 17, 19, 21, 24] as const;
export const DEFAULT_TEXT_STEP = 2;
/** Caption size as a multiple of the player's normal caption size. */
export const CAPTION_STEPS = [0.8, 1, 1.25, 1.5, 1.8] as const;
export const DEFAULT_CAPTION_STEP = 1;

export interface ReadingPrefs { textStep: number; captionStep: number; /** A language code, or null for the video's own default track. */ captionLang: string | null; /** Spoken language, or null for the video's own sound. */ audioLang: string | null; /** Volume, 0 to 100. */ volume: number }
export const DEFAULT_PREFS: ReadingPrefs = { textStep: DEFAULT_TEXT_STEP, captionStep: DEFAULT_CAPTION_STEP, captionLang: null, audioLang: null, volume: 100 };
const LANG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

export const clampStep = (n: unknown, length: number, fallback: number) => (Number.isInteger(n) ? Math.min(length - 1, Math.max(0, n as number)) : fallback);
export const storageKey = (userId: string | null | undefined) => `spotclm:reading:${userId || 'anon'}`;

/** Reads saved preferences, ignoring anything that is not usable. */
export function parsePrefs(raw: string | null): ReadingPrefs {
  try {
    const v = raw ? JSON.parse(raw) : {};
    return {
      textStep: clampStep(v?.textStep, TEXT_STEPS.length, DEFAULT_TEXT_STEP),
      captionStep: clampStep(v?.captionStep, CAPTION_STEPS.length, DEFAULT_CAPTION_STEP),
      captionLang: typeof v?.captionLang === 'string' && LANG.test(v.captionLang) ? v.captionLang : null,
      audioLang: typeof v?.audioLang === 'string' && LANG.test(v.audioLang) ? v.audioLang : null,
      volume: Number.isFinite(v?.volume) ? Math.min(100, Math.max(0, Math.round(v.volume))) : 100,
    };
  } catch { return { ...DEFAULT_PREFS }; }
}

// ---- the store ----
let userKey = storageKey(null);
let state: ReadingPrefs = { ...DEFAULT_PREFS };
const listeners = new Set<() => void>();
const load = () => { try { return parsePrefs(localStorage.getItem(userKey)); } catch { return { ...DEFAULT_PREFS }; } };
const emit = () => listeners.forEach(l => l());

/** Call once the signed-in learner is known, so their own preferences are used. */
export function setReadingUser(userId: string | null | undefined) {
  const key = storageKey(userId);
  if (key === userKey) return;
  userKey = key; state = load(); emit();
}

export function updateReadingPrefs(patch: Partial<ReadingPrefs>) {
  state = { ...state, ...patch, textStep: clampStep(patch.textStep ?? state.textStep, TEXT_STEPS.length, DEFAULT_TEXT_STEP), captionStep: clampStep(patch.captionStep ?? state.captionStep, CAPTION_STEPS.length, DEFAULT_CAPTION_STEP), volume: Math.min(100, Math.max(0, Math.round(patch.volume ?? state.volume))) };
  try { localStorage.setItem(userKey, JSON.stringify(state)); } catch { /* private mode: it lasts for this visit only */ }
  emit();
}

export function useReadingPrefs(): ReadingPrefs {
  return useSyncExternalStore(l => { listeners.add(l); return () => listeners.delete(l); }, () => state, () => DEFAULT_PREFS);
}

/** Test helper: back to a clean store. */
export function resetReadingStore() { userKey = storageKey(null); state = { ...DEFAULT_PREFS }; emit(); }

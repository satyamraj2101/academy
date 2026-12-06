// Other languages for a lesson video, voice and captions only. The picture is not made again: each language gets a voice recording and a caption
// file that follow the English video's scenes, so everything the learner sees stays in step. Pure functions only (no network, no database), so
// every rule is unit-tested; video-locales.ts applies them, the worker (oracle-runner/src/locale/) does the speaking, and the screens show them.
// The speaking-time table below is mirrored in oracle-runner/src/locale/fit.mjs; both are checked by tests.

export interface Lang { code: string; name: string; native: string; rtl?: boolean; /** characters spoken per second at a teacher's pace */ cps: number; /** a voice model is available */ voice: boolean }

// Chatterbox's multilingual model speaks these. Any other language can still get captions only; its speaking time is a guess until measured.
export const LANGS: Lang[] = [
  { code: 'ar', name: 'Arabic', native: 'العربية', rtl: true, cps: 12.5, voice: true },
  { code: 'da', name: 'Danish', native: 'Dansk', cps: 14, voice: true },
  { code: 'de', name: 'German', native: 'Deutsch', cps: 14, voice: true },
  { code: 'el', name: 'Greek', native: 'Ελληνικά', cps: 13, voice: true },
  { code: 'es', name: 'Spanish', native: 'Español', cps: 15.5, voice: true },
  { code: 'fi', name: 'Finnish', native: 'Suomi', cps: 13, voice: true },
  { code: 'fr', name: 'French', native: 'Français', cps: 15, voice: true },
  { code: 'he', name: 'Hebrew', native: 'עברית', rtl: true, cps: 12.5, voice: true },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी', cps: 13, voice: true },
  { code: 'it', name: 'Italian', native: 'Italiano', cps: 15, voice: true },
  { code: 'ja', name: 'Japanese', native: '日本語', cps: 6.5, voice: true },
  { code: 'ko', name: 'Korean', native: '한국어', cps: 7.5, voice: true },
  { code: 'ms', name: 'Malay', native: 'Bahasa Melayu', cps: 14.5, voice: true },
  { code: 'nl', name: 'Dutch', native: 'Nederlands', cps: 14, voice: true },
  { code: 'no', name: 'Norwegian', native: 'Norsk', cps: 14, voice: true },
  { code: 'pl', name: 'Polish', native: 'Polski', cps: 13.5, voice: true },
  { code: 'pt', name: 'Portuguese', native: 'Português', cps: 15, voice: true },
  { code: 'ru', name: 'Russian', native: 'Русский', cps: 13.5, voice: true },
  { code: 'sv', name: 'Swedish', native: 'Svenska', cps: 14, voice: true },
  { code: 'sw', name: 'Swahili', native: 'Kiswahili', cps: 14, voice: true },
  { code: 'tr', name: 'Turkish', native: 'Türkçe', cps: 13, voice: true },
  { code: 'zh', name: 'Chinese', native: '中文', cps: 5.5, voice: true },
];
export const DEFAULT_CPS = 13;
export const LOCALE_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
export const baseOf = (code: string) => String(code || '').toLowerCase().split('-')[0];

/** The language for a code ("pt-BR" is Portuguese). A language that is not in the table is accepted, with captions only. */
export function langOf(code: string, label?: string): Lang {
  const hit = LANGS.find(l => l.code === baseOf(code));
  return hit ? { ...hit, code, ...(label ? { name: label } : {}) } : { code, name: label || code, native: label || code, cps: DEFAULT_CPS, voice: false };
}

/** A clean language code, or '' when it is not one. The English of the video itself is not a "language to add". */
export function cleanLocale(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!LOCALE_RE.test(s)) return '';
  const [base, ...rest] = s.split('-');
  return [base.toLowerCase(), ...rest.map((p, i) => (i === 0 && p.length === 2 ? p.toUpperCase() : p))].join('-');
}

// ---------------------------------------------------------------- scenes and their time
export interface Slot { id: string; start: number; end: number; seconds: number }
export const LEAD = 0.25;     // a breath before the voice starts in a scene
export const TAIL = 0.3;      // and a little quiet before the next scene
export const MAX_TEMPO = 1.3; // a voice may be sped up this much to fit its scene; more sounds rushed

/** The time each scene has in the English video. A chapter is a scene; the last one runs to the end. */
export function slotsFrom(chapters: { id: string; start: number; end?: number }[], duration: number): Slot[] {
  const list = (Array.isArray(chapters) ? chapters : []).filter(c => c && typeof c.id === 'string' && Number.isFinite(c.start)).sort((a, b) => a.start - b.start);
  return list.map((c, i) => {
    const end = Number.isFinite(c.end) && (c.end as number) > c.start ? (c.end as number) : (list[i + 1]?.start ?? duration);
    return { id: c.id, start: c.start, end, seconds: Math.max(0, end - c.start) };
  });
}

/** How many characters a scene's voice can say in its time, at the language's pace. A guide: the real check is made by measuring the voice. */
export const budgetChars = (slot: Slot, lang: Lang) => Math.max(0, Math.floor((slot.seconds - LEAD - TAIL) * lang.cps * 1.12));

/** What is said in each scene, in order: the narration; a question scene is only "Quiz time" (the question is drawn by the player). */
export function sceneTexts(script: any): { id: string; text: string; quiz: boolean }[] {
  return (Array.isArray(script?.scenes) ? script.scenes : []).map((s: any) => ({ id: String(s.id), text: String(s.narration || '').trim(), quiz: !!s.quiz }));
}

/** A short fingerprint of the words a translation was made from; when the script's narration changes, the translation is out of date. */
export function sourceHash(script: any): string {
  let h = 0x811c9dc5;
  for (const t of sceneTexts(script)) for (const ch of `${t.id}\u0001${t.text}\u0002`) { h ^= ch.codePointAt(0)!; h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

// ---------------------------------------------------------------- checking a translation
export interface Line { id: string; text: string }
export interface TranslationCheck { problems: string[]; missing: string[]; over: { id: string; chars: number; budget: number }[]; ok: boolean }

/** Is every scene covered, and does each line fit its scene? Over-long lines are only a warning here; the voice is measured before it is used. */
export function checkTranslation(slots: Slot[], lines: Record<string, string>, lang: Lang, source?: { id: string; text: string }[]): TranslationCheck {
  const problems: string[] = [], missing: string[] = [], over: TranslationCheck['over'] = [];
  const src = new Map((source || []).map(s => [s.id, s.text]));
  for (const slot of slots) {
    const text = String(lines?.[slot.id] ?? '').trim();
    if (!text) { if (!source || src.get(slot.id)) { missing.push(slot.id); problems.push(`Scene ${slot.id} has no ${lang.name} text.`); } continue; }
    if (text.length > 900) problems.push(`Scene ${slot.id} is longer than 900 characters.`);
    const budget = budgetChars(slot, lang);
    if (budget > 0 && text.length > budget * 1.15) { over.push({ id: slot.id, chars: text.length, budget }); problems.push(`Scene ${slot.id}: ${text.length} characters will not fit its ${slot.seconds.toFixed(1)} seconds (about ${budget} fit).`); }
  }
  for (const id of Object.keys(lines || {})) if (!slots.some(s => s.id === id)) problems.push(`There is no scene "${id}" in the video.`);
  return { problems, missing, over, ok: !problems.length };
}

// ---------------------------------------------------------------- captions
export interface Cue { start: number; end: number; text: string }
const MAX_CUE = 84;

/** The text split into caption cues of at most ~84 characters, at sentence and then clause breaks, shared across the time in proportion to length. */
export function captionCues(text: string, from: number, to: number): Cue[] {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t || !(to > from)) return [];
  const pieces: string[] = [];
  for (const sentence of t.match(/[^.!?。！？]+[.!?。！？]*\s*/g) || [t]) {
    let rest = sentence.trim();
    while (rest.length > MAX_CUE) {
      let at = Math.max(rest.lastIndexOf(', ', MAX_CUE), rest.lastIndexOf('، ', MAX_CUE), rest.lastIndexOf('; ', MAX_CUE));
      if (at < MAX_CUE * 0.4) at = rest.lastIndexOf(' ', MAX_CUE);
      if (at < MAX_CUE * 0.4) at = MAX_CUE;
      pieces.push(rest.slice(0, at + 1).trim()); rest = rest.slice(at + 1).trim();
    }
    if (rest) pieces.push(rest);
  }
  const total = pieces.reduce((n, p) => n + p.length, 0) || 1, span = to - from;
  let at = from;
  return pieces.map((p, i) => {
    const end = i === pieces.length - 1 ? to : at + (span * p.length) / total;
    const cue = { start: +at.toFixed(2), end: +end.toFixed(2), text: p };
    at = end;
    return cue;
  });
}

const ts = (s: number) => { const ms = Math.round(s * 1000), h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), sec = Math.floor((ms % 60000) / 1000), r = ms % 1000; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(r).padStart(3, '0')}`; };
export const toVtt = (cues: Cue[]) => `WEBVTT\n\n${cues.map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(c.end)}\n${c.text}`).join('\n\n')}\n`;

// ---------------------------------------------------------------- the tracks on the video block
export interface Track { lang: string; label: string; src: string }
/** The block's tracks with one language set (replacing the same language), others kept: a new voice never removes another language. */
export const withTrack = (tracks: Track[] | undefined, t: Track): Track[] => [...(tracks || []).filter(x => x.lang.toLowerCase() !== t.lang.toLowerCase()), t];
export const withoutTrack = (tracks: Track[] | undefined, lang: string): Track[] => (tracks || []).filter(x => x.lang.toLowerCase() !== lang.toLowerCase());

// ---------------------------------------------------------------- statuses
export type LocaleStatus = 'writing' | 'review' | 'rendering' | 'published' | 'failed';
const MOVES: Record<LocaleStatus, LocaleStatus[]> = {
  writing: ['review', 'failed'], review: ['rendering', 'writing'], rendering: ['published', 'failed'], published: ['review', 'writing'], failed: ['writing', 'review'],
};
export const canMoveLocale = (from: string, to: string) => (MOVES as Record<string, string[]>)[from]?.includes(to) ?? false;
export const TRANSLATE_JOB = 'lesson_script_translate';
export const VOICE_JOB = 'lesson_voice_render';

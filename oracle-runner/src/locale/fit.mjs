// Fitting another language's voice to the English video. The picture and its timing do not change, so each scene has a fixed time; a language
// whose words are longer must be spoken a little faster, one whose words are shorter leaves a little more quiet. All pure, so it is all tested.
// The speaking speeds and limits below are mirrored in functions/api/admin/academy/_locales.ts; a test compares the two.

export const LEAD = 0.25;      // a breath before the voice starts in a scene
export const TAIL = 0.3;       // and a little quiet before the next scene
export const MAX_TEMPO = 1.3;  // a voice may be sped up this much to fit its scene; more sounds rushed
export const DEFAULT_CPS = 13;
export const CPS = { ar: 12.5, da: 14, de: 14, el: 13, es: 15.5, fi: 13, fr: 15, he: 12.5, hi: 13, it: 15, ja: 6.5, ko: 7.5, ms: 14.5, nl: 14, no: 14, pl: 13.5, pt: 15, ru: 13.5, sv: 14, sw: 14, tr: 13, zh: 5.5 };
export const baseOf = (code) => String(code || '').toLowerCase().split('-')[0];
export const cpsOf = (code) => CPS[baseOf(code)] ?? DEFAULT_CPS;
/** Has a voice model: Chatterbox multilingual's languages. Any other language gets captions only. */
export const hasVoice = (code) => baseOf(code) in CPS;
export const budgetChars = (seconds, code) => Math.max(0, Math.floor((seconds - LEAD - TAIL) * cpsOf(code) * 1.12));

/** The speed to play a scene's voice at so it ends inside its time. `speech` is how long the voice is, `slot` how long the scene is. */
export function fitScene(speech, slot) {
  const room = Math.max(0.1, slot - LEAD - TAIL);
  if (!(speech > 0)) return { tempo: 1, ok: true, empty: true, room };
  const need = speech / room;                                    // above 1 means it is too long for the scene
  if (need > 1) return { tempo: Math.min(need, MAX_TEMPO), ok: need <= MAX_TEMPO + 1e-9, need: +need.toFixed(3), room };
  // shorter than its scene: left at its natural pace (a voice slowed to fill the time drawls), with quiet after it
  return { tempo: 1, ok: true, need: +need.toFixed(3), room };
}

/** Sentences for the voice: each at most `max` characters, split at sentence ends and then at commas, never inside a word. */
export function speechChunks(text, max = 230) {
  const out = [];
  for (const s of String(text || '').replace(/\s+/g, ' ').trim().match(/[^.!?。！？]+[.!?。！？]*\s*/g) || []) {
    let rest = s.trim();
    while (rest.length > max) {
      let at = Math.max(rest.lastIndexOf(', ', max), rest.lastIndexOf('، ', max), rest.lastIndexOf('; ', max));
      if (at < max * 0.4) at = rest.lastIndexOf(' ', max);
      if (at < max * 0.4) at = max;
      out.push(rest.slice(0, at + 1).trim()); rest = rest.slice(at + 1).trim();
    }
    if (rest) out.push(rest);
  }
  return out;
}

const MAX_CUE = 84;
/** The text as caption cues of at most ~84 characters, the time shared in proportion to length, the last cue ending exactly at `to`. */
export function captionCues(text, from, to) {
  const pieces = speechChunks(text, MAX_CUE);
  if (!pieces.length || !(to > from)) return [];
  const total = pieces.reduce((n, p) => n + p.length, 0) || 1, span = to - from;
  let at = from;
  return pieces.map((p, i) => {
    const end = i === pieces.length - 1 ? to : at + (span * p.length) / total;
    const cue = { start: +at.toFixed(2), end: +end.toFixed(2), text: p };
    at = end;
    return cue;
  });
}
const ts = (s) => { const ms = Math.round(s * 1000), h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), sec = Math.floor((ms % 60000) / 1000), r = ms % 1000; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(r).padStart(3, '0')}`; };
export const toVtt = (cues) => `WEBVTT\n\n${cues.map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(c.end)}\n${c.text}`).join('\n\n')}\n`;

/**
 * Where each scene's voice goes in the whole track, and the captions that go with it. `scenes` is [{ id, start, end, text, speech? }]; `speech` is the
 * measured length of the voice in seconds (leave it out for a captions-only language). Returns { placed, cues, flagged, duration }.
 */
export function layout(scenes, { duration } = {}) {
  const placed = [], cues = [], flagged = [];
  for (const sc of scenes) {
    const slot = Math.max(0, sc.end - sc.start), text = String(sc.text || '').trim();
    if (!text) continue;
    const hasSpeech = sc.speech !== undefined;
    const fit = hasSpeech ? fitScene(sc.speech, slot) : null;
    const length = hasSpeech ? (fit.empty ? 0 : sc.speech / fit.tempo) : Math.max(1.5, Math.min(slot - LEAD - TAIL, text.length / 14));
    const from = sc.start + LEAD, to = Math.min(sc.end - 0.05, from + length);
    if (hasSpeech && !fit.ok) flagged.push({ id: sc.id, need: fit.need, why: `its voice needs ${(fit.need * 100 - 100).toFixed(0)}% more time than the scene has, more than a natural speed-up` });
    if (hasSpeech && !fit.empty) placed.push({ id: sc.id, at: +from.toFixed(3), tempo: +fit.tempo.toFixed(4), length: +length.toFixed(3) });
    cues.push(...captionCues(text, from, Math.max(from + 0.5, to)));
  }
  return { placed, cues, flagged, duration };
}

/** ffmpeg arguments that put each fitted scene clip at its place in one audio track as long as the video. */
export function mixArgs(clips, files, out, duration) {
  const inputs = clips.flatMap((c) => ['-i', files[c.id]]);
  const parts = clips.map((c, i) => `[${i}:a]${Math.abs(c.tempo - 1) > 0.01 ? `atempo=${c.tempo},` : ''}adelay=${Math.round(c.at * 1000)}|${Math.round(c.at * 1000)},apad[a${i}]`);
  const mix = clips.length === 1 ? `[a0]atrim=0:${duration}[mix]` : `${clips.map((_, i) => `[a${i}]`).join('')}amix=inputs=${clips.length}:normalize=0:duration=longest,atrim=0:${duration}[mix]`;
  return ['-loglevel', 'error', '-y', ...inputs, '-filter_complex', `${parts.join(';')};${mix}`, '-map', '[mix]', '-ac', '1', '-ar', '24000', '-c:a', 'libmp3lame', '-b:a', '80k', out];
}

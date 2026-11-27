// Captions for a scene, timed from the real voice.
// The voice is made in chunks of one or two short sentences (see tts.mjs), and each chunk reports exactly when it starts and how long
// it lasts. A caption cue is therefore shown while that chunk is spoken, instead of being estimated from the text length of the whole
// scene. Pure functions, so they are unit-tested without the voice model.

/** "C L M" is spelled out for the voice; the caption reads "CLM". */
export const deClm = (t) => String(t).replace(/\bC L M\b/g, 'CLM');
const squash = (t) => String(t).replace(/\s+/g, ' ').trim();

/** Splits text into lines of at most `max` characters, breaking only between words. */
export function wrapLines(text, max = 48) {
  const lines = [];
  let cur = '';
  for (const w of squash(text).split(' ')) {
    if (cur && (cur + ' ' + w).length > max) { lines.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w;
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Cues for one stretch of speech: its lines share the time in proportion to their length. */
export function cuesForText(text, start, dur, max = 48) {
  const lines = wrapLines(text, max);
  const chars = lines.reduce((n, l) => n + l.length, 0) || 1;
  const cues = [];
  let t = start;
  for (const l of lines) { const d = (l.length / chars) * dur; cues.push({ start: t, end: t + d, text: l }); t += d; }
  return cues;
}

/**
 * Cues for a whole scene. `narration` is what the caption shows (parts separated by "||"); `parts` is what the voice did:
 * [{ text, start, dur, chunks?: [{ text, start, dur }] }]. When a part's voiced chunks read the same as its caption text, each
 * chunk is timed exactly. Otherwise (a caption written differently from the speech) the whole part is spread over its time.
 */
export function captionCues(narration, parts, sceneDur, max = 48) {
  const cues = [];
  String(narration).split('||').map(squash).forEach((text, k) => {
    const part = parts[k] || { start: 0, dur: sceneDur };
    const spokenAsCaption = part.chunks?.length ? squash(deClm(part.chunks.map(c => c.text).join(' '))) : null;
    if (spokenAsCaption !== null && spokenAsCaption === text) {
      for (const c of part.chunks) cues.push(...cuesForText(deClm(c.text), c.start, c.dur, max));
    } else {
      cues.push(...cuesForText(text, part.start, part.dur, max));
    }
  });
  return cues;
}

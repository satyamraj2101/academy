// After the voices are spoken: the timeline, the whole narration as one audio track, how loud each voice is in every frame, and the files the player needs.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildTimeline } from './timeline.mjs';
import { openingChime } from './opening.mjs';
import { imageUri } from './images.mjs';
import { readWav, writeWav, envelope } from './wav.mjs';

export function assemble(script, voice, outDir) {
  const tl = buildTimeline(script, voice);
  for (const sc of tl.scenes) { const uri = imageUri(outDir, sc.id); if (uri && sc.card) sc.card = { ...sc.card, data: { ...sc.card.data, imageUri: uri, imageAlt: script.scenes[sc.index]?.image?.alt || '' } }; }   // the pictures made for this video
  const rate = Object.values(voice.scenes)[0].sentences[0].rate;
  const mk = () => new Float32Array(Math.ceil(tl.duration * rate));
  const master = mk(), soomyOnly = mk(), lilyOnly = mk();
  for (const a of tl.audio) {
    const { samples } = readWav(a.file), off = Math.round(a.start * rate), own = a.who === 'lily' ? lilyOnly : soomyOnly;
    for (let i = 0; i < samples.length && off + i < master.length; i++) { master[off + i] += samples[i]; own[off + i] += samples[i]; }
  }
  // Indoo's little chirp as her line pops up: two quick rising notes, quiet, in the room's sound only (not in either voice)
  const chirp = (at) => { let t = at; for (const [f0, f1, d] of [[880, 1480, 0.11], [1240, 1980, 0.09]]) { const n = Math.floor(d * rate), o = Math.round(t * rate); for (let i = 0; i < n && o + i < master.length; i++) { const x = i / n; master[o + i] += 0.1 * Math.sin(2 * Math.PI * (f0 * x * d + ((f1 - f0) * x * x * d) / 2)) * Math.sin(Math.PI * x); } t += d + 0.05; } };
  for (const sc of tl.scenes) if (sc.indoo) chirp(sc.indoo.t0 - 0.05);
  if (tl.opening) openingChime(master, rate);                   // the welcome screen's chime, as the logo lands
  writeWav(join(outDir, 'master.wav'), master, rate);
  tl.amp = envelope(soomyOnly, rate, tl.fps, tl.frames);       // moves Soomy's face
  tl.lilyAmp = envelope(lilyOnly, rate, tl.fps, tl.frames);   // moves Lily's highlight
  writeFileSync(join(outDir, 'timeline.json'), JSON.stringify(tl));
  writeFileSync(join(outDir, 'captions.json'), JSON.stringify(tl.captions));
  writeFileSync(join(outDir, 'chapters.json'), JSON.stringify(tl.chapters));
  writeFileSync(join(outDir, 'checkpoints.json'), JSON.stringify(tl.checkpoints));
  return tl;
}

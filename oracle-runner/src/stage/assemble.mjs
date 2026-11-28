// After the voices are spoken: the timeline, the whole narration as one audio track, how loud each voice is in every frame, and the files the player needs.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildTimeline } from './timeline.mjs';
import { readWav, writeWav, envelope } from './wav.mjs';

export function assemble(script, voice, outDir) {
  const tl = buildTimeline(script, voice);
  const rate = Object.values(voice.scenes)[0].sentences[0].rate;
  const mk = () => new Float32Array(Math.ceil(tl.duration * rate));
  const master = mk(), soomyOnly = mk(), lilyOnly = mk();
  for (const a of tl.audio) {
    const { samples } = readWav(a.file), off = Math.round(a.start * rate), own = a.who === 'lily' ? lilyOnly : soomyOnly;
    for (let i = 0; i < samples.length && off + i < master.length; i++) { master[off + i] += samples[i]; own[off + i] += samples[i]; }
  }
  writeWav(join(outDir, 'master.wav'), master, rate);
  tl.amp = envelope(soomyOnly, rate, tl.fps, tl.frames);       // moves Soomy's face
  tl.lilyAmp = envelope(lilyOnly, rate, tl.fps, tl.frames);   // moves Lily's highlight
  writeFileSync(join(outDir, 'timeline.json'), JSON.stringify(tl));
  writeFileSync(join(outDir, 'captions.json'), JSON.stringify(tl.captions));
  writeFileSync(join(outDir, 'chapters.json'), JSON.stringify(tl.chapters));
  writeFileSync(join(outDir, 'checkpoints.json'), JSON.stringify(tl.checkpoints));
  return tl;
}

// Voice listening test, step 1: the voices we use today (Kokoro) read the same lines, and make short reference clips for engines that clone a voice.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { synth, wavBuffer } from '../src/video/tts.mjs';

const lines = JSON.parse(readFileSync(new URL('./lines.json', import.meta.url), 'utf8'));
const OUT = new URL('./audio/', import.meta.url);
mkdirSync(OUT, { recursive: true });
const VOICE = { Soomy: 'am_puck', Indoo: 'af_nicole', Lily: 'af_heart' };
process.env.KOKORO_DTYPE ||= 'fp32';
for (const l of lines) {
  const { samples, rate } = await synth(l.text, { voice: VOICE[l.who] });
  writeFileSync(new URL(`kokoro_${l.id}.wav`, OUT), wavBuffer(samples, rate));
  console.log('kokoro', l.id, VOICE[l.who], (samples.length / rate).toFixed(1) + 's');
}
// Reference clips (clean, about ten seconds) for voice cloning.
const refs = { soomy: ['am_puck', 'A contract is a promise that the law will enforce. Both sides agree to it, and each side gets something in return. That is the whole idea, and it is simpler than it sounds.'],
  indoo: ['af_nicole', "But why does it have to be written down? Can't we just shake hands and be done with it? I always wonder about that, so I will ask you straight away."],
  lily: ['af_heart', "Okay, so I shook hands on it last week. Does that count as a contract? I want to understand this properly, because I will need it every day at work."] };
for (const [name, [voice, text]] of Object.entries(refs)) {
  const { samples, rate } = await synth(text, { voice });
  writeFileSync(new URL(`ref_${name}.wav`, OUT), wavBuffer(samples, rate));
  console.log('ref', name, (samples.length / rate).toFixed(1) + 's');
}

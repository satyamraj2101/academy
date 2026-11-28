// Soomy's voice for a whole script: every sentence is spoken (Chatterbox on a Modal GPU, or Kokoro on this machine for quick tests),
// trimmed, and measured, so the timeline can place each word exactly.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MOODS } from './schema.mjs';
import { splitSentences } from './text.mjs';
import { readWav, writeWav, trim } from './wav.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

export async function recordVoice(script, outDir, { engine = 'chatterbox', reuse = false } = {}) {
  const vdir = join(outDir, 'voice');
  mkdirSync(vdir, { recursive: true });
  const cache = join(vdir, 'voice.json');
  if (reuse && existsSync(cache)) return JSON.parse(readFileSync(cache, 'utf8'));
  const items = [];
  for (const sc of script.scenes) splitSentences(sc.narration).forEach((s, j) => { const [ex, cfg] = MOODS[sc.mood]; items.push({ id: `${sc.id}__${j}`, text: s.text, exaggeration: ex, cfg }); });
  const raw = join(vdir, 'raw');
  mkdirSync(raw, { recursive: true });

  if (engine === 'chatterbox') {
    writeFileSync(join(vdir, 'items.json'), JSON.stringify(items));
    execFileSync('python', ['-W', 'ignore', '-m', 'modal', 'run', 'cloud/studio_tts.py', '--input', join(vdir, 'items.json'), '--outdir', raw],
      { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', PYTHONWARNINGS: 'ignore' }, timeout: 40 * 60_000 });
  } else {
    const { synth } = await import('../video/tts.mjs');
    for (const it of items) { const { samples, rate } = await synth(it.text, { voice: 'am_puck' }); writeWav(join(raw, `${it.id}.wav`), samples, rate); }
  }

  const scenes = {};
  for (const sc of script.scenes) {
    scenes[sc.id] = { sentences: splitSentences(sc.narration).map((s, j) => {
      const { samples, rate } = readWav(join(raw, `${sc.id}__${j}.wav`));
      const t = trim(samples, rate);
      const file = join(vdir, `${sc.id}__${j}.wav`);
      writeWav(file, t, rate);
      return { text: s.text, file, dur: t.length / rate, rate };
    }) };
  }
  const voice = { engine, scenes };
  writeFileSync(cache, JSON.stringify(voice));
  return voice;
}

// The voices for a whole script: Soomy's narration (every sentence), and Lily's spoken lines when a scene gives her one.
// Chatterbox on a Modal GPU for the real thing, or Kokoro on this machine for quick tests. Each clip is trimmed and measured, so the timeline can place every word.
// Lines already spoken in an earlier run are kept, so changing one scene only speaks what changed.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MOODS } from './schema.mjs';
import { splitSentences } from './text.mjs';
import { readWav, writeWav, trim, level } from './wav.mjs';
import { createHash } from 'node:crypto';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const LILY_REF = fileURLToPath(new URL('../../assets/studio/lily_ref.wav', import.meta.url));
const key = (engine, o) => createHash('sha1').update(JSON.stringify([engine, o.voice || 'soomy', o.text, o.exaggeration, o.cfg])).digest('hex').slice(0, 14);

export async function recordVoice(script, outDir, { engine = 'chatterbox' } = {}) {
  const vdir = join(outDir, 'voice'), raw = join(vdir, 'raw');
  mkdirSync(raw, { recursive: true });
  const items = [];
  for (const sc of script.scenes) {
    const [ex, cfg] = MOODS[sc.mood];
    splitSentences(sc.narration).forEach((s, j) => items.push({ id: `${sc.id}__${j}`, scene: sc.id, kind: 'sentence', text: s.text, exaggeration: ex, cfg }));
    if (sc.lily?.say) items.push({ id: `${sc.id}__lily`, scene: sc.id, kind: 'lily', voice: 'lily', text: sc.lily.say, exaggeration: 0.6, cfg: 0.4 });
  }
  for (const it of items) it.key = key(engine, it);
  const manifestPath = join(vdir, `keys-${engine}.json`);
  const known = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
  const todo = items.filter(it => known[it.id] !== it.key || !existsSync(join(raw, `${it.id}.wav`)));

  if (todo.length && engine === 'chatterbox') {
    const req = { items: todo.map(({ id, text, exaggeration, cfg, voice }) => ({ id, text, exaggeration, cfg, voice })), refs: { lily: readFileSync(LILY_REF).toString('base64') } };
    writeFileSync(join(vdir, 'items.json'), JSON.stringify(req));
    execFileSync('python', ['-W', 'ignore', '-m', 'modal', 'run', 'cloud/studio_tts.py', '--input', join(vdir, 'items.json'), '--outdir', raw],
      { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', PYTHONWARNINGS: 'ignore' }, timeout: 40 * 60_000 });
  } else if (todo.length) {
    const { synth } = await import('../video/tts.mjs');
    for (const it of todo) { const { samples, rate } = await synth(it.text, { voice: it.voice === 'lily' ? 'af_heart' : 'am_puck' }); writeWav(join(raw, `${it.id}.wav`), samples, rate); }
  }
  for (const it of todo) known[it.id] = it.key;
  writeFileSync(manifestPath, JSON.stringify(known));
  console.log(`voice: ${todo.length} of ${items.length} lines spoken now, the rest reused`);

  const clip = (it) => {
    const { samples, rate } = readWav(join(raw, `${it.id}.wav`));
    const t = level(trim(samples, rate), it.kind === 'lily' ? 0.115 : 0.125);
    const file = join(vdir, `${it.id}.wav`);
    writeWav(file, t, rate);
    return { text: it.text, file, dur: t.length / rate, rate };
  };
  const scenes = {};
  for (const sc of script.scenes) {
    scenes[sc.id] = { sentences: items.filter(i => i.scene === sc.id && i.kind === 'sentence').map(clip) };
    const l = items.find(i => i.scene === sc.id && i.kind === 'lily');
    if (l) scenes[sc.id].lily = clip(l);
  }
  const voice = { engine, scenes };
  writeFileSync(join(vdir, 'voice.json'), JSON.stringify(voice));
  return voice;
}

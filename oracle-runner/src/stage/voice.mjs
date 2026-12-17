// The voices for a whole script: Soomy's narration (every sentence, and the answer of a question scene), and Lily's spoken line when a scene gives her one.
// Chatterbox on a Modal GPU for the real thing, or Kokoro on this machine for quick tests. Each clip is trimmed, brought to a steady loudness and measured,
// so the timeline can place every word. Lines already spoken in an earlier run are kept, so changing one scene only speaks what changed.
// The work is in three small steps (planVoice, speaking, finishVoice) so a cloud job can run the speaking on a GPU in between the other two.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { MOODS } from './schema.mjs';
import { splitSentences } from './text.mjs';
import { readWav, writeWav, trim, level } from './wav.mjs';
import { VOICE_SPEED } from './pace.mjs';
import { forVoice } from './pronounce.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const LILY_REF = fileURLToPath(new URL('../../assets/studio/lily_ref.wav', import.meta.url));
// One fixed clip of Soomy. Every line of every lesson is spoken from it, so the voice has the same pitch, timbre and pace from sentence to sentence
// (without it the model invents a slightly different speaker for each line). Made once; see assets/studio/README.md.
const SOOMY_REF = fileURLToPath(new URL('../../assets/studio/soomy_ref.wav', import.meta.url));
const soomyRef = () => (existsSync(SOOMY_REF) ? readFileSync(SOOMY_REF) : null);
const refId = () => { const r = soomyRef(); return r ? createHash('sha1').update(r).digest('hex').slice(0, 8) : 'default'; };
const key = (engine, o) => createHash('sha1').update(JSON.stringify(['tts8', VOICE_SPEED, refId(), engine, o.voice || 'soomy', o.say ?? o.text, o.exaggeration, o.cfg])).digest('hex').slice(0, 14);

/** Every line to be spoken, which of them still need speaking, and the request for the speaking service. */
export function planVoice(script, outDir, engine = 'chatterbox') {
  const vdir = join(outDir, 'voice'), raw = join(vdir, 'raw');
  mkdirSync(raw, { recursive: true });
  const items = [];
  for (const sc of script.scenes) {
    const [ex, cfg] = MOODS[sc.mood];
    splitSentences(sc.narration).forEach((s, j) => items.push({ id: `${sc.id}__${j}`, scene: sc.id, kind: 'sentence', text: s.text, say: forVoice(s.text, script.pronounce), exaggeration: ex, cfg }));
    // Lily's question is read aloud by Soomy, in his own voice, so a student who is not looking at the bubble never misses it
    if (sc.lily?.say) items.push({ id: `${sc.id}__lily`, scene: sc.id, kind: 'lily', text: String(sc.lily.say).trim(), say: forVoice(String(sc.lily.say).trim(), script.pronounce), exaggeration: Math.min(0.62, ex + 0.05), cfg });
  }
  for (const it of items) it.key = key(engine, it);
  const manifestPath = join(vdir, `keys-${engine}.json`);
  const known = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
  const todo = items.filter(it => known[it.id] !== it.key || !existsSync(join(raw, `${it.id}.wav`)));
  const ref = soomyRef();
  const req = { items: todo.map(({ id, text, say, exaggeration, cfg, voice }) => ({ id, text: say ?? text, exaggeration, cfg, voice })), refs: ref ? { soomy: ref.toString('base64') } : {} };
  writeFileSync(join(vdir, 'items.json'), JSON.stringify(req));
  writeFileSync(join(vdir, 'plan.json'), JSON.stringify({ items, engine }));
  return { items, todo, req, raw, vdir, manifestPath, known };
}

/** Marks the lines that have just been spoken, so the next run can reuse them. */
export function markSpoken(plan) {
  for (const it of plan.todo) plan.known[it.id] = it.key;
  writeFileSync(plan.manifestPath, JSON.stringify(plan.known));
}

/** Trims and levels every spoken line and returns what the timeline needs: { engine, scenes: { id: { sentences, answer?, lily? } } }. */
export function finishVoice(script, outDir, engine = 'chatterbox') {
  const vdir = join(outDir, 'voice'), raw = join(vdir, 'raw');
  const { items } = JSON.parse(readFileSync(join(vdir, 'plan.json'), 'utf8'));
  const clip = (it) => {
    const { samples, rate } = readWav(join(raw, `${it.id}.wav`));
    const t = level(trim(samples, rate), 0.125);                 // Soomy reads Lily's question too, so it is as loud as the rest
    const file = join(vdir, `${it.id}.wav`);
    writeWav(file, t, rate);
    return { text: it.text, file, dur: t.length / rate, rate };
  };
  const scenes = {};
  for (const sc of script.scenes) {
    scenes[sc.id] = { sentences: items.filter(i => i.scene === sc.id && i.kind === 'sentence').map(clip) };
    const ans = items.filter(i => i.scene === sc.id && i.kind === 'answer').map(clip);
    if (ans.length) scenes[sc.id].answer = ans;
    // Lily does not have a voice of her own: her question is shown (her face, a highlighted bubble) while Soomy reads it aloud.
    const ask = items.find(i => i.scene === sc.id && i.kind === 'lily');
    if (ask) scenes[sc.id].lily = { ...clip(ask), reader: 'soomy' };
  }
  const voice = { engine, scenes };
  writeFileSync(join(vdir, 'voice.json'), JSON.stringify(voice));
  return voice;
}

export async function recordVoice(script, outDir, { engine = 'chatterbox' } = {}) {
  const plan = planVoice(script, outDir, engine);
  if (plan.todo.length && engine === 'chatterbox') {
    execFileSync('python', ['-W', 'ignore', '-m', 'modal', 'run', 'cloud/studio_tts.py', '--input', join(plan.vdir, 'items.json'), '--outdir', plan.raw],
      { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', PYTHONWARNINGS: 'ignore' }, timeout: 40 * 60_000 });
  } else if (plan.todo.length) {
    const { synth } = await import('../video/tts.mjs');
    for (const it of plan.todo) { const { samples, rate } = await synth(it.say ?? it.text, { voice: it.voice === 'lily' ? 'af_heart' : 'am_puck' }); writeWav(join(plan.raw, `${it.id}.wav`), samples, rate); }
  }
  markSpoken(plan);
  console.log(`voice: ${plan.todo.length} of ${plan.items.length} lines spoken now, the rest reused`);
  return finishVoice(script, outDir, engine);
}

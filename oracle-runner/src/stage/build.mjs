// Builds a lesson video from a script:   node src/stage/build.mjs <script.json> <outDir> [--voice chatterbox|kokoro] [--reuse-voice] [--captions burn] [--workers N]
// Steps: check the script -> record Soomy's voice -> make the timeline -> draw all frames (in parallel) -> join with the voice into an mp4.
// Also writes captions.json (for the player to draw), chapters.json and timeline.json next to the video.
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { cpus } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateScript } from './schema.mjs';
import { recordVoice } from './voice.mjs';
import { buildTimeline } from './timeline.mjs';
import { readWav, writeWav, envelope } from './wav.mjs';

const args = process.argv.slice(2);
const flag = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? (args[i + 1]?.startsWith('--') || args[i + 1] === undefined ? true : args[i + 1]) : d; };
const [scriptPath, outArg] = args.filter((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--'));
if (!scriptPath || !outArg) { console.error('usage: build.mjs <script.json> <outDir> [--voice chatterbox|kokoro] [--reuse-voice] [--captions burn] [--workers N]'); process.exit(2); }
const outDir = resolve(outArg);
mkdirSync(outDir, { recursive: true });

const checked = validateScript(JSON.parse(readFileSync(scriptPath, 'utf8')));
if (!checked.ok) { console.error('The script needs fixing:\n - ' + checked.errors.join('\n - ')); process.exit(1); }
const script = checked.script;
console.log(`script ok: ${script.scenes.length} scenes`);

const t0 = Date.now();
const voice = await recordVoice(script, outDir, { engine: flag('voice', 'chatterbox') });
console.log(`voice ready (${voice.engine}) in ${((Date.now() - t0) / 1000).toFixed(0)}s`);

const tl = buildTimeline(script, voice);
// the whole narration as one audio track, and how loud it is in every frame
const rate = Object.values(voice.scenes)[0].sentences[0].rate;
const mk = () => new Float32Array(Math.ceil(tl.duration * rate));
const master = mk(), soomyOnly = mk(), lilyOnly = mk();
for (const a of tl.audio) { const { samples } = readWav(a.file); const off = Math.round(a.start * rate); const own = a.who === 'lily' ? lilyOnly : soomyOnly; for (let i = 0; i < samples.length && off + i < master.length; i++) { master[off + i] += samples[i]; own[off + i] += samples[i]; } }
writeWav(join(outDir, 'master.wav'), master, rate);
tl.amp = envelope(soomyOnly, rate, tl.fps, tl.frames);       // moves Soomy's face
tl.lilyAmp = envelope(lilyOnly, rate, tl.fps, tl.frames);   // moves Lily's highlight
writeFileSync(join(outDir, 'timeline.json'), JSON.stringify(tl));
writeFileSync(join(outDir, 'captions.json'), JSON.stringify(tl.captions));
writeFileSync(join(outDir, 'chapters.json'), JSON.stringify(tl.chapters));
console.log(`timeline: ${tl.duration.toFixed(1)} s, ${tl.frames} frames`);

// draw the frames, side by side
rmSync(join(outDir, 'frames'), { recursive: true, force: true });
const workers = Math.max(1, Math.min(Number(flag('workers', Math.max(1, cpus().length - 1))), 10));
const per = Math.ceil(tl.frames / workers), t1 = Date.now();
await Promise.all(Array.from({ length: workers }, (_, k) => new Promise((ok, fail) => {
  const from = k * per, to = Math.min(tl.frames, from + per);
  if (from >= to) return ok();
  const p = spawn('node', [fileURLToPath(new URL('./worker.mjs', import.meta.url)), outDir, String(from), String(to), flag('captions', '') === 'burn' ? 'burn' : ''], { stdio: ['ignore', 'inherit', 'inherit'] });
  p.on('exit', code => (code === 0 ? ok() : fail(new Error(`frame worker ${k} stopped with code ${code}`))));
})));
console.log(`frames drawn by ${workers} workers in ${((Date.now() - t1) / 1000).toFixed(0)}s`);

execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', String(tl.fps), '-i', join(outDir, 'frames', 'f%05d.png'), '-i', join(outDir, 'master.wav'),
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-shortest', join(outDir, 'video.mp4')]);
console.log(`done: ${join(outDir, 'video.mp4')}`);

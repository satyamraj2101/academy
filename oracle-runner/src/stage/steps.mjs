// The engine's steps as small commands, for the cloud job (each can run on its own machine):
//   plan <script.json> <outDir>            check the script, write it normalised, and list the voice lines to speak   -> prints {"total", "todo", "frames"?}
//   assemble <outDir>                      after the voices are in outDir/voice/raw: timeline, audio track, captions  -> prints {"frames", "fps", "duration"}
//   frames <outDir> <from> <to> <out.mp4>  draw frames [from, to) and encode them as a silent video segment
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { validateScript } from './schema.mjs';
import { planVoice, finishVoice } from './voice.mjs';
import { assemble } from './assemble.mjs';
import { Stage } from './stage.mjs';
import { makeSceneImages } from './images.mjs';

const [cmd, ...a] = process.argv.slice(2);
try {
  if (cmd === 'plan') {
    const [scriptPath, outArg] = a, outDir = resolve(outArg);
    mkdirSync(outDir, { recursive: true });
    const checked = validateScript(JSON.parse(readFileSync(scriptPath, 'utf8')));
    if (!checked.ok) throw new Error('The script needs fixing: ' + checked.errors.join('; '));
    writeFileSync(join(outDir, 'script.json'), JSON.stringify({ ...checked.script, engine: 'stage' }));
    const plan = planVoice(checked.script, outDir, 'chatterbox');
    console.log(JSON.stringify({ total: plan.items.length, todo: plan.todo.length }));
  } else if (cmd === 'images') {
    // the pictures of the scenes that ask for one (Cloudflare Workers AI); a missing picture is never an error
    const outDir = resolve(a[0]);
    const script = JSON.parse(readFileSync(join(outDir, 'script.json'), 'utf8'));
    const made = await makeSceneImages(script, outDir, process.env, (m) => console.error(m));
    console.log(JSON.stringify({ pictures: Object.keys(made).length }));
  } else if (cmd === 'assemble') {
    const outDir = resolve(a[0]);
    const script = JSON.parse(readFileSync(join(outDir, 'script.json'), 'utf8'));
    const tl = assemble(script, finishVoice(script, outDir, 'chatterbox'), outDir);
    console.log(JSON.stringify({ frames: tl.frames, fps: tl.fps, duration: tl.duration }));
  } else if (cmd === 'frames') {
    const [dir, from, to, out] = a, outDir = resolve(dir);
    const tl = JSON.parse(readFileSync(join(outDir, 'timeline.json'), 'utf8'));
    const stage = new Stage(tl), tmp = join(outDir, `seg-${from}`);
    mkdirSync(tmp, { recursive: true });
    for (let i = Number(from); i < Math.min(Number(to), tl.frames); i++) writeFileSync(join(tmp, `f${String(i).padStart(5, '0')}.png`), stage.render(i / tl.fps));
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', String(tl.fps), '-start_number', String(from), '-i', join(tmp, 'f%05d.png'), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-pix_fmt', 'yuv420p', resolve(out)]);
    rmSync(tmp, { recursive: true, force: true });
  } else throw new Error('usage: steps.mjs plan|assemble|frames ...');
} catch (e) { console.error(e.message); process.exit(1); }

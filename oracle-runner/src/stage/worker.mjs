// Draws a range of frames of a lesson video: node worker.mjs <outDir> <from> <to> [burn]
// Several of these run side by side, each on its own range, so a whole video is drawn in a fraction of the time.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Stage } from './stage.mjs';

const [outDir, from, to, burn] = process.argv.slice(2);
const tl = JSON.parse(readFileSync(join(outDir, 'timeline.json'), 'utf8'));
const stage = new Stage(tl);
mkdirSync(join(outDir, 'frames'), { recursive: true });
for (let i = Number(from); i < Math.min(Number(to), tl.frames); i++) {
  writeFileSync(join(outDir, 'frames', `f${String(i).padStart(5, '0')}.png`), stage.render(i / tl.fps, { burnCaptions: burn === 'burn' }));
}

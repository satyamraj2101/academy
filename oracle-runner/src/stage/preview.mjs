// Still frames of a lesson video, with no voice, no AI and no Modal: to see how the screens look before anything is spoken or rendered.
//   node src/stage/preview.mjs <script.json | gold> <outDir> [--at 0.92] [--full]
// "gold" previews the worked example of every card type (show.mjs). Each scene is drawn once, at a moment near its end (all items shown),
// as the card alone (screen-<id>.png) and, with --full, as the whole studio frame with Soomy and Indoo (frame-<id>.png).
// Timing is estimated from the words (about 2.6 words a second), so the moment of each reveal is close to, not exactly, the real video.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { validateScript } from './schema.mjs';
import { buildTimeline } from './timeline.mjs';
import { splitSentences } from './text.mjs';
import { renderCard, IDLE_CARD } from './cards.mjs';
import { FONT_FILES } from './measure.mjs';

/** A stand-in for the recorded voice: each sentence lasts as long as it would take to say at an even pace. */
export function estimatedVoice(script, wordsPerSecond = 2.6) {
  const scenes = {};
  for (const sc of script.scenes) {
    const sentences = splitSentences(sc.narration).map(s => ({ text: s.text, dur: Math.max(0.8, s.text.split(/\s+/).filter(Boolean).length / wordsPerSecond), rate: 24000 }));
    const lily = sc.lily?.say ? { text: sc.lily.say, dur: Math.max(1.2, sc.lily.say.split(/\s+/).length / wordsPerSecond), reader: 'soomy', silent: true } : null;
    scenes[sc.id] = { sentences, lily };
  }
  return { scenes };
}

/** The timeline of a checked script with estimated timing (no audio). */
export function previewTimeline(script) {
  const tl = buildTimeline(script, estimatedVoice(script));
  tl.amp = null; tl.lilyAmp = null;
  return tl;
}

const pngOf = (svg) => new Resvg(svg, { fitTo: { mode: 'width', value: 1920 }, font: { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: 'Inter' } }).render().asPng();

/** The card of one timeline scene at time t, as a whole 1920x1080 SVG (what the big screen shows). */
export function screenSvg(tl, sc, t) {
  const entry = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const seg = (a, b) => Math.max(0, Math.min(1, (t - a) / (b - a)));
  const r = (id) => (id in sc.reveals ? entry(seg(sc.reveals[id], sc.reveals[id] + 0.5)) : entry(seg(sc.start + 0.12, sc.start + 0.8)));
  let focus = null;
  for (const f of sc.focus) if (t >= f.t) focus = f.id;
  const st = { r, focus, t, unit: tl.unit, title: tl.title || "", step: sc.index + 1, total: tl.total, asker: tl.asker, lilyFace: sc.lily?.face, lilySpeak: 0, lilyAmp: 0, quiz: sc.quiz ? { think: 0.4 } : null, pill: '' };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">${renderCard(sc.card || IDLE_CARD, st)}</svg>`;
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (n) => args.includes(`--${n}`);
  const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
  const [src, outArg] = args.filter((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--at'));
  if (!src || !outArg) { console.error('usage: preview.mjs <script.json | gold> <outDir> [--at 0.92] [--full]'); process.exit(2); }
  let raw;
  if (src === 'gold') {
    const { GOLD, castScene } = await import('./show.mjs');
    const quiz = { id: 'quiz', mood: 'curious', soomy: { pose: 'rest' }, quiz: { question: 'When does a loan end?', options: ['Never', 'On the end date', 'When you like'], answer: 1, explanation: 'A loan has a set end date.' } };
    const pick = (k) => ({ ...GOLD[k], id: k });
    raw = { title: 'How a library loan works', unit: 'Unit 1 · Preview', scenes: [pick('hook'), castScene('cast'), ...['define', 'steps', 'anatomy', 'timeline', 'story'].filter(k => GOLD[k]).map(pick), { ...pick('bridge'), focus: 'soomy' }, quiz, pick('recap')] };
  } else raw = JSON.parse(readFileSync(src, 'utf8'));
  const checked = validateScript(raw);
  if (!checked.ok) { console.error('The script needs fixing:\n - ' + checked.errors.join('\n - ')); process.exit(1); }
  const out = resolve(outArg);
  mkdirSync(out, { recursive: true });
  const tl = previewTimeline(checked.script);
  const at = Math.max(0, Math.min(1, Number(opt('at', '0.92'))));
  let stage = null;
  if (flag('full')) { const { Stage } = await import('./stage.mjs'); stage = new Stage(tl); }
  for (const sc of tl.scenes) {
    const t = sc.start + (sc.end - sc.start) * at;
    writeFileSync(join(out, `screen-${sc.id}.png`), pngOf(screenSvg(tl, sc, t)));
    if (stage) writeFileSync(join(out, `frame-${sc.id}.png`), stage.render(t));
    console.log(`${sc.id}: ${sc.card?.type || 'idle'} at ${t.toFixed(1)} s`);
  }
}
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.replace(/\\/g, "/").endsWith("stage/preview.mjs")) main().catch(e => { console.error(e.message); process.exit(1); });

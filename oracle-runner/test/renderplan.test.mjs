import test from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const DIR = new URL('../cloud/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const python = ['python', 'python3', 'py'].find(p => !spawnSync(p, ['--version']).error);
const run = (code) => {
  const r = spawnSync(python, ['-X', 'utf8', '-c', `import sys, json; sys.path.insert(0, ${JSON.stringify(DIR)}); import render_plan as rp\n${code}`], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`python failed: ${r.stderr}`);
  return JSON.parse(r.stdout.trim().split('\n').pop());
};
const T = python ? test : test.skip;

T('the lines to speak are dealt out to a few full GPUs (about 24 lines each, at most four), none empty, every line once', () => {
  const sizes = run('print(json.dumps({n: [len(g) for g in rp.voice_groups(list(range(n)))] for n in [0, 1, 24, 25, 48, 49, 57, 76, 94, 96, 97, 150, 500]}))');
  assert.deepEqual(sizes['0'], []);
  assert.deepEqual(sizes['1'], [1]); assert.deepEqual(sizes['24'], [24], 'up to 24 lines stay on one GPU');
  assert.deepEqual(sizes['25'], [13, 12]); assert.deepEqual(sizes['48'], [24, 24]); assert.deepEqual(sizes['49'], [17, 16, 16]);
  assert.deepEqual(sizes['57'], [19, 19, 19]); assert.deepEqual(sizes['76'], [19, 19, 19, 19]);
  assert.deepEqual(sizes['94'], [24, 24, 23, 23], 'the 12-19 render (94 lines) was ten GPUs of nine to ten lines: now four GPUs');
  assert.deepEqual(sizes['96'], [24, 24, 24, 24]); assert.deepEqual(sizes['97'], [25, 24, 24, 24]);
  assert.deepEqual(sizes['150'], [38, 38, 37, 37], 'a long lesson stays on four GPUs: 38 lines each');
  assert.equal(sizes['500'].length, 4, 'never more than four');
  for (const g of Object.values(sizes)) assert.ok(g.every(x => x > 0));
  const none = run('print(json.dumps([len(rp.voice_groups(list(range(n)))) for n in [1, 24, 25, 72, 73, 96, 97]]))');
  assert.deepEqual(none, [1, 1, 2, 3, 4, 4, 4], 'the number of GPUs follows the number of lines');
});

T('fewer, fuller GPUs cost less and finish in an acceptable time (measured per-line speeds of the 14 logged renders)', () => {
  // Per GPU type from the job records (docs/render-cost.md section 2): model load seconds, seconds a line, USD a second. The lines cost the same anywhere; each GPU adds a load and an idle wait.
  const gpu = { T4: { load: 15.4, line: 9.34, usd: 0.00015 }, A10: { load: 11.0, line: 6.55, usd: 0.000275 }, L4: { load: 16.7, line: 10.49, usd: 0.000206 } };
  const IDLE_OLD = 120, IDLE_NEW = 10;
  const render = (lines, n, g, idle) => ({ wall: g.load + Math.ceil(lines / n) * g.line, usd: (n * (g.load + idle) + lines * g.line) * g.usd });
  const sizes = run('print(json.dumps({n: len(rp.voice_groups(list(range(n)))) for n in [60, 94, 150]}))');
  for (const lines of [60, 94, 150]) {
    for (const [name, g] of Object.entries(gpu)) {
      const before = render(lines, 10, g, IDLE_OLD), after = render(lines, sizes[lines], g, IDLE_NEW);
      assert.ok(after.usd < before.usd * 0.8, `${name} ${lines} lines: ${after.usd.toFixed(3)} should be well under ${before.usd.toFixed(3)}`);
      assert.ok(after.wall <= 10 * 60, `${name} ${lines} lines: the voice step takes ${after.wall.toFixed(0)} s, within ten minutes`);
    }
  }
  // and 4 GPUs is the cheaper end of the sensible range: 3 would save a little more but take 25% longer; 10 costs more than it saves in time
  const g = gpu.T4, four = render(94, 4, g, IDLE_NEW), three = render(94, 3, g, IDLE_NEW), ten = render(94, 10, g, IDLE_NEW);
  assert.ok(four.usd < ten.usd && three.usd < four.usd && three.wall > four.wall);
});

T('the lines are dealt like cards: every line is in exactly one group, in order within it, and the groups hold a similar mix', () => {
  const g = run('print(json.dumps(rp.voice_groups(list(range(10)), lines_per_gpu=3, max_gpus=4)))');
  assert.deepEqual(g, [[0, 4, 8], [1, 5, 9], [2, 6], [3, 7]]);
  const all = run('print(json.dumps(sorted(x for g in rp.voice_groups(list(range(59))) for x in g)))');
  assert.deepEqual(all, Array.from({ length: 59 }, (_, i) => i));
  assert.deepEqual(run('print(json.dumps(rp.voice_groups(list(range(5)), lines_per_gpu=0, max_gpus=0)))'), [[0, 1, 2, 3, 4]], 'nonsense settings never divide by zero or drop lines');
});

T('the frames are cut into contiguous pieces that cover every frame once, up to 128 pieces', () => {
  const r = run('print(json.dumps({f: rp.frame_ranges(f) for f in [0, 1, 90, 100, 6810]}))');
  assert.deepEqual(r['0'], []); assert.deepEqual(r['1'], [[0, 1]]); assert.deepEqual(r['90'], [[0, 45], [45, 90]]); assert.deepEqual(r['100'], [[0, 34], [34, 68], [68, 100]].map(x => x));
  const long = r['6810'];
  assert.ok(long.length >= 126 && long.length <= 128, `the measured render had 6,810 frames: about 128 pieces of 54 frames (twice the workers) instead of 12 of 567; got ${long.length}`);
  assert.equal(long[0][0], 0); assert.equal(long.at(-1)[1], 6810);
  long.forEach((p, i) => { if (i) assert.equal(p[0], long[i - 1][1], 'no gap and no overlap'); assert.ok(p[1] > p[0]); });
  assert.ok(Math.max(...long.map(p => p[1] - p[0])) - Math.min(...long.map(p => p[1] - p[0])) <= 54, 'pieces are about the same size (the last may be shorter)');
});

test('the settings the code runs with match the limits it assumes', () => {
  const plan = readFileSync(new URL('../cloud/render_plan.py', import.meta.url), 'utf8');
  const modal = readFileSync(new URL('../cloud/modal_app.py', import.meta.url), 'utf8');
  const workers = Number(/^FRAME_MAX_WORKERS = (\d+)/m.exec(plan)[1]), gpus = Number(/^VOICE_MAX_GPUS = (\d+)/m.exec(plan)[1]), pieces = Number(/^FRAME_MAX_PIECES = (\d+)/m.exec(plan)[1]);
  assert.match(modal, new RegExp(`max_containers=${workers}, retries=modal.Retries\\(max_retries=2, initial_delay=2.0\\)\\)[^\\n]*\\ndef render_stage_frames`), 'the frame workers the code asks for are the workers the function allows');
  assert.ok(gpus <= 10, 'one render never asks for more GPUs than a workspace may run'); assert.equal(gpus, 4); assert.equal(Number(/^VOICE_LINES_PER_GPU = (\d+)/m.exec(plan)[1]), 24);
  assert.ok(pieces >= workers, 'there are at least as many pieces as workers, so no worker is idle');
  assert.match(modal, /add_local_file\(RUNNER \/ "cloud" \/ "render_plan.py", "\/root\/render_plan.py"/, 'the module is in the image');
  assert.match(modal, /voice_groups\(todo\)/); assert.match(modal, /frame_ranges\(frames\)/);
  assert.match(modal, /"voice_gpus": voice_gpus, "frame_workers": len\(ranges\)/, 'the result says how the render was split');
});

test('the voice step says how each GPU did (which GPU, load time, total time) and does not pay for a two-minute idle wait after a batch', () => {
  const tts = readFileSync(new URL('../cloud/studio_tts.py', import.meta.url), 'utf8');
  assert.match(tts, /scaledown_window=10\)\r?\ndef speak/, 'the idle wait was 120 s: 47% of a render\'s voice bill, and it did not save the model load, which happens inside speak()');
  assert.match(tts, /gpu=\["T4", "L4", "A10G"\]/, 'cheapest GPU first (USD a line: T4 0.0014, A10G 0.0018 to 0.0022, L4 0.0022)');
  assert.match(tts, /model = ChatterboxTTS\.from_pretrained\(device="cuda"\)/, 'the model is loaded inside speak(), so a warm container saves no load');
  assert.match(tts, /"gpu": torch\.cuda\.get_device_name\(0\), "lines": len\(items\), "load_s": round\(load_s, 1\), "seconds": round\(time\.time\(\) - t_start, 1\)/);
  assert.match(tts, /o\["_batch"\] = info/);
  const modal = readFileSync(new URL('../cloud/modal_app.py', import.meta.url), 'utf8');
  assert.match(modal, /voice_batches\.append\(batch\[0\]\["_batch"\]\)/);
  assert.match(modal, /-> tuple:\r?\n    \"\"\"Draws frames[\s\S]*return f\.read\(\), round\(time\.time\(\) - t0, 1\)/, 'a frame piece returns its video and the seconds it took');
  assert.match(modal, /"frame_seconds": \{"min": seg_seconds\[0\], "median": seg_seconds\[len\(seg_seconds\) \/\/ 2\], "max": seg_seconds\[-1\]\}/);
});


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

T('the lines to speak are dealt out to at most ten GPUs, none empty, every line once', () => {
  const sizes = run('print(json.dumps({n: [len(g) for g in rp.voice_groups(list(range(n)))] for n in [0, 1, 6, 7, 12, 13, 59, 60, 500]}))');
  assert.deepEqual(sizes['0'], []);
  assert.deepEqual(sizes['1'], [1]); assert.deepEqual(sizes['6'], [6], 'six lines or fewer stay on one GPU');
  assert.deepEqual(sizes['7'], [4, 3]); assert.deepEqual(sizes['12'], [6, 6]); assert.deepEqual(sizes['13'], [5, 4, 4]);
  assert.deepEqual(sizes['59'], [6, 6, 6, 6, 6, 6, 6, 6, 6, 5], 'a render of 59 lines: ten GPUs, six lines each, instead of one GPU');
  assert.deepEqual(sizes['60'], Array(10).fill(6));
  assert.equal(sizes['500'].length, 10, 'never more than ten: the GPUs of a workspace');
  for (const g of Object.values(sizes)) assert.ok(g.every(x => x > 0));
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
  assert.ok(gpus <= 10, 'one render never asks for more GPUs than a workspace may run');
  assert.ok(pieces >= workers, 'there are at least as many pieces as workers, so no worker is idle');
  assert.match(modal, /add_local_file\(RUNNER \/ "cloud" \/ "render_plan.py", "\/root\/render_plan.py"/, 'the module is in the image');
  assert.match(modal, /voice_groups\(req\["items"\]\)/); assert.match(modal, /frame_ranges\(frames\)/);
  assert.match(modal, /"voice_gpus": voice_gpus, "frame_workers": len\(ranges\)/, 'the result says how the render was split');
});

test('the voice step says how each GPU did (which GPU, load time, total time) and stays warm for two minutes after a batch', () => {
  const tts = readFileSync(new URL('../cloud/studio_tts.py', import.meta.url), 'utf8');
  assert.match(tts, /scaledown_window=120\)\r?\ndef speak/);
  assert.match(tts, /"gpu": torch\.cuda\.get_device_name\(0\), "lines": len\(items\), "load_s": round\(load_s, 1\), "seconds": round\(time\.time\(\) - t_start, 1\)/);
  assert.match(tts, /o\["_batch"\] = info/);
  const modal = readFileSync(new URL('../cloud/modal_app.py', import.meta.url), 'utf8');
  assert.match(modal, /voice_batches\.append\(batch\[0\]\["_batch"\]\)/);
  assert.match(modal, /-> tuple:\r?\n    \"\"\"Draws frames[\s\S]*return f\.read\(\), round\(time\.time\(\) - t0, 1\)/, 'a frame piece returns its video and the seconds it took');
  assert.match(modal, /"frame_seconds": \{"min": seg_seconds\[0\], "median": seg_seconds\[len\(seg_seconds\) \/\/ 2\], "max": seg_seconds\[-1\]\}/);
});


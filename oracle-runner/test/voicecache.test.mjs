import test from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// The voice line cache (cloud/voice_cache.py): the Python tests of the cache itself run here so `npm test` covers them, and the wiring in modal_app.py is checked.
const DIR = new URL('../cloud/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const python = ['python', 'python3', 'py'].find(p => !spawnSync(p, ['--version']).error);
const T = python ? test : test.skip;

T('the cache: same text hits, any change misses, the audio settings match the voice step, cleanup is oldest first (python unit tests)', () => {
  const r = spawnSync(python, ['-W', 'ignore', '-X', 'utf8', '-m', 'unittest', 'test_voice_cache', 'test_cache_prune', 'test_finished_video', 'test_build_stage_offline'], { cwd: DIR, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /OK/);
});

test('modal_app speaks only the lines the cache does not have, keeps the new ones, and has an off switch', () => {
  const m = readFileSync(new URL('../cloud/modal_app.py', import.meta.url), 'utf8');
  assert.match(m, /add_local_file\(RUNNER \/ "cloud" \/ "voice_cache.py", "\/root\/voice_cache.py"/, 'the module is in the image');
  assert.match(m, /voice_lines = modal.Volume.from_name\("academy-voice-lines", create_if_missing=True\)/);
  assert.match(m, /voice_cache.speak_with_cache\(req\["items"\], req\["refs"\], speak_batches, VOICE_CACHE_DIR if cache_on else None\)/);
  assert.match(m, /voice_lines\.commit\(\)/);
  assert.match(m, /p\.get\("voiceCache"\) is not False/, 'a job can switch the cache off');
  assert.match(m, /"voice_lines": voice_stats/, 'the result says how many lines came from the cache');
  for (const fn of ['drain_video_jobs', 'build_stage_from_script']) assert.match(m, new RegExp(`volumes=\\{VOICE_CACHE_DIR: voice_lines, "/work": work\\}\\)\\ndef ${fn}`), `${fn} runs a render, so it mounts the cache`);
  // the GPU function is not changed by the cache: it never sees the volume
  const tts = readFileSync(new URL('../cloud/studio_tts.py', import.meta.url), 'utf8');
  assert.doesNotMatch(tts, /voice_cache|voice-lines/);
});

test('the half-hourly wake function gives up fast: it was billed about 120 s for every run', () => {
  const m = readFileSync(new URL('../cloud/modal_app.py', import.meta.url), 'utf8');
  assert.match(m, /schedule=modal\.Period\(minutes=30\), cpu=0\.25, memory=512, timeout=60\)\r?\ndef wake_deferred/);
  assert.match(m, /"due"\], env=\{\*\*os\.environ, "ACADEMY_API_TIMEOUT_MS": "15000"\}\)/);
  // three tries of 15 s plus the pauses between them fit inside the function's timeout
  assert.ok(3 * 15 + 1 + 2 < 60);
});

test('a finished video is kept before publishing and the publish is tried again (three retries), then reused by the next try', () => {
  const m = readFileSync(new URL('../cloud/modal_app.py', import.meta.url), 'utf8');
  assert.match(m, /add_local_file\(RUNNER \/ "cloud" \/ "finished_video.py", "\/root\/finished_video.py"/);
  assert.match(m, /finished_video\.keep\(kept_root, fjob, fkey, out, lesson_id\)[\s\S]*step\("Publishing"\)\s+pub = publish_finished\(\)/, 'kept first, then published');
  assert.match(m, /finished_video\.publish_with_retry\(once\)/);
  assert.match(m, /volumes=\{VOICE_CACHE_DIR: voice_lines, "\/work": work\}\)\ndef drain_video_jobs/, 'the worker that runs a render can see the volume');
  const f = readFileSync(new URL('../cloud/finished_video.py', import.meta.url), 'utf8');
  assert.match(f, /RETRY_DELAYS = \(15, 45, 120\)/);
});

test('the other-language voice also takes the cheapest GPU first and does not idle for a minute', () => {
  const t = readFileSync(new URL('../cloud/studio_tts_lang.py', import.meta.url), 'utf8');
  assert.match(t, /gpu=\["T4", "L4", "A10G"\], timeout=2400, volumes=\{"\/cache": cache\}, scaledown_window=10\)\r?\ndef speak_lang/);
  assert.match(t, /chatterbox-tts==0\.1\.7/, 'the pinned model version is unchanged');
});

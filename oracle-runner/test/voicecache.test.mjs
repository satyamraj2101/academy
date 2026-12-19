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
  const r = spawnSync(python, ['-W', 'ignore', '-X', 'utf8', '-m', 'unittest', 'test_voice_cache', 'test_cache_prune'], { cwd: DIR, encoding: 'utf8' });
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
  for (const fn of ['drain_video_jobs', 'build_stage_from_script']) assert.match(m, new RegExp(`volumes=\\{VOICE_CACHE_DIR: voice_lines\\}\\)\\ndef ${fn}`), `${fn} runs a render, so it mounts the cache`);
  // the GPU function is not changed by the cache: it never sees the volume
  const tts = readFileSync(new URL('../cloud/studio_tts.py', import.meta.url), 'utf8');
  assert.doesNotMatch(tts, /voice_cache|voice-lines/);
});

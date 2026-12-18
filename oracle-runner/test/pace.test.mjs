import test from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BASE_CPS, VOICE_SPEED, TARGET_CPS, MAX_TEMPO, MIN_TEMPO, PAUSE_CAP } from '../src/stage/pace.mjs';
import { planVoice, finishVoice } from '../src/stage/voice.mjs';
import { buildTimeline } from '../src/stage/timeline.mjs';
import { estimateMinutes, flagsOf } from '../src/batch.mjs';
import { writeWav } from '../src/stage/wav.mjs';

test('lessons are spoken at 1.30x, and the GPU step holds the same number', () => {
  assert.equal(VOICE_SPEED, 1.3);
  assert.equal(TARGET_CPS, 19.5);
  const py = readFileSync(new URL('../cloud/studio_tts.py', import.meta.url), 'utf8');
  assert.match(py, new RegExp(`^BASE_CPS = ${BASE_CPS}\.0`, 'm'));
  assert.match(py, new RegExp(`^VOICE_SPEED = ${VOICE_SPEED.toFixed(2)}`, 'm'));
  assert.match(py, /^TARGET_CPS = round\(BASE_CPS \* VOICE_SPEED, 1\)/m);
  assert.match(py, new RegExp(`TEMPO_MIN, TEMPO_MAX = ${MIN_TEMPO.toFixed(2)}, ${MAX_TEMPO.toFixed(2)}`));
  assert.match(py, new RegExp(`^PAUSE_CAP = ${PAUSE_CAP}`, 'm'));
  assert.ok(MAX_TEMPO <= 1.25 && MIN_TEMPO >= 0.85, 'a line is never stretched hard: that is what made some lines sound rushed and others smeared');
});

test('the length of a lesson is estimated at the faster pace, and a short video is judged against it', () => {
  const words = (n) => Array.from({ length: n }, () => 'word').join(' ');
  const script = { scenes: [{ narration: words(600) }, { narration: words(600) }] };
  assert.equal(estimateMinutes(script), Math.round(((1200 * 0.5 / 1.3 + 2 * 1.2) / 60) * 10) / 10);
  assert.ok(estimateMinutes(script) < 1200 * 0.5 / 60 + 0.1, 'shorter than at the old pace');
  assert.ok(!flagsOf({ script, minutes: 4.5, warnings: [] }).some(f => /short/.test(f.text)), '4.5 minutes is no longer "short"');
  assert.ok(flagsOf({ script, minutes: 3.2, warnings: [] }).some(f => /short/.test(f.text)));
});

const scene = { id: 's2', cues: [], narration: 'A renewal date matters. Good question. You set the alert early. Then nobody is surprised.', mood: 'warm', card: { type: 'story', data: {} },
  lily: { say: 'When should I set the alert?', before: 'Good question', face: 'smile' } };
const plan = () => planVoice({ scenes: [scene, { id: 's1', narration: 'Hello there. Welcome.', mood: 'calm' }] }, mkdtempSync(join(tmpdir(), 'pace-')));

test("Lily's question is spoken: Soomy's voice reads it, in the same loudness and with his mood", () => {
  const p = plan();
  const ask = p.items.find(i => i.kind === 'lily');
  assert.deepEqual({ id: ask.id, scene: ask.scene, text: ask.text, voice: ask.voice }, { id: 's2__lily', scene: 's2', text: 'When should I set the alert?', voice: undefined });
  assert.ok(p.req.items.some(i => i.id === 's2__lily'), 'it is sent to the voice step like any other line');
  assert.equal(p.items.filter(i => i.scene === 's1' && i.kind === 'lily').length, 0, 'a scene without Lily asks nothing');
});

test('a line spoken at the old pace is not reused: the voice is made again at the new one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pace-'));
  const a = planVoice({ scenes: [{ id: 'x', narration: 'Hello there.', mood: 'warm' }] }, dir);
  assert.ok(a.items[0].key && a.todo.length === 1);
  const old = JSON.stringify(['tts5', 'chatterbox', 'soomy', 'Hello there.', 0.5, 0.35]);
  assert.notEqual(a.items[0].key, old);
});

function voiceFor(dir) {
  const p = planVoice({ scenes: [scene] }, dir);
  for (const it of p.items) writeWav(join(p.raw, `${it.id}.wav`), Float32Array.from({ length: 24000 * (it.kind === 'lily' ? 3 : 2) }, (_, i) => 0.3 * Math.sin(i / 15)), 24000);
  return finishVoice({ scenes: [scene] }, dir);
}

test("finishing the voice gives Lily's line a real recording read by Soomy", () => {
  const v = voiceFor(mkdtempSync(join(tmpdir(), 'pace-')));
  const l = v.scenes.s2.lily;
  assert.equal(l.reader, 'soomy');
  assert.ok(l.file && l.dur > 2.5 && !l.silent);
  assert.equal(l.text, 'When should I set the alert?');
});

test("in the timeline Soomy's own voice reads her question just before the sentence it belongs to, and the bubble is highlighted while he does", () => {
  const v = voiceFor(mkdtempSync(join(tmpdir(), 'pace-')));
  const tl = buildTimeline({ title: 'T', unit: 'U', scenes: [{ ...scene, soomy: { pose: 'rest' }, pause: 0.5, camera: 'teach' }] }, v);
  assert.ok(tl.audio.every(a => a.who === 'soomy'), 'there is no second voice: everything is Soomy');
  const ls = tl.scenes[0].lilySay;
  assert.equal(ls.reader, 'soomy'); assert.equal(ls.silent, true, 'a soft pulse on her bubble, not an envelope of a voice she does not have');
  const during = tl.audio.filter(a => a.start < ls.t1 - 0.01 && a.start + a.dur > ls.t0 + 0.01);
  assert.equal(during.length, 1, 'only the question is heard while the bubble is up');
  const before = tl.audio.filter(a => a.start + a.dur <= ls.t0 + 0.01).length;
  assert.equal(before, 1, 'one sentence came first; the question is read just before "Good question"');
  assert.ok(tl.scenes[0].reveals.bubble <= ls.t0 + 0.001, 'her question appears as it is read');
});

test("every line is spoken from one fixed clip of Soomy, and a change of that clip makes the lines be spoken again", async () => {
  const { existsSync, readFileSync } = await import('node:fs');
  const ref = new URL('../assets/studio/soomy_ref.wav', import.meta.url);
  assert.ok(existsSync(ref), 'the reference clip is in the repository');
  const bytes = readFileSync(ref), secs = (bytes.length - 44) / 2 / 24000;
  assert.ok(secs >= 6 && secs <= 10.5, `a reference of 6 to 10 seconds (it is ${secs.toFixed(1)})`);
  const p = plan();
  assert.equal(p.req.refs.soomy, bytes.toString('base64'), 'the clip travels with the request');
  assert.ok(p.req.items.every(i => !i.voice), 'no line asks for another voice: the GPU step uses the clip for all of them');
  const py = readFileSync(new URL('../cloud/studio_tts.py', import.meta.url), 'utf8');
  assert.match(py, /"soomy" if "soomy" in paths/, 'the voice step picks it up by default');
  assert.match(py, /audio_prompt_path/);
});

test("the moods change the feeling a little, never the pace: one value of cfg for all of them, and a narrow band of exaggeration", async () => {
  const { MOODS } = await import('../src/stage/schema.mjs');
  const cfgs = new Set(Object.values(MOODS).map(m => m[1])), ex = Object.values(MOODS).map(m => m[0]);
  assert.equal(cfgs.size, 1);
  assert.ok(Math.max(...ex) - Math.min(...ex) <= 0.12);
});

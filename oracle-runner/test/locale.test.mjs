import test from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LEAD, TAIL, MAX_TEMPO, CPS, hasVoice, cpsOf, budgetChars, fitScene, speechChunks, captionCues, toVtt, layout, mixArgs } from '../src/locale/fit.mjs';
import { translationPrompt, translateScenes, languageName } from '../src/locale/translate.mjs';
import { writeWav } from '../src/stage/wav.mjs';
import { assembleStep } from '../src/cloud/locale.mjs';

test('a voice is fitted to its scene: faster when long, never slowed when short', () => {
  assert.equal(fitScene(5, 10).tempo, 1);
  assert.equal(fitScene(5, 10).ok, true);
  const long = fitScene(11, 10);                                 // room is 10 - 0.55 = 9.45, so it needs 1.164
  assert.ok(Math.abs(long.tempo - 11 / 9.45) < 0.001 && long.ok);
  const toolong = fitScene(14, 10);
  assert.equal(toolong.tempo, MAX_TEMPO);
  assert.equal(toolong.ok, false);
  assert.equal(fitScene(2, 10).tempo, 1, 'far too short: left at its natural pace, never stretched');
  assert.equal(fitScene(0, 10).empty, true);
});

test('the speaking speed table: voice languages, any other gets captions only', () => {
  assert.equal(hasVoice('hi'), true); assert.equal(hasVoice('pt-BR'), true); assert.equal(hasVoice('mr'), false);
  assert.equal(cpsOf('ja') < cpsOf('es'), true);
  assert.equal(cpsOf('xx'), 13);
  assert.equal(Object.keys(CPS).length, 22);
  assert.equal(budgetChars(12, 'es'), Math.floor((12 - LEAD - TAIL) * 15.5 * 1.12));
});

test('text for the voice is cut at sentence ends and commas, never inside a word, and keeps every word', () => {
  const t = 'A contract is a promise the law will enforce. When both sides agree on the price, the date and the work to be done, the agreement is formed and the law will help to enforce it if one side does not keep its word.';
  const c = speechChunks(t, 90);
  assert.ok(c.length >= 3 && c.every(x => x.length <= 90));
  assert.equal(c.join(' '), t);
  assert.deepEqual(speechChunks('', 90), []);
  assert.deepEqual(speechChunks('こんにちは。元気ですか。', 90), ['こんにちは。', '元気ですか。']);
});

test('captions share the scene time in proportion to length and end exactly on time; WebVTT is well formed', () => {
  const c = captionCues('A contract is a promise. It is enforced by the law, so each side must keep it.', 10, 20);
  assert.equal(c[0].start, 10); assert.equal(c.at(-1).end, 20); assert.equal(c[0].end, c[1].start);
  const v = toVtt(c);
  assert.match(v, /^WEBVTT\n\n1\n00:00:10\.000 --> /);
  assert.deepEqual(captionCues('', 0, 5), []);
});

test('layout places each scene voice after its breath, flags a line that cannot fit, and still gives captions to a language with no voice', () => {
  const scenes = [{ id: 's1', start: 0, end: 12, text: 'Hola. Un contrato es una promesa.', speech: 6 }, { id: 's2', start: 12, end: 20, text: 'Ahora las partes del contrato, una por una, con calma.', speech: 14 }];
  const r = layout(scenes, { duration: 20 });
  assert.equal(r.placed[0].at, LEAD);
  assert.equal(r.placed[0].tempo, 1);
  assert.equal(r.flagged.length, 1);
  assert.equal(r.flagged[0].id, 's2');
  assert.ok(r.cues.every(c => c.end > c.start && c.start >= 0));
  const caps = layout(scenes.map(({ speech, ...s }) => s), { duration: 20 });
  assert.equal(caps.placed.length, 0);
  assert.ok(caps.cues.length >= 2 && caps.flagged.length === 0, 'captions only: nothing to fit');
  assert.ok(caps.cues.every(c => c.end <= 20));
});

test('the mix command delays each scene to its place and cuts the track to the length of the video', () => {
  const a = mixArgs([{ id: 'a', at: 0.25, tempo: 1 }, { id: 'b', at: 12.3, tempo: 1.12 }], { a: 'a.wav', b: 'b.wav' }, 'out.mp3', 20);
  const f = a[a.indexOf('-filter_complex') + 1];
  assert.match(f, /\[0:a\]adelay=250\|250,apad\[a0\]/);
  assert.match(f, /\[1:a\]atempo=1.12,adelay=12300\|12300,apad\[a1\]/);
  assert.match(f, /amix=inputs=2:normalize=0:duration=longest,atrim=0:20\[mix\]/);
  assert.equal(a.at(-1), 'out.mp3');
  assert.match(mixArgs([{ id: 'a', at: 1, tempo: 1 }], { a: 'a.wav' }, 'o.mp3', 9)[mixArgs([{ id: 'a', at: 1, tempo: 1 }], { a: 'a.wav' }, 'o.mp3', 9).indexOf('-filter_complex') + 1], /\[a0\]atrim=0:9\[mix\]/);
});

test('the translation prompt names the language, the limits and the names to keep, and asks for JSON', () => {
  const p = translationPrompt({ items: [{ id: 's1', text: 'A contract is a promise.', max: 90 }], language: 'Hindi', title: 'What is a contract' });
  for (const s of ['into Hindi', '"max":90', 'SpotCLM', 'What is a contract', '{"scenes":[{"id"']) assert.ok(p.includes(s), s);
  assert.ok(translationPrompt({ items: [{ id: 's1', text: 'x', max: 9, long: 'yy' }], language: 'Hindi', shorten: true }).includes('too_long'));
  assert.equal(languageName('hi'), 'Hindi'); assert.equal(languageName('mr', 'Marathi'), 'Marathi'); assert.equal(languageName('zz'), 'zz');
});

test('translating batches the scenes, asks again for a scene the model skipped, and shortens lines that are too long', async () => {
  const calls = [];
  const gen = async (prompt) => {
    calls.push(prompt);
    const ids = [...prompt.matchAll(/"id":"(s\d+)"/g)].map(m => m[1]);
    const shorten = prompt.includes('too_long');
    return { scenes: ids.filter(id => !(calls.length === 1 && id === 's2')).map(id => ({ id, text: shorten ? 'corto' : (id === 's3' ? 'x'.repeat(200) : `texto ${id}`) })) };
  };
  const items = ['s1', 's2', 's3'].map(id => ({ id, text: `English ${id}`, max: id === 's3' ? 50 : 100 }));
  const r = await translateScenes({ items, code: 'es', title: 'T', generate: gen });
  assert.equal(r.lines.s1, 'texto s1');
  assert.equal(r.lines.s2, 'texto s2', 'the skipped scene was asked for again');
  assert.equal(r.lines.s3, 'corto', 'the long line was shortened');
  assert.deepEqual(r.over, []); assert.deepEqual(r.missing, []);
  assert.equal(calls.length, 3);
});

test('a line that stays too long is kept and flagged; a "shorter" line that got longer is never used; an empty source is skipped', async () => {
  const gen = async (prompt) => ({ scenes: [...prompt.matchAll(/"id":"(s\d+)"/g)].map(m => ({ id: m[1], text: prompt.includes('too_long') ? 'x'.repeat(400) : 'y'.repeat(200) })) });
  const r = await translateScenes({ items: [{ id: 's1', text: 'Hello', max: 50 }, { id: 's2', text: '  ', max: 50 }], code: 'hi', generate: gen });
  assert.equal(r.lines.s1.length, 200);
  assert.deepEqual(r.over, [{ id: 's1', chars: 200, max: 50 }]);
  assert.ok(!('s2' in r.lines));
});

test('assembling: scene voices are fitted, mixed into one track as long as the video, with captions (needs ffmpeg)', { skip: spawnSync('ffmpeg', ['-version']).status !== 0 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'loc-')), raw = join(dir, 'raw');
  execFileSync(process.execPath, ['-e', `require('fs').mkdirSync(${JSON.stringify(raw)}, { recursive: true })`]);
  const tone = (secs, hz) => Float32Array.from({ length: Math.round(24000 * secs) }, (_, i) => 0.4 * Math.sin((2 * Math.PI * hz * i) / 24000));
  writeWav(join(raw, 's1__0.wav'), tone(3, 300), 24000);
  writeWav(join(raw, 's1__1.wav'), tone(2, 400), 24000);
  writeWav(join(raw, 's2__0.wav'), tone(4, 500), 24000);
  writeFileSync(join(dir, 'plan.json'), JSON.stringify({ voice: true, duration: 20, label: 'Spanish', scenes: [
    { id: 's1', start: 0, end: 10, text: 'Hola a todos. Hoy vemos qué es un contrato.' }, { id: 's2', start: 10, end: 20, text: 'Ahora miramos las partes.' }] }));
  const r = await assembleStep({ payload: {} }, dir);
  assert.equal(r.audio, true); assert.equal(r.scenes, 2); assert.ok(r.cues >= 2);
  assert.ok(existsSync(join(dir, 'audio.mp3')) && readFileSync(join(dir, 'captions.vtt'), 'utf8').startsWith('WEBVTT'));
  const secs = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', join(dir, 'audio.mp3')]).toString());
  assert.ok(Math.abs(secs - 20) < 0.3, `the track is as long as the video (${secs})`);
});

test('assembling stops with the scene names when a voice cannot fit its scene', { skip: spawnSync('ffmpeg', ['-version']).status !== 0 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'loc-')), raw = join(dir, 'raw');
  execFileSync(process.execPath, ['-e', `require('fs').mkdirSync(${JSON.stringify(raw)}, { recursive: true })`]);
  writeWav(join(raw, 's1__0.wav'), Float32Array.from({ length: 24000 * 14 }, (_, i) => 0.4 * Math.sin(i / 20)), 24000);
  writeFileSync(join(dir, 'plan.json'), JSON.stringify({ voice: true, duration: 10, scenes: [{ id: 's1', start: 0, end: 10, text: 'Un texto muy largo para esta escena.' }] }));
  await assert.rejects(() => assembleStep({ payload: {} }, dir), e => /too long for their scenes.*s1/.test(e.message) && e.flagged?.[0]?.id === 's1');
});

// What the script engine writes must reach the video engine as written: settings kept through the plan step, pictures made only for cards
// that draw them, and cue targets that exist on the card.
import test from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { validateScript } from '../src/stage/schema.mjs';
import { buildTimeline } from '../src/stage/timeline.mjs';
import { pictureScenes, PICTURE_CARDS } from '../src/stage/images.mjs';
import { CARDS } from '../src/stage/cards.mjs';

const hook = { id: 's1', mood: 'warm', soomy: { pose: 'wave' }, narration: "Hello, I'm Soomy, and welcome to SpotCLM Academy. Let us begin.", card: { type: 'hook', data: { title1: 'How a loan', title2: 'works', learn: ['What a loan is', 'The loan period'] } }, cues: [] };
const sent = (text) => ({ text, file: `/x/${text}.wav`, dur: 1.2, rate: 24000 });
const voice = { engine: 'chatterbox', scenes: { s1: { sentences: ["Hello, I'm Soomy, and welcome to SpotCLM Academy.", 'Let us begin.'].map(sent) } } };

test('opening:false survives the plan step, so a video without the welcome screen really has none', () => {
  const on = validateScript({ title: 'T', unit: 'U', scenes: [hook] }), off = validateScript({ title: 'T', unit: 'U', opening: false, scenes: [hook] });
  assert.equal(on.ok && off.ok, true);
  assert.equal('opening' in on.script, false, 'the default (a welcome screen) adds nothing to the script');
  assert.equal(off.script.opening, false);
  assert.equal(validateScript(off.script).script.opening, false, 'it survives a second pass (the render step reads the saved script)');
  assert.ok(buildTimeline(on.script, voice).opening > 0);
  assert.equal(buildTimeline(off.script, voice).opening, 0);
});

test('pictures are made only for scenes whose card draws them', () => {
  const pic = { prompt: 'A student at a library desk', alt: 'A student' };
  const script = { scenes: [
    { id: 'a', image: pic, card: { type: 'hook', data: {} } },
    { id: 'b', image: pic, card: { type: 'define', data: {} } },
    { id: 'c', image: pic, card: { type: 'story', data: {} } },
    { id: 'd', image: pic, card: { type: 'steps', data: {} } },
    { id: 'e', card: { type: 'define', data: {} } },
  ] };
  assert.deepEqual(pictureScenes(script).map(s => s.id), ['a', 'b']);
  for (const type of PICTURE_CARDS) assert.ok(CARDS[type], `${type} is a card the video engine draws`);
});

test('writing notes given to the model are never spoken', async () => {
  const { dropStageTalk, buildScene } = await import('../src/stage/write-chunked.mjs');
  const said = 'The previous scene was about: Defining CLM software. Software supports the way of working. It does not replace it.';
  assert.equal(dropStageTalk(said), 'Software supports the way of working. It does not replace it.');
  assert.equal(dropStageTalk('A scene in a film is not a contract.'), 'A scene in a film is not a contract.');
  const sc = buildScene({ narration: said, card: null }, { kind: 'bridge' }, 3);
  assert.ok(!/previous scene/i.test(sc.narration));
});

test('a scene never opens with the sentence the scene before it just said', async () => {
  const { auditScript } = await import('../src/stage/audit.mjs');
  const pause = { id: 's2', mood: 'calm', soomy: { pose: 'rest' }, narration: 'Let us pause here. Say it in your own words. To understand contracts, let us follow one example on a timeline.', card: null, cues: [] };
  const next = { id: 's3', mood: 'calm', soomy: { pose: 'rest' }, narration: 'To understand contracts, let us follow one example on a timeline. The phone plan is our subject.', card: null, cues: [] };
  const fresh = { ...next, narration: 'Here is the phone plan, step by step. The phone plan is our subject.' };
  const said = (scenes) => auditScript({ scenes }, { scenesOnly: true }).problems.filter(p => /repeats a sentence/.test(p));
  assert.equal(said([hook, pause, next]).length, 1);
  assert.match(said([hook, pause, next])[0], /^scene 3 \(s3\)/);
  assert.equal(said([hook, pause, fresh]).length, 0);
});

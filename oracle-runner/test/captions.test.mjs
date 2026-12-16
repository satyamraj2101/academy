import test from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { captionCues, cuesForText, wrapLines, deClm } from '../src/video/captions.mjs';

test('lines break between words and never run past the limit', () => {
  const lines = wrapLines('A contract commits the company, so the right people check it before anyone signs it.', 48);
  assert.ok(lines.length >= 2);
  for (const l of lines) assert.ok(l.length <= 48, l);
  assert.equal(lines.join(' '), 'A contract commits the company, so the right people check it before anyone signs it.');
});

test('the lines of one stretch share its time in proportion to their length and fill it exactly', () => {
  const cues = cuesForText('one two three four five six seven eight nine ten eleven twelve thirteen fourteen', 10, 6, 30);
  assert.equal(cues[0].start, 10);
  assert.ok(Math.abs(cues[cues.length - 1].end - 16) < 1e-9);
  for (let i = 1; i < cues.length; i++) assert.ok(Math.abs(cues[i].start - cues[i - 1].end) < 1e-9);
});

test('C L M is spelled out for the voice and shown as CLM', () => {
  assert.equal(deClm('C L M and C L M'), 'CLM and CLM');
});

test('when the caption reads like the speech, each voiced chunk is timed exactly', () => {
  const parts = [{ text: 'C L M tracks every contract. It never forgets a date.', start: 0, dur: 6, chunks: [
    { text: 'C L M tracks every contract.', start: 0.2, dur: 2.1 }, { text: 'It never forgets a date.', start: 2.6, dur: 1.9 },
  ] }];
  const cues = captionCues('CLM tracks every contract. It never forgets a date.', parts, 6);
  assert.deepEqual(cues.map(c => [c.text, +c.start.toFixed(2), +c.end.toFixed(2)]), [['CLM tracks every contract.', 0.2, 2.3], ['It never forgets a date.', 2.6, 4.5]]);
});

test('a caption written differently from the speech is spread over its whole part instead', () => {
  const parts = [{ text: 'Hi, I am Soomy.', start: 1, dur: 4, chunks: [{ text: 'Hi, I am Soomy.', start: 1, dur: 2 }] }];
  const cues = captionCues('Welcome to the course', parts, 6);
  assert.equal(cues.length, 1);
  assert.equal(cues[0].text, 'Welcome to the course');
  assert.equal(cues[0].start, 1);
  assert.equal(cues[0].end, 5);
});

test('quiz scenes: each "||" part is timed on its own, after the silent think pause', () => {
  const parts = [
    { text: 'Which one is right? Think about it.', start: 0, dur: 3, chunks: [{ text: 'Which one is right? Think about it.', start: 0, dur: 3 }] },
    { text: 'The answer is B.', start: 7, dur: 1.5, chunks: [{ text: 'The answer is B.', start: 7, dur: 1.5 }] },
  ];
  const cues = captionCues('Which one is right? Think about it. || The answer is B.', parts, 9);
  assert.deepEqual(cues.map(c => c.text), ['Which one is right? Think about it.', 'The answer is B.']);
  assert.equal(cues[1].start, 7);
});

test('a missing part falls back to the whole scene', () => {
  const cues = captionCues('Only caption', [], 5);
  assert.equal(cues[0].start, 0);
  assert.equal(cues[0].end, 5);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { repairScript } from '../src/stage/repair.mjs';
import { validateScript } from '../src/stage/schema.mjs';
import { renderCard } from '../src/stage/cards.mjs';

const steps = (narration, cues) => ({
  id: 's1', narration, mood: 'warm', soomy: { pose: 'point' }, cues,
  card: { type: 'steps', data: {
    title: 'Keeping records clean',
    panels: [
      { id: 'p1', name: 'Identify', l1: 'Find duplicates', l2: 'or errors', icon: 'doc' },
      { id: 'p2', name: 'Agree name', l1: 'Ask for the spelling', l2: '', icon: 'people' },
      { id: 'p3', name: 'Merge', l1: 'Combine records', l2: 'into one', icon: 'check' },
    ],
    details: {
      p1: { label: 'Identify', h1: 'Find duplicate records', h2: 'or spelling errors' },
      p2: { label: 'Agree name', h1: 'Ask how the company', h2: 'wants names written' },
      p3: { label: 'Merge', h1: 'Combine duplicate records', h2: 'into one clean entry' },
    },
  } },
});
const NARRATION = 'Imagine looking for every contract with one supplier. Keeping party records clean makes that easy. First, you identify duplicates or errors. For example Acme Inc and ACME Corporation. Then you agree the name by asking for the preferred spelling. Finally you merge the duplicate records into one clean entry. Now search works.';
const at = (cues, item) => cues.find(c => c.item === item)?.at;
const sentenceNo = (phrase) => NARRATION.split(/(?<=[.!?])\s+/).findIndex(s => s.toLowerCase().includes(phrase.toLowerCase()));

test('cues that miss the narration are replaced by timing that follows the card in order', () => {
  const r = repairScript({ title: 'T', scenes: [steps(NARRATION, [{ item: 'p3', at: 'a phrase that is not spoken' }])] });
  const cues = r.script.scenes[0].cues;
  const idx = ['title', 'p1', 'p2', 'p3'].map(id => sentenceNo(at(cues, id)));
  assert.equal(idx[0], 0, 'the title is on screen from the first sentence');
  assert.ok(idx[1] <= 1, 'the first panel is on screen by the second sentence');
  assert.deepEqual([...idx].sort((a, b) => a - b), idx, 'panels appear in the order of the card');
  assert.equal(new Set(idx.slice(1)).size, 3, 'no two panels land on the same sentence');
});

test('each panel is placed on the sentence that talks about it', () => {
  const r = repairScript({ title: 'T', scenes: [steps(NARRATION, [])] });
  const cues = r.script.scenes[0].cues;
  assert.equal(sentenceNo(at(cues, 'p3')), 5);   // "Finally you merge the duplicate records..."
  assert.equal(sentenceNo(at(cues, 'p2')), 4);   // "Then you agree the name..."
});

test('the highlight follows each panel as it appears', () => {
  const r = repairScript({ title: 'T', scenes: [steps(NARRATION, [])] });
  const cues = r.script.scenes[0].cues;
  for (const id of ['p1', 'p2', 'p3']) assert.equal(cues.find(c => c.focus === id)?.at, at(cues, id));
});

test('a repaired script is valid', () => {
  const r = repairScript({ title: 'T', scenes: [steps(NARRATION, [])] });
  assert.equal(validateScript(r.script).ok, true);
});

test('the detail strip waits for its card to appear', () => {
  const card = steps(NARRATION, []).card;
  const state = (reveal) => ({ r: () => reveal, focus: 'p1', t: 1, unit: 'U', step: 1, total: 3 });
  assert.ok(!renderCard(card, state(0)).includes('Find duplicate records'));
  assert.ok(renderCard(card, state(1)).includes('Find duplicate records'));
});

test("Lily's question wraps inside her bubble however long it is", () => {
  const line = 'Wait, what is this consideration thing again? Is it just money, or something else too?';
  const card = { type: 'story', data: { line, paper: { heading: 'Service Agreement', rows: [{ id: 'r1', color: 'green', text: 'Row', chip: 'Work' }] } } };
  const svg = renderCard(card, { r: () => 1, lilySpeak: 0, t: 1, unit: 'U', step: 1, total: 3 });
  const texts = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(m => m[1]);
  const wrapped = texts.filter(t => line.includes(t.trim()) && t.trim().length > 4);
  assert.ok(wrapped.length >= 2, 'long questions use more than one line');
  assert.ok(wrapped.every(t => t.length <= 36), 'no line is wider than the bubble');
});

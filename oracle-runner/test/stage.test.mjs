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
  assert.ok(wrapped.every(t => t.length <= 46), 'no line is wider than the bubble');
});

// ---- the fixed rule of the show: Soomy explains everything, Lily only asks, and only where her face is on screen ----
const story = (narration, lily) => ({
  id: 's2', narration, mood: 'curious', soomy: { pose: 'rest' }, cues: [], lily,
  card: { type: 'story', data: { line: lily?.say || 'Question?', paper: { heading: 'Service Agreement', rows: [{ id: 'r1', color: 'green', text: 'Row', chip: 'Work' }] } } },
});
const ASK = 'So what do I do when a client asks for a reminder before renewal?';

test('Lily cannot speak on a card that does not show her face', () => {
  const sc = steps(NARRATION, []);
  sc.lily = { face: 'concerned', say: ASK };
  assert.equal(validateScript({ title: 'T', scenes: [sc] }).ok, false);
  const r = repairScript({ title: 'T', scenes: [sc] });
  assert.equal(r.script.scenes[0].lily, null);
  assert.equal(validateScript(r.script).ok, true);
});

test('Lily can speak in a story scene', () => {
  const sc = story('A renewal date matters. Clients often ask for a reminder. You set the alert early. Then nobody is surprised.', { face: 'concerned', say: ASK, before: 'You set the alert' });
  assert.equal(validateScript({ title: 'T', scenes: [sc] }).ok, true);
});

test("Soomy never reads Lily's question aloud or announces it", () => {
  const sc = story(`A renewal date matters. Lily might ask: "${ASK}" You set the alert early. Lily asks a good question here. Then nobody is surprised.`, { face: 'concerned', say: ASK, before: 'You set the alert' });
  const r = repairScript({ title: 'T', scenes: [sc] });
  const out = r.script.scenes[0];
  assert.ok(!/lily/i.test(out.narration), 'no sentence announces Lily');
  assert.ok(!out.narration.includes('reminder before renewal'), 'her question is not repeated');
  assert.ok(out.narration.includes('You set the alert early.'));
  assert.equal(out.lily.before, 'You set the alert');
});

test("when the sentence Lily speaks before is removed, she speaks before the next one", () => {
  const sc = story(`A renewal date matters. Clients ask for reminders. Lily asks: "${ASK}" You set the alert early. Then nobody is surprised.`, { face: 'concerned', say: ASK, before: 'Lily asks' });
  const r = repairScript({ title: 'T', scenes: [sc] });
  const out = r.script.scenes[0];
  assert.ok(out.narration.toLowerCase().includes(out.lily.before.toLowerCase()), 'the before phrase is still in the narration');
});

test("the bubble shows all of Lily's words, even a long question", () => {
  const ask = "Soomy, why do we need so many internal checks for approval? Isn't it enough if both sides agree?";
  const sc = story('A renewal date matters. Soomy explains. Good question. You set the alert early. Then nobody is surprised.', { face: 'concerned', say: ask, before: 'Good question' });
  sc.card.data.line = 'Soomy, why do we need so many internal checks for approval? Isn\'t it enough if both';   // an older, trimmed copy
  const out = repairScript({ title: 'T', scenes: [sc] }).script.scenes[0];
  assert.equal(out.card.data.line, ask, 'the bubble text is what she says');
  const svg = renderCard(out.card, { r: () => 1, lilySpeak: 0, t: 1, unit: 'U', step: 1, total: 3 });
  const shown = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(m => m[1]).join(' ').replace(/&#39;|&apos;/g, "'");
  for (const w of ['sides', 'agree?']) assert.ok(shown.includes(w), `"${w}" is on screen`);
});

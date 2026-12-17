import test from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { forVoice, endsSentence } from '../src/stage/pronounce.mjs';
import { splitSentences } from '../src/stage/text.mjs';
import { planVoice } from '../src/stage/voice.mjs';

test('short forms are spoken as the full word: "Harbor Print Ltd" is read "Harbor Print Limited"', () => {
  const cases = [
    ['Harbor Print Ltd signs the order.', 'Harbor Print Limited signs the order.'],
    ['The supplier is Harbor Print Ltd.', 'The supplier is Harbor Print Limited.'],
    ['Acme Pvt. Ltd. and Beta Inc. agree.', 'Acme Private Limited and Beta Incorporated agree.'],
    ['Northwind Corp. buys from Bolt Co. each year.', 'Northwind Corporation buys from Bolt Company each year.'],
    ['Smith & Sons LLC pays 30% on time.', 'Smith and Sons L L C pays 30 percent on time.'],
    ['Mr. Rao and Dr. Iyer read the T&Cs, e.g. clause 4, i.e. payment, etc.', 'Mister Rao and Doctor Iyer read the terms and conditions, for example clause 4, that is payment, et cetera'],
    ['See clause No. 12 and the cost vs. benefit.', 'See clause number 12 and the cost versus benefit.'],
    ['Review the draft and/or the redline w/ the team.', 'Review the draft and or the redline with the team.'],
  ];
  for (const [from, to] of cases) assert.equal(forVoice(from).replace(/\.$/, ''), to.replace(/\.$/, ''), from);
});

test('nothing else is touched: ordinary words, acronyms and a sentence without short forms stay as written', () => {
  for (const t of ['A contract is a promise the law will enforce.', 'CLM and NDA are acronyms.', 'The price is 2,400 per quarter.', 'Income, coaching and ink are plain words.', 'Corporate Counsel reviews it.']) assert.equal(forVoice(t), t);
  assert.equal(forVoice(''), ''); assert.equal(forVoice(undefined), '');
});

test('a full stop after a short form does not end the sentence, so the voice does not stop in the middle of it', () => {
  assert.equal(endsSentence('Harbor Print Ltd.', ' is the supplier.'), false);
  assert.equal(endsSentence('Harbor Print Ltd.', ' The next clause follows.'), true, 'a capital letter next: here it really ends');
  assert.equal(endsSentence('Ask Dr.', ' Iyer.'), false);
  assert.equal(endsSentence('Pay it.', ' Then sign.'), true);
  const s = splitSentences('Harbor Print Ltd. is the supplier. Mr. Rao signs for it. The date is 1 March.');
  assert.deepEqual(s.map(x => x.text), ['Harbor Print Ltd. is the supplier.', 'Mr. Rao signs for it.', 'The date is 1 March.']);
  assert.ok(s.every(x => 'Harbor Print Ltd. is the supplier. Mr. Rao signs for it. The date is 1 March.'.slice(x.start, x.end) === x.text), 'ranges still point at the text');
});

test('the voice is given the full words, the captions and the card keep what is written, and the cache key follows what is spoken', () => {
  const sc = { id: 's1', narration: 'Harbor Print Ltd. is the supplier. It pays 30% early.', mood: 'warm', lily: { say: 'Does Harbor Print Ltd. pay late?' } };
  const p = planVoice({ scenes: [sc] }, mkdtempSync(join(tmpdir(), 'pr-')));
  const first = p.items.find(i => i.id === 's1__0');
  assert.equal(first.text, 'Harbor Print Ltd. is the supplier.', 'what is shown (captions) is unchanged');
  assert.equal(first.say, 'Harbor Print Limited is the supplier.');
  assert.equal(p.req.items.find(i => i.id === 's1__0').text, 'Harbor Print Limited is the supplier.', 'the request to the voice carries the spoken form');
  assert.match(p.req.items.find(i => i.id === 's1__1').text, /30 percent/);
  assert.match(p.req.items.find(i => i.id === 's1__lily').text, /Harbor Print Limited pay late/);
  const other = planVoice({ scenes: [{ ...sc, narration: 'Harbor Print Limited is the supplier. It pays 30% early.' }] }, mkdtempSync(join(tmpdir(), 'pr-')));
  assert.equal(other.items[0].key, first.key, 'written either way, it is spoken the same, so it is not spoken again');
});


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

test("a course's pronunciation list (X1) changes only what the voice says, whole words, longest first", async () => {
  const { withCourseWords, cleanCourseWords } = await import('../src/stage/pronounce.mjs');
  const { validateScript } = await import('../src/stage/schema.mjs');
  const { repairScript } = await import('../src/stage/repair.mjs');
  const list = [{ written: 'SAP', say: 'S A P' }, { written: 'SAP Ariba', say: 'sap a ree ba' }, { written: 'Icertis', say: 'eye sir tis' }];
  assert.equal(withCourseWords('Icertis and SAP Ariba, then SAP.', list), 'eye sir tis and sap a ree ba, then S A P.');
  assert.equal(withCourseWords('sapling and icertis', list), 'sapling and icertis');
  assert.equal(forVoice('Icertis Ltd signs.', list), 'eye sir tis Limited signs.');
  assert.equal(forVoice('Icertis Ltd signs.'), 'Icertis Limited signs.');
  assert.deepEqual(cleanCourseWords([{ written: 'A', say: 'ay' }, { written: 'A', say: 'x' }, { written: '', say: 'y' }, { written: 'B', say: '<b>' }, 'z']), [{ written: 'A', say: 'ay' }, { written: 'B', say: 'b' }]);
  assert.deepEqual(cleanCourseWords('nope'), []);

  const narration = 'Icertis keeps one record per supplier. First, you find duplicates in Icertis. Then you agree the name with the team. Finally you merge the records into one entry.';
  const fixed = repairScript({ title: 'T', scenes: [steps(narration, [])] }).script;
  const v = validateScript({ ...fixed, pronounce: list });
  assert.equal(v.ok, true, (v.errors || []).join('; '));
  assert.deepEqual(v.script.pronounce.map(e => e.written), ['SAP', 'SAP Ariba', 'Icertis'], 'the list is kept for the voice step');
  assert.equal(validateScript(fixed).script.pronounce, undefined, 'a script without a list has none');
  const plan = planVoice(v.script, mkdtempSync(join(tmpdir(), 'pr-')));
  assert.equal(plan.items[0].text, 'Icertis keeps one record per supplier.', 'captions keep the written word');
  assert.equal(plan.items[0].say, 'eye sir tis keeps one record per supplier.');
  const without = planVoice(fixed, mkdtempSync(join(tmpdir(), 'pr-')));
  assert.notEqual(without.items[0].key, plan.items[0].key, 'a new pronunciation is spoken again, not taken from the cache');
});

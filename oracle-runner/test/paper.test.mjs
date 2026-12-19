import test from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { Resvg } from '@resvg/resvg-js';
import { renderCard, shapeProblems, overflowsOfScene, itemIds } from '../src/stage/cards.mjs';
import { repairScript } from '../src/stage/repair.mjs';
import { textWidth, FONT_FILES } from '../src/stage/measure.mjs';
import { pageH, LETTER, greek, SERIF, contractPage } from '../src/stage/paper.mjs';
import { existsSync } from 'node:fs';

const onPage = (svg) => svg.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&');           // the words on the page, without the markup (defined terms are set in semibold)
const st = (focus = null) => ({ r: () => 1, focus, t: 1, unit: 'Unit 2', step: 3, total: 8, quiz: { think: 0 }, lilyFace: 'smile', pill: '' });
const contract = (over = {}) => ({ type: 'anatomy', data: {
  heading: 'Master Services Agreement', date: 'Effective 1 March 2026', signers: ['For the Customer', 'For the Supplier'],
  blocks: [
    { id: 'b1', color: 'amber', title: 'Parties', sub: 'Who is bound', chip: 'Who', no: '1', text: 'This Agreement is made between the Customer and the Supplier, each of which is a party to it.' },
    { id: 'b2', color: 'sky', title: 'Term', sub: 'How long it lasts', chip: 'When', no: '2', text: 'This Agreement starts on the Effective Date and continues for twelve months, then renews unless either party gives notice.', redline: { del: '30 days notice', ins: '60 days notice' } },
    { id: 'b3', color: 'green', title: 'Payment', sub: 'What is owed', chip: 'Money', no: '3', text: 'The Customer shall pay each invoice within thirty days of receiving it.' },
  ], ...over } });

test('the serif face is bundled and measured: a contract page is not set in the interface font', () => {
  assert.ok(FONT_FILES.filter(f => /SourceSerif4/.test(f)).every(existsSync), 'the three Source Serif files are in assets/fonts');
  const serif = textWidth('Service Agreement of the parties', 28, 600, SERIF), sans = textWidth('Service Agreement of the parties', 28, 600, 'Inter');
  assert.ok(serif > 0 && Math.abs(serif - sans) > 5, `the two faces measure differently (${serif} vs ${sans})`);
});

test('a contract card is a white letter-size page in serif, with numbered clauses, a signature block and a page number', () => {
  const svg = renderCard(contract(), st());
  assert.match(svg, /font-family="Source Serif 4"/);
  assert.ok(svg.includes(`width="620" height="${pageH(620)}"`), 'the page is 620 wide and as tall as a letter page');
  assert.ok(Math.abs(pageH(620) / 620 - LETTER) < 0.01);
  assert.match(svg, /fill="#FFFFFF" stroke="#CBC7BA"/, 'white paper with a hairline edge');
  for (const t of ['MASTER SERVICES AGREEMENT', '1.  Parties', '2.  Term', 'Page 1 of 1', 'For the Customer', 'For the Supplier']) assert.ok(svg.includes(t), t);
  assert.ok(onPage(svg).includes('This Agreement is made between'), 'the clause wording is drawn');
  assert.ok(!svg.includes('#0A255C" '), 'no navy title bar on the document');
});

test('every revealed clause gets a coloured tab on the page edge, and the focused clause is highlighted', () => {
  const plain = renderCard(contract(), st()), on = renderCard(contract(), st('b2'));
  assert.ok((on.match(/fill-opacity="0.34"/g) || []).length === 1, 'one highlighter band');
  assert.ok(!/fill-opacity="0.34"/.test(plain), 'none when nothing is being talked about');
  const reveal = renderCard(contract(), { ...st(), r: (id) => (id === 'b1' ? 1 : 0) });
  assert.ok(onPage(reveal).includes('This Agreement is made between') && !onPage(reveal).includes('shall pay each invoice'), 'clauses appear one by one');
});

test('a redline shows the old wording struck out and the new wording underlined', () => {
  const svg = renderCard(contract(), st());
  assert.ok(svg.includes('30 days notice') && svg.includes('60 days notice'));
  assert.ok(svg.includes('stroke="#B4233A"') && svg.includes('stroke="#0B7A4D"'), 'a red strike and a green underline');
});

test('the page fits: no text runs outside its box, for two, three or four clauses, with or without signers', () => {
  const base = contract().data.blocks;
  for (const [n, signers] of [[2, []], [2, ['A', 'B']], [3, ['A', 'B']], [4, []]]) {
    const blocks = Array.from({ length: n }, (_, i) => ({ ...base[i % 3], id: `b${i + 1}`, no: String(i + 1), ...(signers.length ? { redline: undefined } : {}) }));
    const o = overflowsOfScene({ card: contract({ blocks, signers }) });
    assert.deepEqual(o, [], `${n} clauses, ${signers.length} signers: ${JSON.stringify(o)}`);
  }
});

test('four clauses leave no room for a signature block: it is refused, and repair drops it', () => {
  const four = contract({ blocks: Array.from({ length: 4 }, (_, i) => ({ ...contract().data.blocks[0], id: `b${i + 1}` })) });
  assert.match(shapeProblems(four).join(), /no room for a signature block/);
  const r = repairScript({ title: 'T', scenes: [{ id: 's1', narration: 'Look at the parties and the term of this agreement now.', mood: 'warm', soomy: { pose: 'point' }, cues: [], card: four }] });
  assert.equal(r.script.scenes[0].card.data.signers, undefined);
  assert.deepEqual(shapeProblems(r.script.scenes[0].card), []);
});

test('an older script with lines and no clause wording still draws a page', () => {
  const svg = renderCard({ type: 'anatomy', data: { heading: 'Service Agreement', date: '2026', blocks: [
    { id: 'a', color: 'amber', title: 'Title and date', sub: 'Names the contract', lines: ['Names the contract', 'Says when it starts'] }, { id: 'b', color: 'sky', title: 'Parties', sub: 'Who signs', lines: ['The two sides'] }] } }, st('a'));
  assert.ok(svg.includes('Names the contract. Says when it starts.'));
  assert.deepEqual(itemIds({ type: 'anatomy', data: { blocks: [{ id: 'a' }, { id: 'b' }] } }), ['a', 'b']);
});

test('the card spec accepts clause wording, redlines and signers, and refuses what would be drawn wrongly', () => {
  assert.deepEqual(shapeProblems(contract({ signers: [] })), []);
  assert.match(shapeProblems(contract()).join(), /a redline has no room for a signature block/, 'a change and a signing do not fit one page');
  assert.match(shapeProblems(contract({ signers: [], parties: ['Only one'] })).join(), /parties.*two names/);
  assert.deepEqual(shapeProblems(contract({ signers: [], parties: ['Harbor Print Ltd', 'Northwind Foods'] })), []);
  const long = contract({ blocks: [{ ...contract().data.blocks[0], text: 'x'.repeat(141) }, { ...contract().data.blocks[1], redline: { del: 'a', ins: '' } }] });
  const p = shapeProblems(long).join('\n');
  assert.match(p, /clause text of 141 characters/);
  assert.match(p, /redline that needs "del" and "ins"/);
  assert.match(shapeProblems(contract({ signers: ['x'.repeat(27)] })).join(), /signer name is at most 26/);
  assert.match(shapeProblems(contract({ stamp: 'DRAFT' })).join(), /fields the screen cannot draw \(stamp\)/);
  assert.match(shapeProblems(contract({ blocks: [{ ...contract().data.blocks[0], colour: 'x' }, contract().data.blocks[1]] })).join(), /fields the screen cannot draw \(colour\)/);
});

test('repair cuts clause wording, redlines and signers to what the page holds', () => {
  const c = contract({ signers: ['A very long signer name that cannot fit on the line', 'B', 'C'], blocks: [
    { ...contract().data.blocks[0], text: 'word '.repeat(60) }, { ...contract().data.blocks[1], redline: { del: 'd'.repeat(80), ins: 'i'.repeat(80) } }] });
  const r = repairScript({ title: 'T', scenes: [{ id: 's1', narration: 'Look at the parties and the term of this agreement now.', mood: 'warm', soomy: { pose: 'point' }, cues: [], card: c }] });
  const d = r.script.scenes[0].card.data;
  assert.ok(d.blocks[0].text.length <= 140);
  assert.ok(d.blocks[1].redline.del.length <= 36 && d.blocks[1].redline.ins.length <= 36);
  assert.equal(d.signers, undefined, 'the signers are dropped: this page has a redline');
  const r2 = repairScript({ title: 'T', scenes: [{ id: 's1', narration: 'Look at the parties and the term of this agreement now.', mood: 'warm', soomy: { pose: 'point' }, cues: [], card: contract({ blocks: contract().data.blocks.map(b => ({ ...b, redline: undefined })), signers: ['A very long signer name that cannot fit on the line', 'B', 'C'], parties: ['Harbor Print Ltd Extra Long Company Name Here', 'Two'] }) }] });
  const d2 = r2.script.scenes[0].card.data;
  assert.equal(d2.signers.length, 2); assert.ok(d2.signers[0].length <= 26); assert.ok(d2.parties.every(x => x.length <= 26));
});

test('filler wording is whole sentences and carries no names or numbers', () => {
  const g = greek(0, 0, 500, 6, 20);
  assert.ok(g.svg.length > 100);
  const words = [...g.svg.matchAll(/>([^<]*)</g)].map(m => m[1]).join(' ');
  assert.ok(words.length > 100 && !/\d/.test(words), 'no digits in the words');
  assert.ok(!/[A-Z][a-z]+[A-Z]/.test(words), 'no company-style names');
});

test('the page really renders to a picture: dark serif text on white paper', () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1920" height="1080" viewBox="0 0 1920 1080">${renderCard(contract(), st('b1'))}</svg>`;
  const img = new Resvg(svg, { font: { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: 'Inter' } }).render();
  assert.equal(img.width, 1920);
  const px = img.pixels, at = (x, y) => { const i = (y * 1920 + x) * 4; return [px[i], px[i + 1], px[i + 2]]; };
  assert.deepEqual(at(300, 940), [255, 255, 255], 'a blank spot on the page is white paper');
  assert.ok(contractPage(contract().data, st(), { x: 146, y: 168, w: 620 }).anchors.b1.x > 700, 'the clause tab is on the right edge of the page');
});

test('a placeholder date line ("Start date", "Date") is dropped by repair, so the page shows no date rather than a label', () => {
  for (const date of ['Start date', 'Date', ' effective date ']) {
    const r = repairScript({ title: 'T', scenes: [{ id: 's1', narration: 'Look at the parties and the term of this agreement now.', mood: 'warm', soomy: { pose: 'point' }, cues: [], card: contract({ date }) }] });
    assert.equal(r.script.scenes[0].card.data.date, undefined, date);
  }
  const kept = repairScript({ title: 'T', scenes: [{ id: 's1', narration: 'Look at the parties and the term of this agreement now.', mood: 'warm', soomy: { pose: 'point' }, cues: [], card: contract({ date: '1 March 2026' }) }] });
  assert.equal(kept.script.scenes[0].card.data.date, '1 March 2026');
});

// The look of the lesson screens: the parts that make a screen easy to follow (where we are in a process, which item is being talked about,
// where the lesson stands) and the drawing faults that were fixed (a timeline flag over its own label, contract wording showing between rows).
import test from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { renderCard, placeMarkers } from '../src/stage/cards.mjs';
import { textWidth } from '../src/stage/measure.mjs';
import { GOLD, castScene } from '../src/stage/show.mjs';
import { validateScript } from '../src/stage/schema.mjs';
import { estimatedVoice, previewTimeline, screenSvg } from '../src/stage/preview.mjs';

const st = (focus = null, over = {}) => ({ r: () => 1, focus, t: 1, unit: 'Unit 2', step: 4, total: 10, quiz: { think: 0 }, lilyFace: 'smile', pill: '', ...over });
const stepsCard = (title = 'Borrowing a book') => ({ type: 'steps', data: { title,
  panels: [{ id: 'p1', name: 'Find', l1: 'Look for the book', l2: 'On the shelf', icon: 'target' }, { id: 'p2', name: 'Borrow', l1: 'Card is scanned', l2: 'The loan starts', icon: 'check' }, { id: 'p3', name: 'Return', l1: 'Bring it back', l2: 'Before the end date', icon: 'clock' }],
  details: { p3: { label: 'Return', h1: 'The book comes back', h2: 'before the end date', tip: 'Return it early if you are done', example: { label: 'Example', l1: 'You drop it at the desk', l2: 'and the loan is closed' } } } } });
const ticks = (svg) => (svg.match(/<circle [^>]*r="17" fill="#34D399"\/>/g) || []).length;

test('steps: explained steps get a tick, the current one is lit, the ones still to come step back', () => {
  const now = renderCard(stepsCard(), st('p3'));
  assert.equal(ticks(now), 2, 'steps 1 and 2 are done');
  assert.ok(now.includes('STEP 3') && now.includes('3 STEPS'), 'each panel and the heading say what they are');
  const mid = renderCard(stepsCard(), st('p2'));
  assert.equal(ticks(mid), 1);
  assert.equal((mid.match(/<g[^>]* opacity="0.6">/g) || []).length, 1, 'the step still to come is dimmed');
  const none = renderCard(stepsCard(), st(null));
  assert.equal(ticks(none), 0, 'nothing is ticked before Soomy starts on the steps');
  assert.ok(!/<g[^>]* opacity="0.6">/.test(none), 'and nothing is dimmed');
});

test('steps: arrows join the steps of a process, but a recap is a list of points without arrows', () => {
  const arrow = /<path d="M[\d.]+ 451 l9 9 l-9 9"/g;
  assert.equal((renderCard(stepsCard(), st()).match(arrow) || []).length, 2, 'one arrow between each pair of steps');
  const recap = renderCard(stepsCard('What to remember'), st('p1'));
  assert.equal((recap.match(arrow) || []).length, 0);
  assert.ok(recap.includes('POINT 1') && recap.includes('3 KEY POINTS') && !recap.includes('STEP 1'));
});

test('the progress bar has one segment per scene and says where the lesson stands', () => {
  const svg = renderCard(stepsCard(), st(null, { step: 4, total: 10 }));
  assert.ok(svg.includes('>04 / 10<'), 'the count');
  assert.equal((svg.match(/<rect x="[\d.]+" y="10(27|30)" width="[\d.]+" height="(6|12)"/g) || []).length, 10, 'ten segments');
  const long = renderCard(stepsCard(), st(null, { step: 30, total: 60 }));
  assert.ok(!long.includes('/ 60<'), 'a very long lesson keeps the single bar');
});

test('timeline: a flag is drawn beside its label, never over it', () => {
  const card = { type: 'timeline', data: { title: 'One loan', markers: [{ id: 'm1', x: 0.95, label: 'Due back', date: 'Day 21', flag: true, color: 'rose' }] } };
  const svg = renderCard(card, st());
  const flag = svg.match(/<path d="M[\d.]+ [\d.]+ h16 l-5 7 l5 7 h-16z"/)[0], fx = Number(flag.match(/M([\d.]+)/)[1]);
  const label = svg.match(/<text x="([\d.]+)" y="[\d.]+" [^>]*>Due back</), lx = Number(label[1]);
  assert.ok(lx >= fx + 17 + 6, `the label starts after the flag (${lx} vs ${fx + 17})`);
});

test('timeline: label cards never overlap, even when moments sit close together, and stay on the screen', () => {
  const words = ['Contract signed', 'Notice window opens', 'Reminder sent', 'Renewal decision', 'Auto renewal date'];
  const ms = [0, 0.08, 0.16, 0.24, 1].map((x, i) => ({ m: { label: words[i] }, x: 160 + x * 1600, w: Math.round(textWidth(words[i], 26, 700) + 48) }));
  placeMarkers(ms);
  for (const row of ['above', 'below']) {
    const r = ms.filter(o => o.row === row).sort((a, b) => a.left - b.left);
    for (let i = 1; i < r.length; i++) assert.ok(r[i].left >= r[i - 1].left + r[i - 1].w, `${r[i].m.label} overlaps ${r[i - 1].m.label}`);
  }
  for (const o of ms) assert.ok(o.left >= 96 && o.left + o.w <= 1824, `${o.m.label} is on the screen`);
  const pref = placeMarkers([{ m: { label: 'A', below: true }, x: 900, w: 200 }]);
  assert.equal(pref[0].row, 'below', 'a marker the script puts below stays below when there is room');
});

test('story: the faint contract wording only fills the free space, in whole lines, never between or under the rows', () => {
  const svg = renderCard({ type: 'story', data: { line: 'Can I keep the book if I like it?', paper: { heading: 'Library rules', date: '1 March 2026', rows: [
    { id: 'r1', text: 'The library owns the book', chip: 'Owner', color: 'green' }, { id: 'r2', text: 'You return it by the end date', chip: 'Rule', color: 'blue' }] } } }, st());
  const rows = [...svg.matchAll(/<rect x="938" y="([\d.]+)" width="806" height="([\d.]+)" rx="5"/g)].map(m => [Number(m[1]), Number(m[1]) + Number(m[2])]);
  const filler = [...svg.matchAll(/<text x="950" y="([\d.]+)" font-family="Source Serif 4" font-size="19"/g)].map(m => Number(m[1]));
  assert.equal(rows.length, 2);
  assert.ok(filler.length >= 2, 'the page still looks like a page');
  for (const y of filler) {
    assert.ok(y <= 962, `line at ${y} is whole above the screen edge`);
    for (const [a, b] of rows) assert.ok(y - 19 > b || y + 6 < a, `line at ${y} is clear of the row ${a}-${b}`);
  }
});

test('anatomy: the clause being talked about is lit and the other callouts dim', () => {
  const card = { type: 'anatomy', data: { heading: 'Membership', blocks: [{ id: 'b1', title: 'Member', sub: 'Who it is for', no: '1' }, { id: 'b2', title: 'Expiry', sub: 'Last day', no: '2' }] } };
  assert.equal((renderCard(card, st('b2')).match(/<g opacity="0.55"/g) || []).length, 1);
  assert.ok(!renderCard(card, st(null)).includes('<g opacity="0.55"'));
});

test('a screen with no card shows the lesson title, and the define card sizes its boxes to their words', () => {
  assert.ok(renderCard({ type: 'idle', data: {} }, st(null, { title: 'How a loan works' })).includes('How a loan works'));
  const short = renderCard({ type: 'define', data: { term: 'Loan', meaning: 'Use it, then give it back.', why: 'Both sides know the end.' } }, st());
  const long = renderCard({ type: 'define', data: { term: 'Loan', meaning: 'Use it, then give it back.', why: 'Both sides always know who owns the thing, when it comes back and what happens if it is late.' } }, st());
  const h = (svg) => Number(svg.match(/<rect x="1010" y="[\d.]+" width="814" height="([\d.]+)"/)[1]);
  assert.ok(h(long) > h(short), 'a longer reason gets a taller box');
});

test('preview: every worked example draws without the voice, the AI or Modal', () => {
  const pick = (k) => ({ ...GOLD[k], id: k });
  const raw = { title: 'How a loan works', unit: 'Unit 1', scenes: [pick('hook'), castScene('cast'), pick('define'), pick('steps'), pick('anatomy'), pick('timeline'), pick('story'), pick('recap')] };
  const v = validateScript(raw);
  assert.equal(v.ok, true, JSON.stringify(v.errors));
  const voice = estimatedVoice(v.script);
  assert.ok(voice.scenes.steps.sentences.every(s => s.dur > 0));
  const tl = previewTimeline(v.script);
  assert.equal(tl.scenes.length, 8);
  for (const sc of tl.scenes) {
    const svg = screenSvg(tl, sc, sc.end - 0.1);
    assert.ok(svg.startsWith('<svg') && svg.length > 2000, sc.id);
  }
});

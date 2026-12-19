// The layout check (layout.mjs) and the faults it was written for, from the review of lesson 1: a stamp too small for its words, a sticky note
// over the definition, arrows pointing at nothing, a photo subject lost in its frame, cards cut by the screen edge, scene ids on the board.
import test from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { checkLayout, layoutOfScene, layoutReport, formatLayout, INDOO_ZONE } from '../src/stage/layout.mjs';
import { collectLayout, noteBox, noteText, noteArrow, notePhoto } from '../src/stage/measure.mjs';
import { placeSubject } from '../src/stage/photo.mjs';
import { partTitles } from '../src/stage/timeline.mjs';
import { auditScript } from '../src/stage/audit.mjs';
import { GOLD, castScene } from '../src/stage/show.mjs';

// a drawing made of noted things, in drawing order
const draw = (...parts) => collectLayout(() => parts.map(p => p()).join(''));
const rules = (L, ids) => checkLayout(L, ids).map(p => p.rule);

test('each rule catches its fault and names it', () => {
  // a stamp too small for its words
  assert.ok(rules(draw(() => noteBox('stamp', 100, 100, 120, 40), () => noteText(110, 130, 'YOUR INSTRUCTOR', 24, 800, { ls: 2 }))).includes('text-outside-box'));
  // a note drawn over the definition
  assert.ok(rules(draw(() => noteBox('page', 100, 100, 800, 700), () => noteText(140, 400, 'Each side that enters into a contract', 40), () => noteBox('note', 300, 360, 500, 200))).includes('text-covered'));
  // two texts on top of each other
  assert.ok(rules(draw(() => noteText(200, 300, 'First line', 40), () => noteText(220, 310, 'Second line', 40))).includes('text-overlap'));
  // too close to the edge, and off the screen
  assert.ok(rules(draw(() => noteText(10, 300, 'Edge', 30))).includes('safe-area'));
  assert.ok(rules(draw(() => noteBox('card', 1500, 400, 500, 200))).includes('card-cut'));
  // where Indoo stands
  assert.ok(rules(draw(() => noteText(INDOO_ZONE.x + 10, INDOO_ZONE.y + 40, 'Hidden', 30))).includes('behind-character'));
  // an arrow from nothing, and one that lands on a text
  assert.ok(rules(draw(() => { noteArrow(900, 500, 300, 520); return noteBox('card', 100, 450, 200, 150); })).includes('loose-arrow'));
  assert.ok(rules(draw(() => noteBox('card', 100, 450, 200, 150), () => noteBox('note', 600, 450, 400, 150), () => noteText(620, 520, 'For example', 30), () => { noteArrow(300, 500, 640, 510); return ''; })).includes('loose-arrow'));
  // an id shown to the student, and a label with nothing on it
  assert.ok(rules(draw(() => noteText(200, 300, 's9-talk', 22)), ['s9-talk']).includes('internal-id'));
  assert.ok(rules(draw(() => noteBox('chip', 200, 300, 120, 40))).includes('empty-label'));
  // a photo whose subject sits in a corner
  assert.ok(rules(draw(() => { notePhoto({ x: 100, y: 100, w: 400, h: 400 }, { x: 110, y: 110, w: 100, h: 90 }); return ''; })).includes('photo-off-center'));
  // a clean drawing passes
  assert.deepEqual(rules(draw(() => noteBox('card', 100, 100, 600, 300), () => noteText(140, 200, 'Inside its card', 40), () => noteBox('card', 900, 100, 600, 300), () => { noteArrow(700, 250, 900, 250); return ''; })), []);
});

test('a photo is framed on its subject: centred, about 70 percent of the frame, never cut', () => {
  // the person and the document sit small in the top left of the picture
  const p = placeSubject({ x: 0.08, y: 0.1, w: 0.4, h: 0.3 }, 0, 0, 400);
  const S = p.subject, cx = S.x + S.w / 2, cy = S.y + S.h / 2;
  assert.ok(Math.abs(cx - 200) < 1 && Math.abs(cy - 200) < 1, 'centred');
  assert.ok(Math.abs(Math.max(S.w, S.h) - 280) < 1, 'fills 70 percent');
  // a picture that is a whole scene keeps a small margin, so a head at its top edge is not cut
  const q = placeSubject({ x: 0, y: 0, w: 1, h: 1 }, 0, 0, 400);
  assert.ok(q.subject.y >= 0 && q.subject.y + q.subject.h <= 400 && q.side <= 400);
});

test('the parts of a lesson have real, distinct names: never a scene id, never "Quick check" twice', () => {
  const t = partTitles([
    { id: 's1', card: { type: 'hook', data: { title1: 'Everyday', title2: 'Contracts' } } },
    { id: 's3', card: { type: 'define', data: { term: 'Contract' } } },
    { id: 's5', card: { type: 'story', data: { line: 'Who are the parties in my phone plan?' } } },
    { id: 's6', card: { type: 'steps', data: { title: 'The give-and-get rule' } } },
    { id: 's7', card: { type: 'quiz' } },
    { id: 's9-talk', narration: 'Think about your week. Which of these did you agree to?' },
    { id: 's10', card: { type: 'steps', data: { title: 'Everyday contract examples' } } },
    { id: 's11', card: { type: 'quiz' } },
    { id: 's13-talk', narration: 'So that is the idea.' },
    { id: 's14', card: { type: 'steps', data: { title: 'What to remember' } } },
  ]);
  assert.equal(new Set(t).size, t.length, `distinct: ${t.join(' | ')}`);
  assert.ok(t.every(x => !/s\d+[-_]/.test(x)), 'no ids');
  assert.equal(t[1], 'Key term: Contract');
  assert.equal(t[2], 'Lily asks: Who are the parties in my phone plan?');
  assert.equal(t[4], 'Quick check: The give-and-get rule');
  assert.equal(t[7], 'Quick check: Everyday contract examples');
  assert.equal(t[5], 'Your turn');
});

const defineScene = (data) => ({ id: 's3-define', card: { type: 'define', data: { term: 'Contract', meaning: 'A promise between two or more parties that both agree to and that the law can enforce.', example: { label: 'For example', l1: 'Buying a coffee at a cafe.', l2: 'Both sides agree to the trade.' }, why: 'It keeps your agreements clear and reliable.', ...data } } });

test('the definition page: the note never covers the definition, the mistake and the question fit, no arrow points at nothing', () => {
  assert.deepEqual(layoutOfScene(defineScene({})), []);
  assert.deepEqual(layoutOfScene(defineScene({ mistake: { label: 'A common mistake', text: 'Thinking a contract must be a long paper document signed by a lawyer.' }, think: 'What turns an everyday promise into a contract?' })), []);
  assert.deepEqual(layoutOfScene(defineScene({ meaning: 'A promise between two or more parties that both agree to, that each gives something for, and that the law will enforce if broken.', why: 'It tells everyone what was promised, by whom, and what happens if a promise is not kept.' })), []);
});

test('every worked example of every card passes the layout check', () => {
  const scenes = [{ ...GOLD.hook, id: 'hook' }, castScene('cast'), ...['define', 'steps', 'anatomy', 'timeline', 'story'].filter(k => GOLD[k]).map(k => ({ ...GOLD[k], id: k }))];
  const r = layoutReport(scenes);
  assert.deepEqual(r.map(formatLayout), []);
});

test('the script check sends back the one scene that breaks a layout rule, and says which scene and which rule', () => {
  const good = { ...GOLD.steps, id: 'steps' };
  const bad = { ...GOLD.define, id: 's4-define', card: { ...GOLD.define.card, data: { ...GOLD.define.card.data, term: 's4-define' } } };
  const { problems } = auditScript({ title: 'T', scenes: [{ ...GOLD.hook, id: 'hook' }, good, bad] });
  const layout = problems.filter(p => /layout rule/.test(p));
  assert.ok(layout.length >= 1 && layout.every(p => p.startsWith('scene 3 (s4-define)')), layout.join('\n'));
  assert.ok(layout.some(p => /\(internal-id\)/.test(p)));
});

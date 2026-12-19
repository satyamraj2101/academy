import test from 'node:test';
import './_allow-paid.mjs';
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

// ---- one voice, a fixed opening, and a screen that matches the narration ----
import { auditScript, keyTerms } from '../src/stage/audit.mjs';
import { buildTimeline } from '../src/stage/timeline.mjs';

const hookScene = (narration) => ({
  id: 's1', narration, mood: 'warm', soomy: { pose: 'wave' }, cues: [], camera: 'room>teach',
  card: { type: 'hook', data: { title1: 'What is', title2: 'CLM?', subtitle: 'Contract Lifecycle Management', learn: ['What CLM is', 'Why it matters'], paper: { heading: 'Service Agreement' }, chip: { label: 'Everyday', title: 'Phone plan', line: '12 months' } } },
});

test('the opening: Soomy greets and welcomes the student in the first sentence, even if the AI put it at the end', () => {
  const sc = hookScene('Hello, future expert! Have you signed a contract? It is a written promise. This is CLM. Welcome to SpotCLM Academy!');
  const out = repairScript({ title: 'T', scenes: [sc] }).script.scenes[0];
  assert.match(out.narration.split(/(?<=[.!?])\s+/)[0], /Soomy.*welcome to SpotCLM Academy/i);
  assert.equal((out.narration.match(/welcome to SpotCLM Academy/gi) || []).length, 1, 'the welcome is not repeated at the end');
  assert.ok(!/future expert/.test(out.narration), 'the old greeting is not said twice');
});

test('the welcome banner is up during the greeting and the topic title follows', () => {
  const out = repairScript({ title: 'T', scenes: [hookScene('Hello, I\'m Soomy, and welcome to SpotCLM Academy. Today we learn what CLM is. A contract is a written promise.')] }).script.scenes[0];
  const first = (id) => out.cues.find(c => c.item === id)?.at;
  assert.ok(out.narration.startsWith(first('welcome')), 'welcome banner on the greeting');
  assert.ok(!out.narration.startsWith(first('title')), 'the title waits until the greeting is done');
});

test('a hook card shows the welcome banner', () => {
  const svg = renderCard(hookScene('x').card, { r: () => 1, t: 1, unit: 'U', step: 1, total: 3 });
  assert.ok(svg.includes('Academy') && svg.includes("I'm Soomy"), 'the word Academy and who is speaking (the full welcome is the opening screen)');
});

test('audit: a term Soomy says must be on that scene\'s screen', () => {
  const bad = steps('Contract Lifecycle Management, or CLM, is managing contracts. Identify the duplicates. Agree the name. Merge the records.', []);
  const r = auditScript({ title: 'T', scenes: [hookScene('Hello, I\'m Soomy, and welcome to SpotCLM Academy. Let us begin.'), bad] });
  assert.ok(r.problems.some(p => /says "CLM" but nothing on that scene's screen/.test(p)));
  const good = steps('CLM is managing contracts. Identify the duplicates. Agree the name. Merge the records.', []);
  good.card.data.title = 'CLM: keeping records clean';
  assert.ok(!auditScript({ title: 'T', scenes: [hookScene('Hello, I\'m Soomy, and welcome to SpotCLM Academy. Let us begin.'), good] }).problems.some(p => /CLM/.test(p)));
});

test('audit: "CLM" is not found inside "SpotCLM", and the opening must be first', () => {
  const noClm = hookScene('This is CLM. Welcome to SpotCLM Academy!');
  noClm.card.data = { title1: 'What is a', title2: 'contract?', subtitle: 'A written promise', learn: ['One', 'Two'] };
  const r = auditScript({ title: 'T', scenes: [noClm] });
  assert.ok(r.problems.some(p => /FIRST sentence/.test(p)));
  assert.ok(r.problems.some(p => /says "CLM"/.test(p)), 'the banner says SpotCLM Academy, which is not CLM');
});

test('audit: every part the card shows is talked about', () => {
  const sc = steps('Imagine looking for every contract with one supplier. Keeping party records clean makes it easy. First you identify duplicates or errors. Then you merge the records.', []);
  const r = auditScript({ title: 'T', scenes: [hookScene('Hello, I\'m Soomy, and welcome to SpotCLM Academy. Let us begin.'), sc] });
  assert.ok(r.problems.some(p => /"Agree name" but Soomy never says it with those words/.test(p)));
});

test('audit: bold exclamations are not key terms', () => {
  assert.deepEqual(keyTerms('You did **Great job!** and learned **Merge** today.'), ['Merge']);
});

test("older voice data that has no recording of Lily's question: it is shown silently and Soomy pauses while it is read", () => {
  const scene = story('A renewal date matters. Good question. You set the alert early. Then nobody is surprised.', { face: 'concerned', say: ASK, before: 'Good question' });
  const sent = (text, dur) => ({ text, file: `/x/${text}.wav`, dur, rate: 24000 });
  const voice = { engine: 'chatterbox', scenes: { s2: { sentences: ['A renewal date matters.', 'Good question.', 'You set the alert early.', 'Then nobody is surprised.'].map(t => sent(t, 2)),
    lily: { text: ASK, file: null, dur: 5, rate: 0, silent: true } } } };
  const tl = buildTimeline({ title: 'T', unit: 'U', scenes: [{ ...scene, pause: 0.5, camera: 'teach' }] }, voice);
  assert.ok(tl.audio.every(a => a.who !== 'lily'), 'nothing of Lily is in the sound');
  const ls = tl.scenes[0].lilySay;
  assert.equal(ls.silent, true);
  const soomyDuring = tl.audio.filter(a => a.start < ls.t1 && a.start + a.dur > ls.t0);
  assert.equal(soomyDuring.length, 0, 'Soomy is quiet while her question is on screen');
});

// ---- last-resort patches and the opening title ----
import { patchMismatches } from '../src/stage/repair.mjs';

test('audit: the opening title must not repeat the welcome', () => {
  const sc = hookScene("Hello, I'm Soomy, and welcome to SpotCLM Academy. Today we learn CLM.");
  sc.card.data.title1 = 'Welcome to'; sc.card.data.title2 = 'SpotCLM Academy';
  assert.ok(auditScript({ title: 'T', scenes: [sc] }).problems.some(p => /repeats the welcome/.test(p)));
  sc.card.data.title1 = 'What is'; sc.card.data.title2 = 'CLM?';
  assert.ok(!auditScript({ title: 'T', scenes: [sc] }).problems.some(p => /repeats the welcome/.test(p)));
});

test('last resort: a welcome-repeating title is replaced and a panel Soomy never names is taken off; nothing is written into titles', () => {
  const hook = hookScene("Hello, I'm Soomy, and welcome to SpotCLM Academy. Let us begin.");
  hook.card.data.title1 = 'Welcome to'; hook.card.data.title2 = 'SpotCLM Academy';
  const plan = steps('Imagine looking for every contract with one supplier. Keeping party records clean makes it easy. First you identify duplicates or errors. Then you merge the records.', []);
  const out = patchMismatches({ title: 'T', scenes: [hook, plan] });
  assert.equal(out.script.scenes[0].card.data.title2, 'lesson');
  assert.deepEqual(out.script.scenes[1].card.data.panels.map(p => p.name), ['Identify', 'Merge'], '"Agree name" was never named, so it is off the card');
  assert.equal(out.script.scenes[1].card.data.title, 'Keeping records clean', 'titles are never rewritten');
  assert.equal(out.notes.length, 2, 'every change is reported');
});

// ---- the show: first lesson cast, spelling, cut text, define card ----
import { findCuts } from '../src/stage/repair.mjs';
import { misspelled, spellProblems } from '../src/stage/spell.mjs';

test('audit: the first lesson of a course must have the cast scene; later lessons do not', () => {
  const sc = [hookScene("Hello, I'm Soomy, and welcome to SpotCLM Academy. Let us begin.")];
  assert.ok(auditScript({ title: 'T', scenes: sc }, { firstLesson: true }).problems.some(p => /cast/.test(p)));
  assert.ok(!auditScript({ title: 'T', scenes: sc }, { firstLesson: false }).problems.some(p => /cast/.test(p)));
  sc.push({ id: 's2', narration: 'x', card: { type: 'cast', data: { title: 'Meet', people: [] } } });
  assert.ok(!auditScript({ title: 'T', scenes: sc }, { firstLesson: true }).problems.some(p => /cast/.test(p)));
});

test('audit: the welcome card needs a learn list', () => {
  const sc = hookScene("Hello, I'm Soomy, and welcome to SpotCLM Academy. Let us begin.");
  sc.card.data.learn = [];
  assert.ok(auditScript({ title: 'T', scenes: [sc] }).problems.some(p => /learn/.test(p)));
});

test('spelling: misspelled and cut-off words are found, names and lesson words are not', () => {
  assert.deepEqual(misspelled('Welcome to SpotCLM Academ. Contrct renewl.'), ['Academ', 'Contrct', 'renewl']);
  assert.deepEqual(misspelled("Soomy, Indoo and Lily explain the counterparty's amendment to CLM users."), []);
  assert.deepEqual(misspelled('The novation clause', new Set(['novation'])), []);
  const sc = hookScene("Hello, I'm Soomy, and welcome to SpotCLM Academy. Let us begin.");
  sc.card.data.title2 = 'Academ';
  assert.ok(spellProblems({ title: 'T', scenes: [sc] }).some(p => /"Academ"/.test(p)));
});

test('texts that would be cut are reported before they are cut', () => {
  const sc = hookScene("Hello, I'm Soomy, and welcome to SpotCLM Academy. Let us begin.");
  sc.card.data.title2 = 'SpotCLM Academy';
  const cuts = findCuts({ title: 'T', scenes: [sc] });
  assert.ok(cuts.some(c => /SpotCLM Academy/.test(c) && /too long/.test(c)));
  assert.deepEqual(findCuts({ title: 'T', scenes: [hookScene("Hello, I'm Soomy, and welcome to SpotCLM Academy. Let us begin.")] }), []);
});

test('the define and cast cards draw their text', () => {
  const def = { type: 'define', data: { term: 'CLM', full: 'Contract Lifecycle Management', meaning: 'Managing a contract from first request to its end.', example: { label: 'EXAMPLE', l1: 'A phone plan renews.', l2: 'CLM reminds you.' }, why: 'Missed dates cost money.' } };
  const svg = renderCard(def, { r: () => 1, t: 1, unit: 'U', step: 1, total: 3 });
  for (const w of ['CLM', 'Contract Lifecycle Management', 'A phone plan renews.', 'Missed dates cost money.']) assert.ok(svg.includes(w), w);
  const cast = { type: 'cast', data: { title: 'Meet your classroom', people: [{ id: 'soomy', name: 'Soomy', role: 'Instructor', help: 'Explains.' }, { id: 'indoo', name: 'Indoo', role: 'Helper', help: 'Hints.' }, { id: 'lily', name: 'Lily', role: 'Analyst', help: 'Asks.' }] } };
  const c = renderCard(cast, { r: () => 1, t: 1, unit: 'U', step: 1, total: 3, sprites: { rest: 'data:x', indoo: 'data:y' } });
  for (const w of ['Soomy', 'Indoo', 'Lily', 'Meet your classroom']) assert.ok(c.includes(w), w);
});


// ---- the owner's engine requirements: neutral questions, camera focus, no empty slots, no stray prefixes ----
import { FOCUS } from '../src/stage/schema.mjs';

test('a question scene says only "Quiz time!" and holds; the question lives in the checkpoint data, never in the audio, captions or frames', () => {
  const raw = { title: 'T', unit: 'U', scenes: [
    hookScene("Hello, I'm Soomy, and welcome to SpotCLM Academy. Let us begin."),
    { id: 'q1', mood: 'curious', soomy: { pose: 'rest' }, quiz: { question: 'Which of these defines CLM?', options: ['A law course', 'Managing a contract from start to end', 'A court'], answer: 1, explanation: 'CLM covers the whole life of a contract.' } },
  ] };
  const v = validateScript(raw); assert.equal(v.ok, true, JSON.stringify(v.errors));
  const q = v.script.scenes[1];
  assert.equal(q.narration, 'Quiz time!');
  assert.deepEqual(q.card, { type: 'quiz', data: {} });
  const sent = (text) => ({ text, file: `/x/${text}.wav`, dur: 1.2, rate: 24000 });
  const voice = { engine: 'chatterbox', scenes: { s1: { sentences: ["Hello, I'm Soomy, and welcome to SpotCLM Academy.", 'Let us begin.'].map(sent) }, q1: { sentences: [sent('Quiz time!')] } } };
  const tl = buildTimeline(v.script, voice);
  const cp = tl.checkpoints[0];
  assert.equal(cp.question, 'Which of these defines CLM?');
  assert.ok(cp.revealAt > cp.pauseAt, 'the silent hold sits between pauseAt and revealAt');
  const all = JSON.stringify([tl.captions, tl.audio.map(a => a.file)]);
  assert.ok(!/defines CLM|A law course|whole life/.test(all), 'no question, option or explanation in captions or audio');
  assert.ok(tl.audio.filter(a => a.start > cp.pauseAt).length === 0, 'nothing is spoken after the hold in this scene');
  const svg = renderCard(q.card, { r: () => 1, quiz: { think: 0.5 }, t: 1, unit: 'U', step: 2, total: 2 });
  assert.ok(svg.includes('Quiz time') && !/defines CLM|A law course/.test(svg), 'the frame says Quiz time and nothing else');
});

test('focus picks the camera: screen zooms in, soomy and indoo zoom out; a bad value is rejected', () => {
  const mk = (focus) => ({ title: 'T', unit: 'U', scenes: [hookScene("Hello, I'm Soomy, and welcome to SpotCLM Academy. Let us begin."), { ...steps(NARRATION, []), id: 's2', focus }] });
  assert.equal(validateScript(mk('screen')).script.scenes[1].camera, 'teach');
  assert.equal(validateScript(mk('soomy')).script.scenes[1].camera, 'room');
  assert.equal(validateScript(mk('indoo')).script.scenes[1].camera, 'room');
  assert.equal(validateScript(mk(undefined)).script.scenes[1].camera, 'teach');
  assert.equal(validateScript(mk('moon')).ok, false);
  assert.deepEqual(FOCUS, ['screen', 'soomy', 'indoo']);
});

test('audit: a stray prefix in a card title is an error', () => {
  const sc = steps(NARRATION, []); sc.card.data.title = 'CLM · Keeping records clean';
  assert.ok(auditScript({ title: 'T', scenes: [sc] }).problems.some(p => /stray prefix/.test(p)));
  sc.card.data.title = 'Keeping records clean';
  assert.ok(!auditScript({ title: 'T', scenes: [sc] }).problems.some(p => /stray prefix/.test(p)));
});

test('audit: the timeline markers Soomy never names are an error', () => {
  const sc = { id: 's3', narration: 'The course has four parts. Part A builds foundations.', mood: 'warm', soomy: { pose: 'point' }, cues: [],
    card: { type: 'timeline', data: { title: 'The course plan', markers: [{ id: 'm1', x: 0.2, label: 'Foundations' }, { id: 'm2', x: 0.6, label: 'Deliver projects' }] } } };
  assert.ok(auditScript({ title: 'T', scenes: [sc] }).problems.some(p => /"Deliver projects" but Soomy never talks about it/.test(p)));
});

test('no empty slots: a card draws nothing for an item before it appears, and its first item appears at once', () => {
  const card = steps(NARRATION, []).card;
  const svg = renderCard(card, { r: () => 0, focus: null, t: 0, unit: 'U', step: 1, total: 3 });
  assert.ok(!svg.includes('stroke-dasharray="10 12"'), 'no dashed empty slots');
  const sc = { ...steps(NARRATION, []), id: 's2' };
  const rep = repairScript({ title: 'T', scenes: [sc] }).script.scenes[0];
  const sent = (text) => ({ text, file: `/x/${text}.wav`, dur: 3, rate: 24000 });
  const sentences = NARRATION.split(/(?<=[.!?])\s+/);
  const tl = buildTimeline({ title: 'T', unit: 'U', scenes: [{ ...rep, camera: 'teach', pause: 0.5 }] }, { engine: 'chatterbox', scenes: { s2: { sentences: sentences.map(sent) } } });
  const sc0 = tl.scenes[0];
  assert.ok(sc0.reveals.p1 <= sc0.narrStart + 0.5 + 1e-6, 'the first panel is on screen right away');
  assert.ok(sc0.reveals.p3 > sc0.reveals.p1, 'the others still follow Soomy');
});

test('audit: sales language is an error', () => {
  const sc = steps('Sign up for a special offer. Identify the duplicates. Agree the name. Merge the records.', []);
  assert.ok(auditScript({ title: 'T', scenes: [sc] }).problems.some(p => /sales or promotion/.test(p)));
  assert.ok(!auditScript({ title: 'T', scenes: [steps(NARRATION, [])] }).problems.some(p => /sales or promotion/.test(p)));
});

test('last resort: removing an unnamed panel also removes its cues, and a missing acronym is handled', () => {
  const sc = steps('Imagine a supplier. Records matter. First you identify duplicates. Then you merge them. CLM helps with that.', [{ item: 'p2', at: 'Then you merge' }, { focus: 'p2', at: 'Then you merge' }, { item: 'p3', at: 'xx' }]);
  sc.cues = [{ item: 'p1', at: 'First you identify' }, { item: 'p2', at: 'Agree the spelling' }, { item: 'p3', at: 'Then you merge' }];
  const hook = hookScene("Hello, I'm Soomy, and welcome to SpotCLM Academy. Let us begin.");
  const out = patchMismatches({ title: 'T', scenes: [hook, sc] }).script.scenes[1];
  assert.deepEqual(out.card.data.panels.map(p => p.id), ['p1', 'p3']);
  assert.ok(!out.cues.some(c => c.item === 'p2'), 'the cue of the removed panel is gone');
  assert.ok(/contract lifecycle management/.test(out.narration) && !/\bCLM\b/.test(out.narration), 'CLM is said in full when the card does not show it');
  const h = hookScene("Hello, I'm Soomy, and welcome to SpotCLM Academy. A CLM career starts here.");
  h.card.data = { title1: 'Your first', title2: 'lesson', learn: ['One', 'Two'] };
  assert.equal(patchMismatches({ title: 'T', scenes: [h] }).script.scenes[0].card.data.subtitle, 'Your CLM lesson');
});

// ---- text that fits, items that are never dropped, narration that matches the screen ----
import { shapeProblems, overflowsOfScene } from '../src/stage/cards.mjs';
import { textWidth, fitLine } from '../src/stage/measure.mjs';

test('text is measured with the real font and shrunk to fit; what still cannot fit is an error', () => {
  assert.ok(textWidth('Library requests new books, creates contract', 40, 500) > 800, 'at 40px it really is too wide for a 740px box');
  const f = fitLine('Library requests new books, creates contract', 40, 500, 740);
  assert.ok(f.size < 40 && textWidth(f.text, f.size, 500) <= 740, 'it shrinks to fit');
  const mk = (l1) => ({ card: { type: 'define', data: { term: 'Library', meaning: 'A place that lends books.', example: { label: 'EXAMPLE', l1, l2: 'Short.' } } } });
  assert.equal(overflowsOfScene(mk('Library requests new books, creates contract')).length, 0, 'the reported line fits after shrinking');
  const bad = overflowsOfScene(mk('A professional portfolio of contract samples, with notes on each one, a model answer and a long extra explanation')) ;
  assert.ok(bad.length >= 1 && bad[0].width > bad[0].maxW, 'a line that cannot fit even when smaller is reported');
});

test('items the screen cannot draw are an error (never silently dropped)', () => {
  assert.ok(shapeProblems({ type: 'define', data: { term: 'A', meaning: 'm', example: { l1: 'a', l2: 'b', l3: 'c', l4: 'd' } } }).some(p => /l3, l4/.test(p)), 'four examples where two are drawn');
  assert.ok(shapeProblems({ type: 'steps', data: { title: 't', panels: [1, 2, 3, 4, 5].map(i => ({ id: 'p' + i, name: 'n' })) } }).some(p => /at most 4/.test(p)));
  assert.ok(shapeProblems({ type: 'story', data: { line: 'q', paper: { rows: [{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }] } } }).some(p => /at most 2 rows/.test(p)));
  assert.ok(shapeProblems({ type: 'hook', data: { title1: 'a', title2: 'b', learn: ['1', '2', '3', '4'] } }).some(p => /at most 3/.test(p)));
  assert.ok(shapeProblems({ type: 'define', data: { term: 'A', meaning: 'm', mystery: 'x' } }).some(p => /mystery/.test(p)));
  assert.equal(shapeProblems(steps(NARRATION, []).card).length, 0);
});

test('audit: Soomy counts to "fourth" but the card shows two rows', () => {
  const sc = { id: 's5', mood: 'warm', soomy: { pose: 'point' }, cues: [], lily: null,
    narration: 'There are four groups. First, a consultant. Second, an administrator. Third, a business user. Fourth, anyone starting a new career.',
    card: { type: 'story', data: { line: 'Where do I fit?', paper: { heading: 'Groups', rows: [{ id: 'r1', color: 'green', text: 'Consultant' }, { id: 'r2', color: 'blue', text: 'Administrator' }] } } } };
  const p = auditScript({ title: 'T', scenes: [sc] }, { scenesOnly: true }).problems;
  assert.ok(p.some(x => /counts up to "fourth" but the card shows only 2/.test(x)));
});

test('audit: a story row Soomy never names, and answer-reveal words, are errors', () => {
  const sc = { id: 's5', mood: 'warm', soomy: { pose: 'point' }, cues: [], lily: null,
    narration: 'Think about the groups. That is correct, well done. A consultant sets up tools.',
    card: { type: 'story', data: { line: 'Where do I fit?', paper: { heading: 'Groups', rows: [{ id: 'r1', color: 'green', text: 'Consultant sets up tools' }, { id: 'r2', color: 'blue', text: 'Short video about topic' }] } } } };
  const p = auditScript({ title: 'T', scenes: [sc] }, { scenesOnly: true }).problems;
  assert.ok(p.some(x => /"Short video about topic" is on screen but Soomy never talks about it/.test(x)));
  assert.ok(p.some(x => /judges or gives an answer/.test(x)));
});

test('the "Up next" pill has its own slot in the header, clear of the logo', () => {
  const svg = renderCard(steps(NARRATION, []).card, { r: () => 1, focus: null, t: 1, unit: 'Unit 0', step: 1, total: 3, pill: "Up next: One contract's life in five minutes" });
  const m = svg.match(/<rect x="([\d.]+)" y="54" width="([\d.]+)" height="46"[^>]*stroke="#1460C8" stroke-opacity="0.3"/);
  assert.ok(m, 'the pill is drawn in the header row');
  assert.ok(Number(m[1]) + Number(m[2]) <= 1450, 'and ends before the logo starts');
});

test('a define card whose term has punctuation ("Renew/Change/End") is matched against what Soomy says', () => {
  const sc = (narration) => ({ id: 's1', mood: 'warm', soomy: { pose: 'rest' }, narration, card: { type: 'define', data: { term: 'Renew/Change/End', meaning: 'What you do when a contract term ends.', example: { label: 'EXAMPLE', l1: 'Keep it', l2: 'Or stop' }, why: 'It avoids surprises.' } }, cues: [] });
  const audit = (n) => auditScript({ title: 'x', unit: '', scenes: [sc(n)] }, { scenesOnly: true }).problems.filter(p => /never says it/.test(p));
  assert.equal(audit('The next stage is Renew/Change/End. The bakery can renew the agreement, change some terms, or end it.').length, 0);
  assert.equal(audit('Renewal is the step after tracking. It means deciding at the end.').length, 0, 'a word that starts with the term word is the same idea');
  assert.equal(audit('The next stage is about what happens when the year is over.').length, 1, 'but a narration that never says it is still flagged');
});

test('the audit catches ordinals said as "The third block is", names and numbers not in the lesson, and calling lesson 3 the first lesson', () => {
  const steps = (narration, panels = 2) => ({ id: 's1', mood: 'warm', soomy: { pose: 'rest' }, narration, card: { type: 'anatomy', data: { heading: 'Service Agreement', date: '1 March 2026', blocks: Array.from({ length: panels }, (_, i) => ({ id: `b${i}`, color: 'amber', title: `Part ${i + 1}`, sub: 'A part', chip: 'Part', lines: ['A line'] })) } }, cues: [] });
  const audit = (sc, opts = {}) => auditScript({ title: 'x', unit: '', scenes: [sc] }, { scenesOnly: true, ...opts }).problems;
  const p = audit(steps('Here is a document. The first block is Part 1. The second block is Part 2. The third block is Part 3. The fourth block is Part 4.', 1));
  assert.ok(p.some(x => /counts up to "fourth" but the card shows only 1 item/.test(x)), p.join('\n'));
  const src = 'A contract has parties. A cleaning company agrees to clean an office.';
  assert.ok(audit(steps('The cleaning company is CleanCo and the price is $1,200 for twelve months.'), { sourceText: src }).some(x => /"\$1,200".*not in the lesson text|"CleanCo".*not in the lesson text/.test(x)));
  assert.ok(!audit(steps('The cleaning company agrees to clean an office. Parties sign.'), { sourceText: src }).some(x => /not in the lesson text/.test(x)));
  assert.ok(audit(steps('You have reached the end of our first lesson. Well done.'), { firstLesson: false }).some(x => /not the first lesson/.test(x)));
  assert.ok(!audit(steps('You have reached the end of our first lesson. Well done.'), { firstLesson: true }).some(x => /not the first lesson/.test(x)));
});

test('a steps or anatomy panel name must be said with all of its words', () => {
  const sc = (narr) => ({ id: 's1', mood: 'warm', soomy: { pose: 'rest' }, narration: narr, card: { type: 'steps', data: { title: 'Duplicate records', panels: [{ id: 'p1', name: 'Duplicate data', l1: 'Many entries', l2: 'one supplier', icon: 'doc' }, { id: 'p2', name: 'Merge Process', l1: 'Combine', l2: 'into one', icon: 'check' }], details: { p1: { label: 'Duplicate data', h1: 'Messy', h2: 'data' }, p2: { label: 'Merge Process', h1: 'One', h2: 'record' } } } }, cues: [] });
  const bad = auditScript({ title: 'x', unit: '', scenes: [sc('First, Duplicate Records cause trouble. Second, the Merge Process fixes them.')] }, { scenesOnly: true }).problems;
  assert.ok(bad.some(x => /"Duplicate data" but Soomy never says it with those words/.test(x)), bad.join('\n'));
  const good = auditScript({ title: 'x', unit: '', scenes: [sc('First, Duplicate data causes trouble. Second, the Merge Process fixes it.')] }, { scenesOnly: true }).problems;
  assert.ok(!good.some(x => /never says it with those words/.test(x)), good.join('\n'));
});

test('the audit flags words in capitals and amounts of money that are not in the lesson', () => {
  const sc = (narration) => ({ id: 's1', mood: 'warm', soomy: { pose: 'rest' }, narration, card: { type: 'define', data: { term: 'Contract', meaning: 'A written promise between sides.', example: { label: 'EXAMPLE', l1: 'You rent a flat.', l2: 'You pay rent.' }, why: 'It protects both sides.' } }, cues: [] });
  const audit = (n, src) => auditScript({ title: 'x', unit: '', scenes: [sc(n)] }, { scenesOnly: true, sourceText: src }).problems;
  const src = 'A contract is a written promise between sides. You rent a flat and you pay rent.';
  assert.ok(audit('A contract is a promise. Consider a flat as a simple EXAMPLE. You pay rent.', src).some(p => /"EXAMPLE" is written in capitals/.test(p)));
  assert.ok(audit('A contract is a promise. You pay five hundred dollars for the flat.', src).some(p => /amount of money/.test(p)));
  assert.ok(audit('A contract is a promise. Companies deal with thousands of contracts.', src).some(p => /amount of money/.test(p)), 'thousands is a made-up statistic too');
  assert.ok(!audit('A contract is a written promise. You rent a flat and pay rent. CLM tools store it.', src).some(p => /capitals|amount of money/.test(p)), 'CLM is an acronym, not a shouted word; no amounts here');
});

test('the opening card must name what the lesson is about, and a story card shows its first row at once', () => {
  const hook = (t1, t2) => ({ id: 's1', mood: 'warm', soomy: { pose: 'wave' }, narration: 'Hello, I am Soomy, and welcome to SpotCLM Academy. Today you learn what a contract is.', card: { type: 'hook', data: { title1: t1, title2: t2, learn: ['What a contract is', 'Who signs it'], paper: { heading: 'Service Agreement' }, chip: { label: 'Everyday contract', title: 'Phone plan', line: '12 months · 20 a month' } } }, cues: [] });
  const audit = (sc) => auditScript({ title: 'x', unit: '', scenes: [sc] }, { scenesOnly: true, lessonTitle: 'What a contract is, and who is in it' }).problems.filter(p => /does not name what this lesson is about/.test(p));
  assert.equal(audit(hook('Lesson 3', 'Defining a CLM')).length, 1);
  assert.equal(audit(hook('What is a', 'contract?')).length, 0);
  assert.equal(audit(hook('Understanding', 'Contracts')).length, 0);
});

test('a define card whose term is plural ("Foundations") is matched by the singular in the narration', () => {
  const sc = (narration) => ({ id: 's2', mood: 'warm', soomy: { pose: 'rest' }, narration, card: { type: 'define', data: { term: 'Foundations', meaning: 'The basic ideas everything else builds on.', example: { label: 'EXAMPLE', line: 'Learn the foundation first.' } } } });
  const audit = (n) => auditScript({ title: 'x', unit: '', scenes: [sc(n)] }, { scenesOnly: true }).problems.filter(p => /never says it/.test(p));
  assert.equal(audit('Every course starts with the foundation: the basic ideas that the rest builds on.').length, 0);
  assert.equal(audit('These are the foundations of the course.').length, 0);
  assert.equal(audit('Every course starts with a few basic ideas that the rest builds on.').length, 1, 'a narration that never says it is still flagged');
});

test('plan problems say what was planned, so the next try can fix it', async () => {
  const { planProblems } = await import('../src/stage/write-chunked.mjs');
  const scene = (kind, objectives) => ({ kind, topic: 't', ...(objectives ? { objectives } : {}) });
  const base = [scene('hook'), scene('define', [1]), scene('steps', [2]), scene('quiz', [1]), scene('quiz', [2]), scene('story'), scene('define', [3]), scene('recap', [1, 2, 3])];
  const bad = planProblems({ scenes: base, objectives: ['Explain what CLM means', 'Name the stages', 'Short'] }).join('\n');
  assert.match(bad, /next to each other \(scenes 4 and 5 are neighbours/);
  assert.match(bad, /you gave 3; number 3 is too short/);
  const few = planProblems({ scenes: base, objectives: ['Explain what CLM means'] }).join('\n');
  assert.match(few, /you gave 1/);
  assert.match(planProblems({ scenes: base.map(s => (s.kind === 'quiz' ? scene('define') : s)), objectives: ['Explain what CLM means', 'Name the stages', 'Describe a renewal'] }).join('\n'), /you planned 0/);
});

test('audit: a scene that carries on a list ("Fourth ... Sixth" over three panels) is counted from where it starts', () => {
  const sc = (narration, n) => ({ id: 's4', mood: 'warm', soomy: { pose: 'point' }, cues: [], lily: null, narration,
    card: { type: 'steps', data: { title: 'The last stages', panels: ['Signed', 'Followed', 'Renewed', 'Ended'].slice(0, n).map((name, i) => ({ id: 'p' + (i + 1), name, l1: 'x', l2: 'y', icon: 'check' })), details: {} } } });
  const count = (narr, n) => auditScript({ title: 'T', scenes: [sc(narr, n)] }, { scenesOnly: true }).problems.filter(p => /counts up to/.test(p));
  assert.equal(count('These are the next stages. Fourth, Signed: people sign. Fifth, Followed: both sides do the work. Sixth, Renewed: it goes on.', 3).length, 0);
  assert.equal(count('These are the next stages. Fourth, Signed: people sign. Fifth, Followed: both sides do the work. Sixth, Renewed: it goes on.', 2).length, 1, 'three counted on two panels is still wrong');
  assert.equal(count('First, Signed. Second, Followed. Third, Renewed. Fourth, Ended.', 3).length, 1, 'a list from the start still needs every item');
});

test('audit: pointing at the margin without saying why it matters is flagged', () => {
  const sc = (narration) => ({ id: 's2', mood: 'warm', soomy: { pose: 'point' }, cues: [], narration, card: { type: 'define', data: { term: 'Lifecycle', meaning: 'Every stage a contract passes through.', example: { label: 'EXAMPLE', l1: 'A flour deal', l2: 'From request to renewal' }, why: 'Nothing gets lost.' } } });
  const flagged = (n) => auditScript({ title: 'x', unit: '', scenes: [sc(n)] }, { scenesOnly: true }).problems.some(p => /without saying what it says/.test(p));
  assert.ok(flagged('The lifecycle is every stage a contract passes through. The note in the margin explains why it matters.'));
  assert.ok(!flagged('The lifecycle is every stage a contract passes through. The note in the margin says why it matters: when you know the stages, nothing gets lost.'));
});

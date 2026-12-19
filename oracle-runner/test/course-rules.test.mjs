// The rules of one course, read from its plan and obeyed by the writer and the review (course-rules.mjs). The plan below is the requirements text of a real
// 14-module course plan, with made-up lessons; nothing here calls a model except the end-to-end tests, which answer from a fake provider.
import { test } from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { rulesFromPlan, approvedNamesFrom, checkScene, checkScript, termOrderProblems, lengthReport, lengthScale, scaleWords, applyScene, forCourse, courseRulesBlock, quizLine } from '../src/stage/course-rules.mjs';
import { rulesBlock } from '../src/stage/memory.mjs';
import { validateScript } from '../src/stage/schema.mjs';
import { castScene, GOLD } from '../src/stage/show.mjs';
import { planPrompt, scenePrompt, quizPrompt, writeChunkedScript } from '../src/stage/write-chunked.mjs';
import { reviewPrompt } from '../src/stage/review.mjs';
import { flagsOf, estimateMinutes } from '../src/batch.mjs';
import { resetAiState } from '../src/ai.mjs';
import { resetSharedQuota } from '../src/shared-quota.mjs';

const realFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = realFetch; resetAiState(); resetSharedQuota(); });

const PLAN = {
  brief: { topic: 'Contract Lifecycle Management: Foundations for Every Role', duration: 'About 9 hours of core lessons. Lessons run 8 to 12 minutes, and each has a practice task.', tone: 'Plain, friendly and patient. Teach each term before using it. Knowledge only: no marketing language, no product names or rankings, and no exclamation marks.' },
  requirements: {
    must: ['What a contract is.'],
    avoid: ['Marketing or promotional language, and exclamation marks.', 'Naming, ranking or making claims about any CLM product or vendor.', 'Legal advice for a specific country. Legal content stays general and says that rules differ by country.',
      'Real company names, real prices, real dates or real contract wording in examples.', 'Copying text from third-party documents, templates or websites.', 'Using a term before the lesson that teaches it.',
      'Describing course platform features that are not built, such as free previews, timed video buttons or e-mail notifications.'],
    examples: ['No real companies are used. Every example uses these made-up companies: Crumb & Co. (bakery chain), Harbor Print (printing), Northfield Foods (food maker), Brightline Software (software seller), Larkspur Health (healthcare) and Kestrel Components (parts maker).',
      'Running example for Modules 5 to 7: Brightline Software sells a subscription to Northfield Foods.', 'Numbers in examples are illustrations for teaching, not real data.'],
    facts: ['A contract is a promise between parties that the law can enforce.', 'Professional bodies for contract, commercial and procurement work include World Commerce & Contracting, NCMA and CIPS.'],
  },
  glossary: [{ term: 'loan', definition: 'Permission to use something for a set time.' }],
  lessons: [
    { id: 'les1', title: 'What a contract is', moduleNo: 1, no: 1, n: 1, notes: 'New terms: contract, party.' },
    { id: 'les2', title: 'How a loan works', moduleNo: 5, no: 3, n: 2, notes: 'New terms: loan, end date.', longer: { minutes: 8, reason: 'It walks through a full loan from start to end.', approved: true } },
    { id: 'les3', title: 'Checking the draft', moduleNo: 5, no: 4, n: 3, notes: 'New terms: legal entity name, checklist, indemnity.' },
    { id: 'les4', title: 'Liability and indemnity', moduleNo: 8, no: 4, n: 4, notes: '' },
  ],
};
const R = (lessonId = 'les2') => rulesFromPlan(PLAN, { lessonId });
const scene = (over = {}) => ({ id: 's1', narration: 'A loan lets you use a book for a while.', mood: 'warm', soomy: { pose: 'rest' }, card: { type: 'define', data: { term: 'Loan', meaning: 'Use it, then give it back.' } }, ...over });
const rulesOf = (sc, rules = R(), src = '') => checkScene(sc, rules, { sourceText: src }).map(f => f.rule);

// ---------------------------------------------------------------- reading the plan
test('the rules are read from the plan: what it forbids, the six approved companies, the running example, the minutes and what each lesson teaches', () => {
  const r = R();
  assert.equal(r.noExclamation, true); assert.equal(r.noMarketing, true); assert.equal(r.noProductClaims, true); assert.equal(r.noCountryLegal, true);
  assert.equal(r.noRealPrices, true); assert.equal(r.noRealDates, true); assert.equal(r.noRealWording, true); assert.equal(r.termOrder, true);
  assert.deepEqual(r.approvedNames.map(n => n.name), ['Crumb & Co.', 'Harbor Print', 'Northfield Foods', 'Brightline Software', 'Larkspur Health', 'Kestrel Components']);
  assert.ok(r.approvedNames[0].aliases.includes('Crumb and Co') && r.approvedNames[2].aliases.includes('Northfield'));
  assert.ok(r.approvedNames.every(n => n.aliases.every(a => !/&$/.test(a))), 'no half name such as "Crumb &"');
  assert.deepEqual(r.runningExample, { fromModule: 5, toModule: 7, text: 'Brightline Software sells a subscription to Northfield Foods.' });
  assert.deepEqual(r.unbuiltFeatures, ['free previews', 'timed video buttons', 'e-mail notifications']);
  assert.deepEqual(r.minutes, { min: 6, max: 9, target: 8, longer: true, reason: 'It walks through a full loan from start to end.' }, 'an approved longer lesson gets its own length (Q11)');
  assert.deepEqual(R('les1').minutes, { min: 4, max: 6, target: 5, longer: false }, 'every other lesson runs 4 to 6 minutes');
  assert.equal(r.here.n, 2); assert.equal(r.here.no, '5.3');
  assert.deepEqual(r.taught.find(t => t.term === 'indemnity'), { term: 'indemnity', n: 3, no: '5.4', title: 'Checking the draft', meaning: '' });
  assert.equal(r.facts.length, 2);
  assert.ok(r.active.includes('no exclamation marks') && r.active.includes('only the 6 approved example companies'));
});

test('a course with no plan, or a plan with no rules, gets none: the engine behaves as it always did', () => {
  assert.equal(rulesFromPlan(null), null); assert.equal(rulesFromPlan({}), null);
  assert.equal(rulesFromPlan({ brief: {}, requirements: { avoid: ['Be nice.'] } }), null);
  assert.deepEqual(checkScene(scene({ narration: 'Great!' }), null), []);
  assert.equal(forCourse('Ready!', null), 'Ready!'); assert.equal(rulesBlock({ text: 'x' }), '');
  assert.equal(quizLine(null), 'Quiz time!');
  assert.deepEqual(approvedNamesFrom(['Use only real companies.']), []);
});

// ---------------------------------------------------------------- the hard checks
test('exclamation marks are found in the narration, on a card, in a quiz and in Indoo\'s and Lily\'s lines, and cost no model call to put right', () => {
  const sc = scene({ narration: 'Welcome! A loan ends on a date.', indoo: { say: 'Nice work!', at: 'A loan' }, lily: { face: 'smile', say: 'Why!', before: 'A loan' },
    card: { type: 'define', data: { term: 'Loan', meaning: 'Give it back!' } }, quiz: { question: 'Which one?', options: ['a', 'b!', 'c'], answer: 0, explanation: 'Yes!' } });
  const found = checkScene(sc, R()).filter(f => f.rule === 'exclamation');
  assert.ok(found.length >= 6, `found ${found.length}`);
  assert.match(found[0].say, /exclamation mark in the narration/);
  const fixed = applyScene(sc, R()).scene;
  assert.deepEqual(checkScene(fixed, R()).filter(f => f.rule === 'exclamation'), []);
  assert.equal(fixed.narration, 'Welcome. A loan ends on a date.'); assert.equal(fixed.card.data.meaning, 'Give it back.');
  assert.equal(fixed.indoo.say, 'Nice work.'); assert.equal(fixed.quiz.options[1], 'b.');
  assert.equal(sc.narration.includes('!'), true, 'the original is not changed');
});

test('a course that allows exclamation marks keeps them', () => {
  const free = rulesFromPlan({ ...PLAN, requirements: { ...PLAN.requirements, avoid: ['Naming any vendor or product, or ranking them or making claims.'] }, brief: { ...PLAN.brief, tone: 'Friendly.' } }, { lessonId: 'les2' });
  assert.equal(free.noExclamation, false);
  assert.deepEqual(checkScene(scene({ narration: 'Welcome!' }), free), []);
  assert.equal(applyScene(scene({ narration: 'Welcome!' }), free).scene.narration, 'Welcome!');
});

test('product, vendor and ranking names are found (a name the plan\'s own facts use, such as a professional body, is allowed)', () => {
  assert.ok(rulesOf(scene({ narration: 'Many teams use Salesforce or DocuSign for this.' })).includes('product'));
  assert.ok(rulesOf(scene({ card: { type: 'define', data: { term: 'CLM', meaning: 'Icertis is the market leader tool.' } } })).includes('product'));
  assert.ok(rulesOf(scene({ narration: 'This is the best CLM software you can buy.' })).includes('ranking'));
  assert.deepEqual(rulesOf(scene({ narration: 'World Commerce & Contracting and CIPS are professional bodies.' })), []);
  assert.deepEqual(rulesOf(scene({ narration: 'A CLM system keeps every contract in one place.' })), []);
});

test('marketing language is found, and the reason names the word', () => {
  const f = checkScene(scene({ narration: 'This seamless, game-changing tool is amazing.' }), R()).filter(x => x.rule === 'marketing');
  assert.deepEqual(f.map(x => x.text).sort(), ['amazing', 'game-changing', 'seamless']);
  assert.match(f[0].say, /marketing language in the narration/);
});

test('unbuilt platform features are found; a CLM tool\'s own alerts are not', () => {
  assert.ok(rulesOf(scene({ narration: 'Try the free preview of this course.' })).includes('unbuilt'));
  assert.ok(rulesOf(scene({ narration: 'Press the timed video buttons below.' })).includes('unbuilt'));
  assert.ok(rulesOf(scene({ narration: 'This course will send you e-mail notifications.' })).includes('unbuilt'));
  assert.ok(rulesOf(scene({ narration: 'Our platform sends an email notification before each lesson.' })).includes('unbuilt'));
  assert.deepEqual(rulesOf(scene({ narration: 'A CLM system sends an e-mail notification before a renewal date.' })), [], 'teaching what a CLM tool does is not describing this course');
});

test('country-specific legal advice is found; saying that rules differ by country is the right way', () => {
  assert.ok(rulesOf(scene({ narration: 'Under GDPR you must keep the data in the EU.' })).includes('country'));
  assert.ok(rulesOf(scene({ narration: 'In Germany the law requires a written contract.' })).includes('country'));
  assert.ok(rulesOf(scene({ narration: 'The law requires you to sign in ink.' })).includes('country'));
  assert.deepEqual(rulesOf(scene({ narration: 'The rules on e-signatures differ by country, so check the rules where you work.' })), []);
  assert.deepEqual(rulesOf(scene({ narration: 'In Germany the law differs from the law in India, and a local reviewer decides.' })), []);
});

test('real-looking prices and dates are found unless the lesson text itself gives them; a made-up company is found, the six approved ones are not', () => {
  assert.ok(rulesOf(scene({ narration: 'The fee is $12,000 a year.' })).includes('price'));
  assert.ok(rulesOf(scene({ narration: 'It costs 500 euros every month.' })).includes('price'));
  assert.deepEqual(rulesOf(scene({ narration: 'The fee is $12,000 a year.' }), R(), 'The plan fee is $12,000 a year.'), []);
  assert.ok(rulesOf(scene({ narration: 'It was signed on 12 March 2025.' })).includes('date'));
  assert.ok(rulesOf(scene({ narration: 'It ends on March 3.' })).includes('date'));
  assert.ok(rulesOf(scene({ narration: 'The deal closed in 2024.' })).includes('date'));
  assert.deepEqual(rulesOf(scene({ narration: 'The contract ends 30 days after the start date.' })), []);
  for (const ok of ['Brightline Software sells a subscription to Northfield Foods.', 'Crumb & Co. and Harbor Print sign an order form.', 'Larkspur Health asks Kestrel Components for a quote.', 'Northfield renews with Brightline.'])
    assert.deepEqual(rulesOf(scene({ narration: ok })), [], ok);
  for (const bad of ['Acme Corp buys supplies.', 'Meridian Bank signs the deal.', 'Then John signs for the company.', 'The buyer is Zentora and the seller is Pixel.'])
    assert.ok(rulesOf(scene({ narration: bad })).includes('company'), bad);
  assert.deepEqual(rulesOf(scene({ narration: 'Acme Corp buys supplies.' }), R(), 'Acme Corp is in the lesson text.'), [], 'a name the lesson itself gives is allowed');
});

test('real contract wording is found in a card', () => {
  assert.ok(rulesOf(scene({ card: { type: 'anatomy', data: { blocks: [{ id: 'b1', title: 'Term', text: 'Party A hereby agrees, whereas the term begins.' }] } } })).includes('wording'));
});

test('the finished script is checked scene by scene with the same wording as the other checks, so only a broken scene is rewritten', () => {
  const script = { scenes: [scene({ id: 's1' }), scene({ id: 's2', narration: 'Use Ironclad for this!' }), scene({ id: 's3' })] };
  const out = checkScript(script, R());
  assert.deepEqual(out.problems.map(p => p.i), [1, 1]);
  assert.match(out.problems[0].message, /^scene 2 \(s2\): /);
});

// ---------------------------------------------------------------- terms in order
test('a term a later lesson teaches may not be used: the review names the term and the lesson that teaches it', () => {
  const sc = scene({ narration: 'Check the legal entity name and the indemnity before you sign.' });
  const o = termOrderProblems(sc, R('les2'));
  assert.equal(o.problems.length, 1, 'the three-word term is a problem');
  assert.match(o.problems[0], /"legal entity name" is used here, but it is taught later, in lesson 5\.4 "Checking the draft"/);
  assert.match(o.warnings[0], /the word "indemnity" appears, and lesson 5\.4 "Checking the draft" teaches it/, 'a single word may be a plain word: a note, not a rewrite');
  assert.deepEqual(termOrderProblems(sc, R('les3')), { problems: [], warnings: [] }, 'in the lesson that teaches it, or after it, the term is fine');
  assert.deepEqual(termOrderProblems(scene({ narration: 'A contract has two parties.' }), R('les2')), { problems: [], warnings: [] }, 'an earlier term is fine');
  const own = termOrderProblems(sc, R('les2'), { sourceText: 'The legal entity name is on the first page.' });
  assert.equal(own.problems.length, 0); assert.match(own.warnings[0], /plan may need reordering/, 'a term in the lesson\'s own text is the plan\'s business, not a rewrite');
  const viaScript = checkScript({ scenes: [sc] }, R('les2')).problems.filter(p => p.rule === 'order');
  assert.equal(viaScript.length, 1); assert.match(viaScript[0].message, /^scene 1 \(s1\): "legal entity name"/);
});

test('a course that does not ask for term order is not checked for it', () => {
  const r = rulesFromPlan({ ...PLAN, requirements: { ...PLAN.requirements, avoid: ['Exclamation marks.'] }, brief: { ...PLAN.brief, tone: 'Plain.' } }, { lessonId: 'les2' });
  assert.deepEqual(termOrderProblems(scene({ narration: 'The legal entity name.' }), r), { problems: [], warnings: [] });
});

// ---------------------------------------------------------------- length
test('a script is measured against the course\'s minutes per lesson, with a plain warning', () => {
  const words = (n) => Array.from({ length: n }, () => 'word').join(' ') + '.';
  const mk = (n) => ({ scenes: Array.from({ length: 10 }, (_, i) => ({ id: `s${i}`, narration: words(n) })) });
  const short = lengthReport(mk(60), R()), long = lengthReport(mk(300), R()), ok = lengthReport(mk(110), R());
  assert.equal(short.status, 'short'); assert.match(short.message, /^too short: about \d+(\.\d)? minutes, and this lesson's approved length is about 8 minutes/);
  assert.equal(long.status, 'long'); assert.match(long.message, /too long/);
  assert.equal(ok.status, 'ok', `${ok.minutes} minutes`); assert.equal(ok.message, '');
  assert.equal(lengthReport(mk(60), null).status, 'ok');
  assert.equal(short.minutes, estimateMinutes(mk(60)));
  const plan = { objectives: [1, 2, 3] };
  assert.ok(flagsOf({ script: mk(60), review: {}, minutes: 5.2, minutesRange: { min: 8, max: 12 }, plan }).some(f => f.level === 'warn' && /too short: about 5\.2 minutes.*8 to 12 minutes/.test(f.text)));
  assert.ok(flagsOf({ script: mk(60), review: {}, minutes: 13, minutesRange: { min: 8, max: 12 }, plan }).some(f => /too long/.test(f.text)));
  assert.ok(!flagsOf({ script: mk(60), review: {}, minutes: 9, minutesRange: { min: 8, max: 12 }, plan }).some(f => /short|long/.test(f.text)));
});

test('the writer is asked for longer scenes when the course runs longer than the engine\'s usual video', () => {
  assert.equal(lengthScale(null), 1); assert.equal(lengthScale({ minutes: { min: 6, max: 8 } }), 1);
  assert.equal(lengthScale(R()), 1.6); assert.equal(lengthScale(R('les1')), 1, 'a normal lesson keeps the usual length');
  assert.equal(scaleWords('70 to 95', 1.45), '100 to 140'); assert.equal(scaleWords('70 to 95', 1), '70 to 95');
});

// ---------------------------------------------------------------- the engine's own text
test('the engine\'s own template text follows the course: no exclamation marks, no sample date or price', () => {
  const r = R();
  assert.equal(forCourse('Soomy says "Quiz time!" then waits. Is it ready?!', r), 'Soomy says "Quiz time." then waits. Is it ready?');
  assert.equal(forCourse('Service Agreement, 1 March 2026', r), 'Service Agreement, Start date');
  assert.equal(forCourse('Phone plan · 12 months · 20 a month', r), 'Phone plan · 12 months · monthly fee');
  for (const [k, v] of Object.entries(GOLD)) assert.equal(/!/.test(forCourse(JSON.stringify(v), r)), false, `the "${k}" example`);
  assert.equal(/!/.test(JSON.stringify(castScene('cast', r))), false, 'the classroom introduction');
  assert.equal(/!/.test(JSON.stringify(castScene('cast'))), true, 'and stays as it was for a course with no rule');
  const source = { text: 'x'.repeat(300), courseRules: r }, plan = { objectives: ['Define a loan'], scenes: [{ kind: 'hook', topic: 't' }, { kind: 'define', topic: 't' }, { kind: 'quiz', topic: 't' }] };
  const prompts = [planPrompt({ course: { title: 'C' }, module: { title: 'M' }, lesson: { title: 'L' }, source }),
    scenePrompt({ spec: plan.scenes[1], n: 2, total: 3, plan, prevText: '', source, feedback: '', position: {} }), quizPrompt({ spec: plan.scenes[2], n: 3, total: 3, plan, source })];
  for (const p of prompts) { assert.equal(/!/.test(p), false, 'no exclamation mark reaches the model'); assert.match(p, /COURSE RULES FROM THE COURSE PLAN/); assert.match(p, /Crumb & Co\. \(bakery chain\)/); }
  assert.match(prompts[2], /Quiz time\./);
  assert.match(prompts[1], /NARRATION: 110 to 145 words/, 'a define scene is longer in an approved longer lesson');
  assert.match(prompts[0], /about 6 to 9 minutes in all/);
  assert.match(prompts[0], /"legal entity name" \(lesson 5\.4\)/, 'the terms taught later are named in the prompt');
});

test('the quiz scene says "Quiz time." in a course without exclamation marks, and the choice is kept in the script', () => {
  const draft = { title: 'T', unit: 'U', courseRules: { noExclamation: true }, scenes: [{ id: 'a', narration: 'Hello.', mood: 'warm', soomy: { pose: 'wave' }, camera: 'room>teach', card: { type: 'define', data: { term: 'Loan', meaning: 'x' } } }, { id: 'b', mood: 'curious', soomy: { pose: 'rest' }, quiz: { question: 'Q?', options: ['a', 'b', 'c'], answer: 0, explanation: 'Because.' } }] };
  const v = validateScript(draft);
  assert.equal(v.ok, true, v.errors?.join('; ')); assert.equal(v.script.scenes[1].narration, 'Quiz time.'); assert.deepEqual(v.script.courseRules, { noExclamation: true });
  assert.equal(validateScript({ ...draft, courseRules: undefined }).script.scenes[1].narration, 'Quiz time!');
});

test('the rules reach the reviewer: the review prompt carries them, with the facts, and tells the reviewer to report a break', () => {
  const r = R(), source = { text: 'lesson text '.repeat(30), courseRules: r };
  const p = reviewPrompt({ lessonTitle: 'L', source, plan: { objectives: ['a'], scenes: [{ kind: 'define', topic: 't', objectives: [1] }] }, scenes: [{ narration: 'a b' }], kinds: ['define'], from: 0, to: 1 });
  assert.match(p, /COURSE RULES FROM THE COURSE PLAN/); assert.match(p, /FACTS TO RELY ON/); assert.match(p, /report any scene that breaks one of these rules/);
  assert.match(courseRulesBlock(r, { moduleNo: 5 }), /THIS LESSON IS IN THOSE MODULES: use this example/);
  assert.doesNotMatch(courseRulesBlock(r, { moduleNo: 8 }), /THIS LESSON IS IN THOSE MODULES/);
});

test('in modules 5 to 7 a script that uses other companies than the running example gets a note', () => {
  const sc = scene({ narration: 'Crumb & Co. buys from Harbor Print.' });
  assert.match(checkScript({ scenes: [sc] }, R('les2')).warnings.join(' '), /running example is: Brightline Software sells a subscription to Northfield Foods/);
  assert.deepEqual(checkScript({ scenes: [sc] }, R('les4')).warnings, [], 'module 8 has no running example');
});

// ---------------------------------------------------------------- end to end, with a fake provider
const LESSON = { id: 'les2', title: 'How a loan works', content_type: 'blocks', coursePlan: PLAN, sections: [{ section_type: 'markdown', content: 'A loan is permission to use something for a set time and then give it back. A library lends a book, and the borrower returns it by the end date. Borrowing has three steps: find the book in the catalogue, borrow it at the desk, and return it by the end date. The library is the lender and the student is the borrower. A late return can mean a small fee, and a loan that is never returned is no longer a loan.' }] };
const QUIZ = { quiz: { question: 'A book due in two weeks is still at home on day 20. What has happened?', options: ['The loan has ended', 'The library lost it', 'The book is a gift'], answer: 0, explanation: 'A loan ends on its end date, so after it the book is late. A late book never becomes a gift.' } };
const ENV = { WRITER_DEBUG: process.env.WRITER_DEBUG, AI_RETRY_BASE_MS: '1', AI_SHARED_QUOTA: 'off', AI_NO_REVIEW: '1', AI_SCRIPT: 'groq:openai/gpt-oss-120b', AI_SCRIPT_STRONG: '', GROQ_API_KEY: 'k', AI_REGISTRY: 'off', AI_LIMITS: JSON.stringify({ groq: { rpm: 100000, tpm: 1e9, rpd: 1e9, tpd: 1e9, concurrency: 8 } }), AI_MAX_WAIT_MS: '20000' };
const reply = (obj) => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(obj) } }], usage: { prompt_tokens: 10, completion_tokens: 10 } }), { status: 200 });
const sc_ = (kind, objectives) => ({ kind, topic: `${kind} topic`, facts: 'facts', ...(objectives ? { objectives } : {}) });
const PLAN_REPLY = { title: 'How a loan works', objectives: ['Define a loan', 'Name the three steps of a loan'], scenes: [sc_('hook'), sc_('define', [1]), sc_('steps', [2]), sc_('story', [1]), sc_('quiz', [1]), sc_('bridge'), sc_('quiz', [2]), sc_('recap', [1, 2])] };
const POSITION = { n: 2, total: 4, first: false, prev: 'What a contract is', next: 'Checking the draft' };

test('end to end: a script that breaks the course rules is rewritten for ONLY the broken scene, and the engine\'s own text is clean', async () => {
  const asked = { plan: 0, define: 0, other: 0 }, prompts = [];
  globalThis.fetch = async (u, init) => {
    const text = JSON.parse(init.body).messages.map(m => m.content).join('\n');
    if (/You plan ONE lesson video/.test(text)) { asked.plan++; prompts.push(text); return reply(PLAN_REPLY); }
    if (/You write ONE question/.test(text)) { asked.other++; return reply(QUIZ); }
    const kind = /THIS SCENE: kind "(\w+)"/.exec(text)?.[1];
    if (kind === 'define') {
      asked.define++;
      const base = JSON.parse(JSON.stringify(GOLD.define));
      if (asked.define === 1) { base.narration = base.narration.replace('A loan is', 'Salesforce says a loan is'); base.card.data.meaning = base.card.data.meaning + ' Fee: $5,000.'; }
      else assert.match(text, /product or vendor name "Salesforce"/, 'the rewrite is told what was wrong');
      return reply(base);
    }
    asked.other++;
    return reply(GOLD[kind]);
  };
  const r = await writeChunkedScript({ course: { title: 'CLM' }, module: { title: 'Unit 5: Before the signature' }, lesson: LESSON, position: POSITION }, { env: ENV });
  assert.equal(asked.define, 2, 'the define scene was written twice, nothing else was');
  assert.equal(asked.plan, 1);
  const all = JSON.stringify(r.script);
  assert.equal(/!/.test(all), false, 'no exclamation mark anywhere in the script');
  assert.equal(/Salesforce|\$5,000|March 2026|20 a month/.test(all), false);
  assert.equal(r.script.scenes.find(s => s.quiz).narration, 'Quiz time.');
  assert.deepEqual(r.script.courseRules, { noExclamation: true });
  assert.deepEqual(r.blocking, []);
  assert.ok(r.rules.active.includes('no exclamation marks')); assert.deepEqual(r.rules.minutes, { min: 6, max: 9, target: 8, longer: true, reason: 'It walks through a full loan from start to end.' });
  assert.equal(r.length.status, 'short', 'a short lesson text gives a short video, and the creator is told in plain words');
  assert.ok(r.warnings.some(w => /too short: about .* minutes, and this lesson's approved length is about 8 minutes/.test(w)));
  assert.match(prompts[0], /Brightline Software sells a subscription to Northfield Foods/);
});

test('end to end: a rule that cannot be put right blocks the script with a plain reason instead of shipping it', async () => {
  globalThis.fetch = async (u, init) => {
    const text = JSON.parse(init.body).messages.map(m => m.content).join('\n');
    if (/You plan ONE lesson video/.test(text)) return reply(PLAN_REPLY);
    if (/You write ONE question/.test(text)) return reply(QUIZ);
    const kind = /THIS SCENE: kind "(\w+)"/.exec(text)?.[1], base = JSON.parse(JSON.stringify(GOLD[kind]));
    if (kind === 'define') base.narration = base.narration.replace('A loan is', 'Ironclad says a loan is');       // the model never learns
    return reply(base);
  };
  const r = await writeChunkedScript({ course: { title: 'CLM' }, module: { title: 'Unit 5' }, lesson: LESSON, position: POSITION }, { env: ENV });
  assert.ok(r.blocking.length >= 1 && r.blocking.some(b => /scene 2 \(.*\): the product or vendor name "Ironclad"/.test(b)), r.blocking.join(' | '));
  const flags = flagsOf({ script: r.script, review: r.review, warnings: r.warnings, minutes: 9, minutesRange: r.rules.minutes, plan: r.plan, blocking: r.blocking, readiness: r.readiness });
  assert.ok(flags.some(f => f.level === 'block' && /Ironclad/.test(f.text)), 'a person must fix it or dismiss it before approving');
});

// ---------------------------------------------------------------- the course's world: companies, people, the asking character, running examples, blocklist
const WORLD_PLAN = (over = {}) => ({
  ...PLAN,
  requirements: { ...PLAN.requirements, examples: [...PLAN.requirements.examples, 'Recurring people: Meera Nair (contract manager at Northfield Foods) and Dev Rao (buyer at Crumb & Co.).', 'Never use: Zentora, Globex.'] },
  lessons: [{ id: 'a5', title: 'Asking', moduleNo: 5, no: 1, n: 1, notes: '' }, { id: 'a6', title: 'Redlines', moduleNo: 6, no: 1, n: 2, notes: '' }, { id: 'a7', title: 'Renewals', moduleNo: 7, no: 1, n: 3, notes: '' }],
  ...over,
});
const WR = (id = 'a5', over) => rulesFromPlan(WORLD_PLAN(over), { lessonId: id });

test('the world is read from the plan: companies, two recurring people, the default asker, the running example and a blocklist', () => {
  const r = WR();
  assert.deepEqual(r.people.map(p => [p.name, p.role]), [['Meera Nair', 'contract manager at Northfield Foods'], ['Dev Rao', 'buyer at Crumb & Co.']]);
  assert.equal(r.asker.name, 'Lily'); assert.deepEqual(r.blocklist, ['Zentora', 'Globex']);
  assert.equal(r.approvedNames.length, 6);
  const block = courseRulesBlock(r, { moduleNo: 5 });
  assert.match(block, /Recurring example people.*Meera Nair \(contract manager at Northfield Foods\)/); assert.match(block, /ONLY exception to the rule against inventing names/); assert.match(block, /Never write any of these: Zentora, Globex/);
});

test('a course with its own six companies and two recurring people passes; an unapproved company, a stock name, a real company and a blocklisted name fail with a plain reason', () => {
  const r = WR();
  for (const ok of ['Meera Nair at Northfield Foods reviews the draft from Brightline Software.', 'Dev Rao asks Crumb & Co. to renew the order with Harbor Print.', 'Meera checks it, then Dev signs.'])
    assert.deepEqual(rulesOf(scene({ narration: ok }), r), [], ok);
  const why = (t) => checkScene(scene({ narration: t }), r).map(f => `${f.rule}: ${f.say}`).join(' | ');
  assert.match(why('Acme Corp signs the order.'), /company: the company name "Acme Corp" in the narration is not one of the approved example companies/);
  assert.match(why('Then John signs for the company.'), /company: .*"John"/);
  assert.match(why('Walmart renews every year.'), /company: "Walmart" in the narration is a real company/);
  assert.match(why('Zentora renews every year.'), /blocklist: "Zentora" in the narration is on this course's blocklist/);
  assert.match(why('Priya Shah signs for Northfield Foods.'), /company/, 'a person who is not in the world is refused');
});

test('the asking character is configurable: Lily by default, any name from the world, and a name that is not the course\'s asker is refused', () => {
  const custom = WR('a5', { world: { asker: { name: 'Priya', role: 'new buyer', how: 'asks one short question about the step just taught' } } });
  assert.equal(custom.asker.name, 'Priya');
  assert.match(courseRulesBlock(custom), /asking character in this course is Priya \(new buyer\).*Wherever these instructions say Lily, mean Priya/);
  assert.deepEqual(rulesOf(scene({ narration: 'Priya asks what a redline is.' }), custom), []);
  assert.doesNotMatch(courseRulesBlock(WR()), /asking character in this course/);
  assert.ok(rulesOf(scene({ narration: 'Then Ananya asks a question.' }), custom).includes('company'), 'a second, unlisted asker is a new name');
  const own = rulesFromPlan({ ...WORLD_PLAN(), world: { companies: [{ name: 'Orchard Mills', about: 'flour maker' }], people: [{ name: 'Tess Hall', role: 'planner' }], running: [{ fromModule: 2, toModule: 3, text: 'Orchard Mills sells flour to a bakery.' }], blocklist: ['Contoso'] } }, { lessonId: 'a5' });
  assert.deepEqual(own.approvedNames.map(n => n.name), ['Orchard Mills'], 'a structured world wins over the requirements text');
  assert.deepEqual(rulesOf(scene({ narration: 'Tess Hall at Orchard Mills signs.' }), own), []);
  assert.ok(rulesOf(scene({ narration: 'Brightline Software signs.' }), own).includes('company'));
});

test('three lessons in modules 5 to 7: the same companies and people are told to the writer each time and a consistent script passes all three', () => {
  const texts = ['Brightline Software sells a subscription to Northfield Foods, and Meera Nair reads the draft.', 'Meera Nair at Northfield Foods marks a redline in the Brightline Software order.', 'Brightline Software renews with Northfield Foods; Meera Nair gives notice in time.'];
  ['a5', 'a6', 'a7'].forEach((id, i) => {
    const r = WR(id), b = courseRulesBlock(r, { moduleNo: 5 + i });
    assert.match(b, /Northfield Foods \(food maker\)/); assert.match(b, /Meera Nair \(contract manager at Northfield Foods\)/); assert.match(b, /THIS LESSON IS IN THOSE MODULES/);
    const out = checkScript({ scenes: [scene({ narration: texts[i] })] }, r);
    assert.deepEqual(out.problems, [], texts[i]); assert.deepEqual(out.warnings, []);
  });
  assert.match(checkScript({ scenes: [scene({ narration: 'Crumb & Co. buys from Harbor Print.' })] }, WR('a6')).warnings.join(' '), /running example is: Brightline Software sells/);
});

// ---------------------------------------------------------------- the asking character on the screen
import { renderCard } from '../src/stage/cards.mjs';
import { lilyInner, LOOK_NAMES } from '../src/stage/lily.mjs';
import { buildTimeline } from '../src/stage/timeline.mjs';
import { worldText } from '../src/stage/course-rules.mjs';
import { spellProblems } from '../src/stage/spell.mjs';

test('the label under the asker\'s face, the classroom introduction and the face follow the course\'s asking character', () => {
  const story = { type: 'story', data: { line: 'What is a redline?', paper: { heading: 'Order', rows: [{ id: 'r1', color: 'green', text: 'Row', chip: 'Work' }] } } };
  const st = { r: () => 1, focus: null, t: 1, unit: '', step: 1, total: 1, quiz: { think: 0 }, lilyFace: 'smile', pill: '' };
  assert.match(renderCard(story, st), />Lily<[\s\S]*>CLM analyst</, 'the lower third names the asker and their role');
  const asker = { name: 'Priya', role: 'new buyer', look: 'priya' };
  const svg = renderCard(story, { ...st, asker });
  assert.match(svg, />Priya<[\s\S]*>new buyer</); assert.doesNotMatch(svg, /Lily/);
  assert.notEqual(lilyInner('smile', 'priya'), lilyInner('smile', 'lily'), 'another look from the same kit');
  assert.ok(LOOK_NAMES.length >= 5 && LOOK_NAMES.every(n => lilyInner('smile', n).includes('<')));
  const r = WR('a5', { world: { asker: { name: 'Priya', role: 'new buyer', look: 'priya' } } });
  const cast = castScene('cast', r), text = JSON.stringify(cast);
  assert.doesNotMatch(text, /Lily/); assert.match(text, /And here is Priya, a new buyer who is learning/);
  assert.deepEqual(cast.card.data.people[2], { id: 'lily', name: 'Priya', role: 'new buyer', help: 'Asks the beginner questions you may be wondering.' });
  assert.match(JSON.stringify(castScene('cast', R())), /And here is Lily, a new analyst/, 'the default course is unchanged');
  const draft = { title: 'T', unit: 'U', asker, scenes: [{ id: 'a', narration: 'Hello.', mood: 'warm', soomy: { pose: 'wave' }, camera: 'room>teach', card: { type: 'define', data: { term: 'Loan', meaning: 'x' } } }] };
  const v = validateScript(draft);
  assert.deepEqual(v.script.asker, asker, 'the asker travels with the script');
  assert.equal(validateScript({ ...draft, asker: undefined }).script.asker, undefined);
  assert.equal(validateScript({ ...draft, asker: { name: 'Zed', look: 'nonsense' } }).script.asker.look, 'lily', 'an unknown look falls back');
});

test('an approved company at the start of a sentence is not a spelling mistake', () => {
  const r = WR(), script = { scenes: [scene({ narration: 'Northfield renews with Brightline. Meera Nair signs.', card: { type: 'define', data: { term: 'Renewal', meaning: 'Brightline keeps Northfield.' } } })] };
  assert.ok(spellProblems(script, '').length > 0, 'without the world the names look like typos');
  assert.deepEqual(spellProblems(script, worldText(r)), []);
});

// ---------------------------------------------------------------- F2, F3, F5, F6 (review of Dec 16)
test('a switch set in the world form decides a rule; without one, the plan\'s words do', () => {
  const on = rulesFromPlan({ ...PLAN, world: { rules: { noProductClaims: false, noExclamation: false } } }, { lessonId: 'les1' });
  assert.equal(on.noProductClaims, false, 'a course about one product can turn the vendor rule off');
  assert.equal(on.noExclamation, false);
  assert.equal(on.noMarketing, true, 'a rule with no switch is still read from the plan');
  assert.deepEqual(checkScene(scene({ narration: 'DocuSign CLM stores the contract.' }), on).filter(f => f.rule === 'product'), []);
});

test('a tone that asks FOR something does not switch on the rule against it', () => {
  const r = rulesFromPlan({ brief: { topic: 'T', tone: 'Lively. Use exclamation marks to keep energy up.' }, requirements: { avoid: ['Marketing language.'] }, lessons: [] }, {});
  assert.equal(r.noExclamation, false);
  assert.equal(r.noMarketing, true);
});

test('an unknown capitalised word is a warning, not a problem that costs a rewrite', () => {
  const r = R('les1');
  const f = checkScene(scene({ narration: 'The team sends it to Zorvath for a check.' }), r);
  assert.ok(f.some(x => x.text === 'Zorvath' && x.soft), 'flagged softly');
  const out = checkScript({ scenes: [scene({ narration: 'The team sends it to Zorvath for a check.' })] }, r);
  assert.equal(out.problems.some(p => /Zorvath/.test(p.message)), false);
  assert.ok(out.warnings.some(w => /Zorvath/.test(w)));
});

test('a longer mark that no admin approved keeps the lesson at 4 to 6 minutes and says so', () => {
  const plan = { ...PLAN, lessons: PLAN.lessons.map(l => (l.id === 'les1' ? { ...l, longer: { minutes: 10, reason: 'Long example.' } } : l)) };
  const r = rulesFromPlan(plan, { lessonId: 'les1' });
  assert.deepEqual(r.minutes, { min: 4, max: 6, target: 5, longer: false, requested: 10 });
  assert.equal(lengthScale(r), 1);
  const words = (n) => Array.from({ length: n }, () => 'word').join(' ') + '.';
  const long = lengthReport({ scenes: Array.from({ length: 10 }, (_, i) => ({ id: `s${i}`, narration: words(140) })) }, r);
  assert.equal(long.status, 'long');
  assert.match(long.message, /lessons run 4 to 6 minutes.*a 10-minute video was asked for and is not approved yet/);
});

test('a course with no sample dates never shows "Start date" on a contract page: the example date is taken out of prompts and dropped from cards', () => {
  const r = R();
  const spec = forCourse('{"heading":"Service Agreement","date":"1 March 2026","blocks":[]} and {"rows":[],"date":"1 March 2026"}', r);
  assert.equal(/Start date|1 March 2026/.test(spec), false, spec);
  assert.equal(forCourse('Service Agreement, 1 March 2026', r), 'Service Agreement, Start date', 'prose outside an example still reads neutrally');
  const anat = applyScene(scene({ narration: 'Here is the page.', card: { type: 'anatomy', data: { heading: 'Master Services Agreement', date: '1 March 2026', blocks: [{ id: 'b1', title: 'Parties', sub: 's' }] } } }), r);
  assert.equal(anat.scene.card.data.date, undefined); assert.equal(anat.scene.card.data.heading, 'Master Services Agreement');
  const story = applyScene(scene({ narration: 'Good question.', card: { type: 'story', data: { line: 'Why?', paper: { heading: 'Library Rules', date: 'Start date', rows: [] } } } }), r);
  assert.equal(story.scene.card.data.paper.date, undefined); assert.equal(story.scene.card.data.paper.heading, 'Library Rules');
  const free = rulesFromPlan({ ...PLAN, requirements: { ...PLAN.requirements, avoid: [] } }, { lessonId: 'les2' });
  if (!free.noRealDates) assert.equal(applyScene(scene({ narration: 'x', card: { type: 'anatomy', data: { heading: 'H', date: '1 March 2026', blocks: [] } } }), free).scene.card.data.date, '1 March 2026', 'a course that allows dates keeps them');
});

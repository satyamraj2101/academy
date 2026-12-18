import { test } from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { repairPlan, objectiveFloor, sceneRange, lessonReadiness, THIN_CHARS, SHORT_CHARS } from '../src/stage/plan-fix.mjs';
import { planProblems, planPrompt, writeChunkedScript } from '../src/stage/write-chunked.mjs';
import { flagsOf } from '../src/batch.mjs';
import { GOLD } from '../src/stage/show.mjs';
import { resetAiState } from '../src/ai.mjs';
import { resetSharedQuota } from '../src/shared-quota.mjs';

const realFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = realFetch; resetAiState(); resetSharedQuota(); });

const sc = (kind, objectives) => ({ kind, topic: `${kind} topic`, facts: 'facts', ...(objectives ? { objectives } : {}) });

// ---------------------------------------------------------------- repairing a plan
test('two quizzes side by side: the second moves down past a teaching scene, never past the recap', () => {
  const plan = { objectives: ['Define a', 'Name the b'], scenes: [sc('hook'), sc('define', [1]), sc('steps', [2]), sc('story', [1]), sc('quiz', [1]), sc('quiz', [2]), sc('bridge'), sc('recap', [1, 2])] };
  const { plan: fixed, notes } = repairPlan(plan);
  assert.deepEqual(fixed.scenes.map(s => s.kind), ['hook', 'define', 'steps', 'story', 'quiz', 'bridge', 'quiz', 'recap']);
  assert.equal(notes.length, 1); assert.match(notes[0], /moved the quiz at scene 6 after scene 7/);
  assert.deepEqual(planProblems(fixed, { minObjectives: 2 }), [], 'the repaired plan passes every rule');
  assert.equal(plan.scenes[5].kind, 'quiz', 'the original is not changed');
  assert.equal(plan.scenes[6].kind, 'bridge');
});

test('quizzes that cannot be separated are left to the planner, and a good plan is not touched', () => {
  const stuck = { objectives: ['Define a', 'Name the b', 'Apply the c'], scenes: [sc('hook'), sc('define', [1]), sc('steps', [2]), sc('story', [1]), sc('define', [3]), sc('quiz', [3]), sc('quiz', [1]), sc('recap', [1, 2, 3])] };
  const r = repairPlan(stuck);
  assert.deepEqual(r.plan.scenes.map(s => s.kind), stuck.scenes.map(s => s.kind), 'nothing after the quizzes to move past, and the scene before them teaches what the first one asks');
  assert.ok(planProblems(r.plan).some(p => /next to each other/.test(p)));
  const good = { objectives: ['Define a', 'Name the b', 'Apply the c'], scenes: [sc('hook'), sc('define', [1]), sc('steps', [2]), sc('quiz', [1]), sc('story', [3]), sc('quiz', [2, 3]), sc('bridge'), sc('recap', [1, 2, 3])] };
  assert.deepEqual(repairPlan(good), { plan: good, notes: [] });
});

test('two quizzes stuck right before the recap: the first moves earlier, past a scene that does not teach what it asks (real plans from the test lessons)', () => {
  const K = { H: 'hook', D: 'define', S: 'steps', Q: 'quiz', B: 'bridge', R: 'recap', T: 'story' };
  const plan = (spec) => ({ objectives: ['Objective number one', 'Objective number two', 'Objective number three'], scenes: spec.split(' ').map(x => sc(K[x[0]], x.slice(1).split('').filter(Boolean).map(Number))) });
  const letter = Object.fromEntries(Object.entries(K).map(([l, k]) => [k, l]));
  const kinds = (p) => p.scenes.map((s, i) => `${i + 1}${letter[s.kind]}${(s.objectives || []).join('')}`).join(' ');
  // from lesson 04: a bridge sits before the pair, so the first quiz swaps with it
  let r = repairPlan(plan('H D1 D2 T2 Q2 D3 B Q3 Q1 R123'));
  assert.equal(kinds(r.plan), '1H 2D1 3D2 4T2 5Q2 6D3 7Q3 8B 9Q1 10R123');
  assert.match(r.notes.join(' '), /moved the quiz at scene 8 before scene 7/);
  assert.deepEqual(planProblems(r.plan), []);
  // from lesson 07: the scene before teaches something else, so the quiz moves up past it
  r = repairPlan(plan('H D1 S2 B D3 Q1 Q3 R123'.replace('S2 B', 'T2 B')));
  assert.equal(kinds(r.plan), '1H 2D1 3T2 4B 5Q1 6D3 7Q3 8R123');
  assert.deepEqual(planProblems(r.plan), []);
  // the scene before teaches what the quiz asks about: it must not jump above it, so the planner decides
  r = repairPlan(plan('H D1 D2 T2 B D3 Q3 Q1 R123'));
  assert.equal(kinds(r.plan), '1H 2D1 3D2 4T2 5B 6D3 7Q3 8Q1 9R123');
  assert.ok(planProblems(r.plan).some(p => /next to each other/.test(p)));
  // a quiz is never pulled up above the third scene
  r = repairPlan(plan('H D1 B Q1 Q2 D3 D2 R123'));
  assert.ok(r.plan.scenes.every((s, i) => s.kind !== 'quiz' || i >= 3));
});

test('an objective that is taught but checked by no quiz is checked by the recap; objectives that do not exist are dropped', () => {
  const plan = { objectives: ['Define a', 'Name the b', 'Apply the c'], scenes: [sc('hook'), sc('define', [1, 9]), sc('steps', [2]), sc('story', [3]), sc('quiz', [1]), sc('bridge'), sc('quiz', [2]), sc('recap', [1])] };
  const { plan: fixed, notes } = repairPlan(plan);
  assert.deepEqual(fixed.scenes[1].objectives, [1], 'objective 9 does not exist');
  assert.deepEqual(fixed.scenes[7].objectives, [1, 3], 'objective 3 was taught by the story scene and asked about nowhere');
  assert.match(notes.join(' '), /recap now checks objective 3/);
  assert.deepEqual(planProblems(fixed), []);
  // an objective that is checked but taught by nobody is NOT papered over: that needs the planner
  const untaught = { objectives: ['Define a', 'Name the b', 'Apply the c'], scenes: [sc('hook'), sc('define', [1]), sc('steps', [2]), sc('story', [1]), sc('quiz', [1]), sc('bridge'), sc('quiz', [2]), sc('recap', [1, 2, 3])] };
  assert.ok(planProblems(repairPlan(untaught).plan).some(p => /objective 3 .* is not taught/.test(p)));
});

// ---------------------------------------------------------------- short lessons
test('a short lesson is asked for fewer objectives and fewer scenes, and the planner is told not to pad', () => {
  assert.equal(objectiveFloor(SHORT_CHARS - 1), 2); assert.equal(objectiveFloor(THIN_CHARS - 1), 2); assert.equal(objectiveFloor(THIN_CHARS), 3);
  assert.deepEqual(sceneRange(500), [8, 9]); assert.deepEqual(sceneRange(1000), [8, 11]); assert.deepEqual(sceneRange(3000), [10, 14]);
  const two = { objectives: ['Define a thing', 'Name its parts'], scenes: [sc('hook'), sc('define', [1]), sc('steps', [2]), sc('quiz', [1]), sc('story', [1]), sc('quiz', [2]), sc('bridge'), sc('recap', [1, 2])] };
  assert.ok(planProblems(two).some(p => /give 3 to 8 learning objectives/.test(p)), 'a long lesson still needs three');
  assert.deepEqual(planProblems(two, { minObjectives: 2 }), [], 'a short lesson may have two');
  const prompt = (chars) => planPrompt({ course: { title: 'c' }, module: { title: 'm' }, lesson: { title: 'l' }, source: { text: 'x'.repeat(chars) }, position: { first: false }, instruction: '', feedback: '' });
  assert.match(prompt(500), /OBJECTIVES: 2 to 8 things/); assert.match(prompt(500), /plan 8 to 9 scenes, about 4 to 6 minutes/); assert.match(prompt(500), /SHORT: plan only what it really teaches/);
  assert.match(prompt(3000), /OBJECTIVES: 3 to 8 things/); assert.match(prompt(3000), /plan 10 to 14 scenes, about 4 to 6 minutes/); assert.doesNotMatch(prompt(3000), /SHORT/);
});

test('how ready the lesson text is, in plain words', () => {
  assert.equal(lessonReadiness(50).level, 'too-little'); assert.match(lessonReadiness(50).message, /Write the lesson first/);
  assert.equal(lessonReadiness(500).level, 'very-short'); assert.match(lessonReadiness(500).message, /500 characters/);
  assert.equal(lessonReadiness(743).level, 'short');
  assert.deepEqual(lessonReadiness(5000), { level: 'ok', chars: 5000, message: '' });
});

// ---------------------------------------------------------------- the writer end to end, with mocked replies
const LESSON = { title: 'How a loan works', content_type: 'blocks', sections: [{ section_type: 'markdown', content: 'A loan is permission to use something for a set time and then give it back. A library lends a book, and the borrower returns it by the end date. Borrowing has three steps: find the book in the catalogue, borrow it at the desk, and return it by the end date. The library is the lender and the student is the borrower. A late return can mean a small fee, and a loan that is never returned is no longer a loan.' }] };
const QUIZ = { quiz: { question: 'A book due in two weeks is still at home on day 20. What has happened?', options: ['The loan has ended', 'The library lost it', 'The book is a gift'], answer: 0, explanation: 'A loan ends on its end date, so after it the book is late. A late book never becomes a gift.' } };
const ENV = { AI_RETRY_BASE_MS: '1', AI_SHARED_QUOTA: 'off', AI_NO_REVIEW: '1', AI_SCRIPT: 'groq:openai/gpt-oss-120b', AI_SCRIPT_STRONG: '', GROQ_API_KEY: 'k', AI_REGISTRY: 'off', AI_LIMITS: JSON.stringify({ groq: { rpm: 100000, tpm: 1e9, rpd: 1e9, concurrency: 8 } }), AI_MAX_WAIT_MS: '20000' };
const run = (env = ENV) => writeChunkedScript({ course: { title: 'Everyday promises' }, module: { title: 'Unit 1: Loans' }, lesson: LESSON, position: { n: 3, total: 16, first: false, prev: 'Libraries', next: 'Fees' } }, { env });
const reply = (obj) => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(obj) } }], usage: { prompt_tokens: 10, completion_tokens: 10 } }), { status: 200 });

test('a plan with two quizzes side by side and two objectives for a short lesson is repaired in code: one planning call, no retries, and the stats say what happened', async () => {
  const badPlan = { title: 'How a loan works', objectives: ['Define a loan', 'Name the three steps of a loan'], scenes: [sc('hook'), sc('define', [1]), sc('steps', [2]), sc('story', [1]), sc('quiz', [1]), sc('quiz', [2]), sc('bridge'), sc('recap', [1, 2])] };
  let planCalls = 0, sceneCalls = 0;
  globalThis.fetch = async (u, init) => {
    const asked = JSON.parse(init.body).messages.map(m => m.content).join('\n');
    if (/You plan ONE lesson video/.test(asked)) { planCalls++; return reply(badPlan); }
    sceneCalls++;
    if (/You write ONE question/.test(asked)) return reply(QUIZ);
    const kind = /THIS SCENE: kind "(\w+)"/.exec(asked)?.[1];
    return reply(GOLD[kind]);
  };
  const r = await run();
  assert.equal(planCalls, 1, 'before: the planner was asked again and again until it gave up');
  assert.match(r.planNotes.join(' '), /moved the quiz at scene 6/);
  assert.deepEqual(r.plan.scenes.map(s => s.kind), ['hook', 'define', 'steps', 'story', 'quiz', 'bridge', 'quiz', 'recap']);
  assert.equal(r.readiness.level, 'very-short'); assert.match(r.readiness.message, /characters/);
  assert.equal(r.stats.calls, planCalls + sceneCalls); assert.ok(r.stats.calls >= 9);
  assert.deepEqual(r.stats.stages.map(s => s.name), ['plan', 'write', 'check', 'review']);
  assert.ok(r.stats.byModel['groq:openai/gpt-oss-120b'].calls >= 9);
  assert.deepEqual(r.blocking, []);
  const flags = flagsOf({ script: r.script, review: r.review, warnings: r.warnings, minutes: 5, plan: r.plan, blocking: r.blocking, readiness: r.readiness });
  assert.ok(flags.some(f => f.level === 'info' && /very short/.test(f.text)), 'the creator is told the text is thin');
});

test('a scene the writer can never make match its card no longer throws the whole script away: it is kept, with a blocking flag', async () => {
  const goodPlan = { title: 'How a loan works', objectives: ['Define a loan', 'Name the three steps of a loan', 'Explain the two sides of a loan'], scenes: [sc('hook'), sc('define', [1]), sc('steps', [2]), sc('quiz', [1]), sc('story', [3]), sc('quiz', [2]), sc('bridge'), sc('recap', [1, 2, 3])] };
  const badSteps = { ...GOLD.steps, narration: `${GOLD.steps.narration} The sixth step is the return.` };       // counts to "sixth"; the card shows only its own panels
  globalThis.fetch = async (u, init) => {
    const asked = JSON.parse(init.body).messages.map(m => m.content).join('\n');
    if (/You plan ONE lesson video/.test(asked)) return reply(goodPlan);
    if (/You write ONE question/.test(asked)) return reply(QUIZ);
    const kind = /THIS SCENE: kind "(\w+)"/.exec(asked)?.[1];
    return reply(kind === 'steps' ? badSteps : GOLD[kind]);
  };
  const r = await run();
  assert.ok(r.script.scenes.length >= 8, 'the script exists');
  assert.ok(r.blocking.length >= 1 && r.blocking.every(b => /sixth/.test(b)), 'the open problem is named');
  assert.deepEqual(r.review.blocking, r.blocking);
  const flags = flagsOf({ script: r.script, review: r.review, warnings: r.warnings, minutes: 5, plan: r.plan, blocking: r.blocking, readiness: r.readiness });
  assert.ok(flags.filter(f => f.level === 'block').length >= 1);
  assert.ok(!flags.some(f => /manual look/.test(f.text)), 'the same problem is not listed twice');
  assert.ok(r.stats.calls > 9, 'the writer really tried again before giving up');
});

test('a script that cannot be drawn at all is still a failure, and the failure carries what it did', async () => {
  globalThis.fetch = async () => new Response('{"error":"nope"}', { status: 500 });
  await assert.rejects(run({ ...ENV, AI_RETRY_BASE_MS: '1' }), (e) => e.stats && typeof e.stats.calls === 'number' && /plan|AI|provider/i.test(e.message));
});

// ---------------------------------------------------------------- flags
test('blocking flags and a thin-lesson note come first and are not repeated', () => {
  const f = flagsOf({ script: { scenes: [{ quiz: { question: 'q' } }, { quiz: { question: 'q' } }] }, review: {}, warnings: ['scene needed a manual look: s2-steps: x', 'the script was not reviewed by a second model: y'], blocking: ['scene 3 (s3-steps): Soomy counts up to "sixth" but the card shows only 4 items'], readiness: { level: 'short', message: 'The lesson text is short (900 characters).' } });
  assert.equal(f[0].level, 'block'); assert.match(f[0].text, /sixth/);
  assert.ok(f.some(x => x.level === 'info' && /900 characters/.test(x.text)));
  assert.ok(!f.some(x => /manual look/.test(x.text)), 'a blocking flag replaces the manual-look warning');
  assert.ok(f.some(x => /not reviewed/.test(x.text)), 'other warnings stay');
  assert.equal(flagsOf({ script: { scenes: [{ quiz: {} }, { quiz: {} }] }, review: {}, readiness: { level: 'ok', message: '' } }).length, 0);
});

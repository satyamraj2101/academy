// The teaching-quality layer: learning objectives and coverage, the worked examples, the recall pause, and the cross-model reviewer.
import test from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { resetSharedQuota } from '../src/shared-quota.mjs';
import { resetAiState } from '../src/ai.mjs';
import { planProblems, buildScene, structuralProblems, scenePrompt, quizPrompt } from '../src/stage/write-chunked.mjs';
import { GOLD } from '../src/stage/show.mjs';
import { auditScript } from '../src/stage/audit.mjs';
import { parseReview, needsRewrite, reviewScenes, reviewPrompt, summarize, brief } from '../src/stage/review.mjs';

const realFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = realFetch; resetAiState(); resetSharedQuota(); });

const spec = (kind, objectives = []) => ({ kind, topic: `topic of ${kind}`, facts: '', mood: 'warm', objectives });
const goodPlan = () => ({
  title: 'T', objectives: ['Define a contract', 'Name the four elements', 'Identify the parties'],
  scenes: [spec('hook'), spec('define', [1]), spec('steps', [2]), spec('quiz', [1, 2]), spec('anatomy', [3]), spec('story', [3]), spec('quiz', [3]), spec('bridge'), spec('define', [1]), spec('recap', [1, 2, 3])],
});

test('a plan must list objectives, teach each one, and check each one', () => {
  assert.deepEqual(planProblems(goodPlan()), []);
  const none = goodPlan(); delete none.objectives;
  assert.ok(planProblems(none).some(p => /learning objectives/.test(p)));
  const untaught = goodPlan(); untaught.objectives.push('Compare a loan with a gift');
  const p = planProblems(untaught);
  assert.ok(p.some(x => /objective 4 .* is not taught by any scene/.test(x)), p.join('\n'));
  assert.ok(p.some(x => /objective 4 is never checked/.test(x)), p.join('\n'));
  const oneQuiz = goodPlan(); oneQuiz.scenes[6] = spec('define', [3]);
  assert.ok(planProblems(oneQuiz).some(x => /2 or 3 "quiz" scenes/.test(x)));
  const taughtOnlyByRecap = goodPlan(); taughtOnlyByRecap.scenes[4] = spec('anatomy', []); taughtOnlyByRecap.scenes[5] = spec('story', []);
  assert.ok(planProblems(taughtOnlyByRecap).some(x => /objective 3 .* is not taught by any scene/.test(x)), 'being checked is not the same as being taught');
});

test('the scene prompt carries the teaching rules, the objectives and a worked example from another topic', () => {
  const plan = goodPlan(), source = { text: 'LESSON BODY' };
  const prompt = scenePrompt({ spec: plan.scenes[1], n: 2, total: 10, plan, prevText: '', source, feedback: '', position: { n: 3, total: 16, first: false, prev: 'A', next: 'B' } });
  assert.match(prompt, /HOW A GOOD LESSON TEACHES/);
  assert.match(prompt, /THE LESSON'S LEARNING OBJECTIVES:\n1\. Define a contract/);
  assert.match(prompt, /IT HELPS THE STUDENT TO: Define a contract/);
  assert.match(prompt, /NOTHING to do with your lesson/);
  assert.match(prompt, /library loan|Loan/);
  const quiz = quizPrompt({ spec: plan.scenes[3], n: 4, total: 10, plan, source, feedback: '' });
  assert.match(quiz, /APPLY the idea to a short, concrete situation/);
  assert.match(quiz, /why the most tempting wrong one is not/);
  assert.match(quiz, /It checks: Define a contract \/ Name the four elements/);
});

test('every worked example is a valid scene that passes the same checks the writer applies', () => {
  for (const kind of ['hook', 'define', 'steps', 'anatomy', 'timeline', 'story', 'bridge', 'recap']) {
    const sc = { id: 's1', focus: kind === 'bridge' ? 'soomy' : 'screen', ...GOLD[kind], camera: 'teach' };
    assert.deepEqual(structuralProblems(sc, { kind }), [], `${kind}: structure`);
    const { problems } = auditScript({ title: 'x', unit: '', scenes: [sc] }, { scenesOnly: true, firstLesson: kind === 'hook', lessonTitle: 'How a loan works' });
    assert.deepEqual(problems, [], `${kind}: audit`);
  }
  assert.ok(!GOLD.anatomy.card.data.blocks.some(b => /clm|contract/i.test(b.title)), 'the examples carry no course facts');
});

test('a bridge scene is a recall pause: the video holds for a few seconds', () => {
  const sc = buildScene({ narration: 'Pause. Say it out loud. The answer is a loan. Next we see the sides.', mood: 'warm', soomy: { pose: 'rest' } }, spec('bridge'), 8);
  assert.equal(sc.pause, 4);
  assert.equal(buildScene({ narration: 'x', card: null }, spec('define', [1]), 2).pause, undefined);
});

test('the reviewer reply is cleaned: unknown scenes, bad scores and thin answers are dropped, never guessed', () => {
  const reply = JSON.stringify({ scenes: [
    { n: 1, scores: { accuracy: 5, clarity: 4, concreteness: 4, flow: 4, focus: 4, alignment: 5 }, issues: [], fix: '' },
    { n: 2, scores: { accuracy: 2, clarity: 4, concreteness: 3, flow: 9, focus: 4, alignment: 4 }, issues: ['invents a price'], fix: 'Remove the price and describe the exchange in words.' },
    { n: 9, scores: { accuracy: 5, clarity: 5, concreteness: 5, flow: 5, focus: 5, alignment: 5 } },
    { n: 3, scores: { accuracy: 5 } },
  ] });
  const rows = parseReview(reply, 0, 4);
  assert.deepEqual(rows.map(r => r.n), [1, 2], 'scene 9 is outside this batch and scene 3 has too few scores');
  assert.equal(rows[1].scores.flow, 5, 'a score is kept inside 1 to 5');
  assert.equal(rows[1].min, 2);
  assert.equal(needsRewrite(rows[0]), false);
  assert.equal(needsRewrite(rows[1]), true);
  assert.equal(needsRewrite({ min: 2, fix: '' }), false, 'a low score with no instruction cannot be acted on');
  assert.deepEqual(parseReview('not json', 0, 4), []);
  assert.deepEqual(summarize(rows).weak, [2]);
  assert.equal(summarize(rows).avg.accuracy, 3.5);
});

test('the reviewer reads four scenes at a time, with the lesson text and the rubric, from a model that is not the writer', async () => {
  const seen = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body), prompt = body.messages[0].content;
    seen.push({ url: String(url), prompt });
    const m = /"n":(\d+),"kind"/g, ns = [...prompt.matchAll(m)].map(x => Number(x[1]));
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ scenes: ns.map(n => ({ n, scores: { accuracy: 4, clarity: 4, concreteness: 4, flow: 4, focus: 4, alignment: 4 }, issues: [], fix: '' })) }) } }] }), { status: 200 });
  };
  const scenes = Array.from({ length: 6 }, (_, i) => ({ id: `s${i + 1}`, narration: `Narration ${i + 1}. It ends here.`, card: { type: 'define', data: { term: `T${i}` } } }));
  const kinds = scenes.map(() => 'define');
  const plan = goodPlan();
  const env = { AI_RETRY_BASE_MS: '1', AI_SHARED_QUOTA: 'off', AI_JUDGE: 'deepinfra:openai/gpt-oss-120b', DEEPINFRA_API_KEY: 'k' };
  const rows = await reviewScenes({ lessonTitle: 'L', source: { text: 'LESSON BODY' }, plan, scenes, kinds, env });
  assert.equal(seen.length, 2, 'six scenes are two calls of four and two');
  assert.deepEqual(rows.map(r => r.n), [1, 2, 3, 4, 5, 6]);
  assert.match(seen[0].prompt, /strict reviewer/);
  assert.match(seen[0].prompt, /LESSON BODY/);
  assert.match(seen[1].prompt, /The scene before the first one below ends with: "It ends here\."/);
  assert.match(seen[0].url, /deepinfra/);
  assert.equal(brief({ narration: 'x', quiz: { question: 'q' } }, 1, 'quiz').quiz.question, 'q');
  assert.ok(reviewPrompt({ lessonTitle: 'L', source: { text: 's' }, plan, scenes, kinds, from: 0, to: 2 }).includes('"n":1'));
});

test('a reviewer that answers with a bare list is understood, and a short reply is asked for again', async () => {
  const one = (n) => ({ n, scores: { accuracy: 4, clarity: 4, concreteness: 4, flow: 4, focus: 4 }, issues: [], fix: '' });
  assert.deepEqual(parseReview(JSON.stringify([one(1), one(2)]), 0, 4).map(r => r.n), [1, 2], 'a bare list');
  let calls = 0;
  globalThis.fetch = async () => { calls++; const rows = calls === 1 ? [one(1)] : [one(1), one(2), one(3)]; return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(rows) } }] }), { status: 200 }); };
  const scenes = [1, 2, 3].map(i => ({ id: 's' + i, narration: 'Text ' + i + '.', card: { type: 'define', data: { term: 'T' } } }));
  const env = { AI_RETRY_BASE_MS: '1', AI_SHARED_QUOTA: 'off', AI_JUDGE: 'deepinfra:openai/gpt-oss-120b', DEEPINFRA_API_KEY: 'k' };
  const rows = await reviewScenes({ lessonTitle: 'L', source: { text: 'B' }, plan: { objectives: [] }, scenes, kinds: ['define', 'define', 'define'], env });
  assert.equal(calls, 2, 'the first reply covered 1 of 3 scenes, so it was asked again');
  assert.deepEqual(rows.map(r => r.n), [1, 2, 3]);
});

import { inventedNames } from '../src/stage/spell.mjs';
test('invented names are caught, a hook that pastes an objective is caught, and a story is measured as it is heard', () => {
  assert.deepEqual(inventedNames('Acme Corp is buying office supplies. Which element is missing?', 'A contract has parties. A cleaning company signs.'), ['Acme Corp']);
  assert.deepEqual(inventedNames('John signs for the company.', 'A signatory signs for a party.'), ['John']);
  assert.deepEqual(inventedNames('John signs for the company.', 'John is the signatory in the lesson.'), [], 'a name the lesson itself uses is fine');
  assert.deepEqual(inventedNames('A supplier appears under three spellings. Company A signs.', 'A supplier is a party.'), []);
  const hook = (n) => ({ id: 's1', mood: 'warm', soomy: { pose: 'wave' }, narration: n, card: { type: 'hook', data: { title1: 'What is a', title2: 'contract?', learn: ['What a contract is', 'Who signs it'], paper: { heading: 'Service Agreement' }, chip: { label: 'Everyday contract', title: 'Phone plan', line: '12 months · 20 a month' } } }, cues: [] });
  const audit = (n) => auditScript({ title: 'x', unit: '', scenes: [hook(n)] }, { scenesOnly: true }).problems.filter(p => /reads wrongly aloud/.test(p));
  assert.equal(audit("Hello, I'm Soomy, and welcome to SpotCLM Academy. First you will see Identify the parties in a contract, then you will learn Explain the roles.").length, 1);
  assert.equal(audit("Hello, I'm Soomy, and welcome to SpotCLM Academy. First you will see what a contract is. Then you will learn who signs it.").length, 0);
  const story = { kind: 'story' };
  const sc = buildScene({ narration: 'A stakeholder cares about a deal. Lily wonders why a stakeholder cares when they do not sign. Why does a stakeholder care if they do not sign? Finance wants to know the cost of the deal. Security wants to know where the data goes. Both need the facts.', card: { type: 'story', data: { line: 'Why does a stakeholder care if they do not sign?', paper: { heading: 'Service Agreement', rows: [{ id: 'r1', color: 'blue', text: 'Role', chip: 'Role' }] } } } }, story, 5);
  assert.ok(structuralProblems(sc, story).some(p => /only [0-9]+ words/.test(p)), 'once the sentences that read her question are taken out, the story is too short');
});

import { writeChunkedScript } from '../src/stage/write-chunked.mjs';

const LOAN_LESSON = { title: 'How a loan works', content_type: 'blocks', sections: [{ section_type: 'markdown', content: 'A loan is permission to use something for a set time and then give it back. A library lends a book, and the borrower returns it by the end date. Borrowing has three steps: find the book in the catalogue, borrow it at the desk, and return it. A library card has a member, a number and an expiry. A loan over three weeks has a reminder and a grace period. The library owns the book and the borrower may not keep it. A loan always has two sides, the lender and the borrower. Merge duplicate catalogue records.' }] };
const loanParts = () => {
  const spec = (kind, n, raw) => buildScene(raw, { kind }, n);
  const quiz = (n, q) => spec('quiz', n, { quiz: { question: q, options: ['The loan has ended', 'The library lost it', 'The book is a gift'], answer: 0, explanation: 'A loan ends on its end date, so after it the book is late. A late book never becomes a gift.' } });
  return [spec('hook', 1, GOLD.hook), spec('define', 2, GOLD.define), spec('steps', 3, GOLD.steps), quiz(4, 'A book due in two weeks is still at home on day 20. What has happened?'), spec('story', 5, GOLD.story), quiz(6, 'A student keeps a library book after the end date. What is true?'), spec('bridge', 7, GOLD.bridge), spec('recap', 8, GOLD.recap)];
};
const loanPlan = () => ({ title: 'How a loan works', objectives: ['Define a loan', 'Name the three steps of a loan', 'Explain the two sides of a loan'], scenes: [spec('hook'), spec('define', [1]), spec('steps', [2]), spec('quiz', [2]), spec('story', [3]), spec('quiz', [3]), spec('bridge'), spec('recap', [1, 2, 3])] });

test('a revision rewrites only the scene the creator commented on, with the comment, and keeps every other scene exactly', async () => {
  const prompts = [];
  const rewritten = { ...GOLD.define, narration: GOLD.define.narration.replace('Here is the first idea on the screen: a loan.', 'Here is the first idea, said another way.'), cues: GOLD.define.cues };
  globalThis.fetch = async (u, init) => { prompts.push(JSON.parse(init.body).messages[0].content); return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(rewritten) } }] }), { status: 200 }); };
  const parts = loanParts(), before = JSON.stringify(parts);
  const env = { AI_RETRY_BASE_MS: '1', AI_SHARED_QUOTA: 'off', AI_NO_REVIEW: '1', AI_SCRIPT: 'groq:openai/gpt-oss-120b', AI_SCRIPT_STRONG: '', GROQ_API_KEY: 'k' };
  const r = await writeChunkedScript({ course: { title: 'Everyday promises' }, module: { title: 'Unit 1: Loans' }, lesson: LOAN_LESSON, position: { n: 3, total: 16, first: false, prev: 'Libraries', next: 'Fees' } },
    { env, extraFacts: 'The library in our example is a school library with 3 000 books.', resume: { plan: loanPlan(), parts, rewrite: new Map([[1, '- The course creator asked for this change: use a clearer, shorter first sentence.']]) } });
  assert.equal(JSON.stringify(parts), before, 'the input was not changed');
  assert.equal(prompts.length, 1, 'one scene was written again, nothing else');
  assert.match(prompts[0], /use a clearer, shorter first sentence/, 'the comment of the creator is in the prompt');
  assert.match(prompts[0], /CREATOR NOTES/, 'the notes of the creator are part of the source');
  assert.match(prompts[0], /school library with 3 000 books/);
  const narr = r.script.scenes.map(s => s.narration);
  assert.match(narr[1], /Here is the first idea, said another way./, 'the commented scene has the new text');
  for (const i of [0, 2, 4, 6, 7]) assert.equal(narr[i + (i > 1 ? 0 : 0)], parts[i].narration, 'scene ' + (i + 1) + ' is unchanged');
  assert.equal(r.parts.length, 8, 'the written scenes are returned so a later revision can start from them');
  assert.equal(r.review.skipped, 'switched off (AI_NO_REVIEW)');
  assert.ok(r.extraChars > 20);
});

test('in a revision the reviewer may send back only the scenes the creator commented on; another weak scene is left alone and flagged', async () => {
  const rewritten = { ...GOLD.define, narration: GOLD.define.narration.replace('Here is the first idea on the screen: a loan.', 'Here is the first idea, said another way.'), cues: GOLD.define.cues };
  const low = { accuracy: 1, clarity: 1, concreteness: 1, flow: 1, focus: 1 }, fine = { accuracy: 5, clarity: 5, concreteness: 5, flow: 5, focus: 5 };
  let writerCalls = 0;
  globalThis.fetch = async (u, init) => {
    const isWriter = /groq/.test(String(u));
    if (isWriter) { writerCalls++; return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(rewritten) } }] }), { status: 200 }); }
    const asked = JSON.parse(init.body).messages.map(m => m.content).join('\n');
    const rows = [1, 2, 3, 4, 5, 6, 7, 8].map(n => ({ n, scores: n <= 2 ? low : fine, issues: n <= 2 ? ['weak'] : [], fix: n <= 2 ? 'Improve it.' : '' }));
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(/"n":1/.test(asked) ? rows : { summary: 'ok', coverage: [], repeats: [], order: [] }) } }] }), { status: 200 });
  };
  const parts = loanParts();
  const env = { AI_RETRY_BASE_MS: '1', AI_SHARED_QUOTA: 'off', AI_SCRIPT: 'groq:openai/gpt-oss-120b', AI_SCRIPT_STRONG: '', GROQ_API_KEY: 'k', AI_WINDOW_MS: '20', AI_JUDGE: 'deepinfra:openai/gpt-oss-120b', DEEPINFRA_API_KEY: 'k' };
  const r = await writeChunkedScript({ course: { title: 'Everyday promises' }, module: { title: 'Unit 1: Loans' }, lesson: LOAN_LESSON, position: { n: 3, total: 16, first: false, prev: 'Libraries', next: 'Fees' } },
    { env, resume: { plan: loanPlan(), parts, rewrite: new Map([[1, '- The course creator asked for this change: shorter.']]) } });
  assert.equal(r.script.scenes[0].narration, parts[0].narration, 'scene 1 was rated low too, but the creator did not comment on it, so it is unchanged');
  assert.ok(writerCalls >= 1 && writerCalls <= 2, `only the commented scene was written (${writerCalls} writer calls)`);
  assert.ok(r.review.scenes.some(s => s.n === 1), 'the low score of scene 1 is still reported for the creator to see');
});

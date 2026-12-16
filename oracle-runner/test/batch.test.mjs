// The batch queue: lesson ranges, the approval gate, the review pack, and the guarantees that make a batch safe to leave running.
import test from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseLessons, lessonDir, loadState, saveState, estimateMinutes, flagsOf, approve, buildable, estimateCost, renderPack, SAFE_SCRIPT, SAFE_STRONG, SAFE_JUDGE } from '../src/batch.mjs';
import { routeFor } from '../src/ai.mjs';
import { withDifferentJudge, familyOf } from '../src/stage/review.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'batch-'));
const lesson = (n, status, extra = {}) => ({ n, lessonId: `id${n}`, title: `Lesson ${n}`, status, scriptFile: status === 'pending' ? undefined : `L0${n}/script.json`, ...extra });

test('lesson ranges: single numbers, ranges, "all", and clear errors', () => {
  assert.deepEqual(parseLessons('4-6,9', 16), [4, 5, 6, 9]);
  assert.deepEqual(parseLessons('9,4,4', 16), [4, 9]);
  assert.deepEqual(parseLessons('all', 3), [1, 2, 3]);
  assert.deepEqual(parseLessons('', 16), []);
  assert.throws(() => parseLessons('4-', 16), /not a lesson number/);
  assert.throws(() => parseLessons('6-4', 16), /not a valid range/);
  assert.throws(() => parseLessons('20', 16), /only 16 lessons/);
});

test('the gate: only approved lessons are built, and a refusal says why', () => {
  const st = { lessons: { 4: lesson(4, 'written'), 5: lesson(5, 'approved'), 6: lesson(6, 'built'), 7: lesson(7, 'failed'), 8: lesson(8, 'writing') } };
  assert.deepEqual(buildable(st).ok, [5]);
  const asked = buildable(st, [4, 5, 6, 9]);
  assert.deepEqual(asked.ok, [5]);
  assert.match(asked.refused.find(r => r.n === 4).why, /must be approved first/);
  assert.match(asked.refused.find(r => r.n === 6).why, /already built/);
  assert.match(asked.refused.find(r => r.n === 9).why, /not written/);
});

test('approving: a written lesson can be approved, an unwritten or half-done one cannot', () => {
  const st = { lessons: { 4: lesson(4, 'written'), 5: lesson(5, 'writing'), 6: lesson(6, 'approved'), 7: lesson(7, 'pending'), 8: lesson(8, 'failed') } };
  const r = approve(st, [4, 5, 6, 7, 8, 9], 'Satyam', '2026-12-05T00:00:00Z');
  assert.deepEqual(r.done, [4, 8], 'a failed build with its script can be approved again');
  assert.equal(st.lessons[4].status, 'approved');
  assert.equal(st.lessons[4].approvedBy, 'Satyam');
  assert.deepEqual(r.skipped.map(s => s.n), [5, 6, 7, 9]);
  assert.match(r.skipped.find(s => s.n === 6).why, /already approved/);
  assert.match(r.skipped.find(s => s.n === 9).why, /not been written/);
});

test('the cost estimate and the length estimate', () => {
  assert.equal(estimateCost(13), 9.1);
  const scene = (w, extra = {}) => ({ narration: Array(w).fill('word').join(' '), ...extra });
  const m = estimateMinutes({ scenes: [scene(100), scene(100), { quiz: { question: 'q' }, narration: 'Quiz time!' }, scene(60, { pause: 4 })] });
  assert.ok(m > 1 && m < 3, `about ${m} minutes`);
  assert.equal(estimateMinutes({ scenes: [] }), 0);
});

test('what a person should look at first', () => {
  const quiz = (n) => Array.from({ length: n }, () => ({ quiz: { question: 'q' } }));
  const f = flagsOf({ script: { scenes: [...quiz(1)] }, minutes: 3.2, review: { skipped: 'no reviewer', summary: { weak: [2, 5] }, lesson: { coverage: [{ objective: 3, taught: true, checked: false }], repeats: ['scene 4 repeats scene 2'], order: [] } }, warnings: ['scene needed a manual look: s3'] });
  const text = f.map(x => x.text).join(' | ');
  assert.match(text, /short: about 3.2 minutes/);
  assert.match(text, /not reviewed by a second model/);
  assert.match(text, /low: #2, #5/);
  assert.match(text, /objective 3 not fully taught or checked/);
  assert.match(text, /fewer than 2 quiz/);
  assert.match(text, /manual look/);
  assert.ok(f.some(x => x.level === 'info' && /repeats/.test(x.text)));
  assert.deepEqual(flagsOf({ script: { scenes: quiz(2) }, minutes: 5.5, review: { summary: { weak: [] }, lesson: { coverage: [{ objective: 1, taught: true, checked: true }] } }, warnings: [] }), []);
});

test('state is saved whole and read back; a missing state is an empty one', () => {
  const dir = tmp();
  assert.deepEqual(loadState(dir, 'c1', 'Course').lessons, {});
  const st = loadState(dir, 'c1', 'Course'); st.lessons[4] = lesson(4, 'written'); saveState(dir, st);
  assert.equal(loadState(dir).lessons[4].title, 'Lesson 4');
  assert.ok(!fs.existsSync(path.join(dir, 'state.json.tmp')), 'no temporary file is left behind');
});

test('the review pack lists every lesson with its scenes, quizzes, objectives and the reviewer\'s notes', () => {
  const dir = tmp();
  const st = { courseId: 'c1', courseTitle: 'Intro', lessons: { 4: lesson(4, 'written', { minutes: 6.1, scenes: 2, reviewOverall: 4.3, flags: [{ level: 'warn', text: 'short: about 4 minutes' }] }) } };
  const d = lessonDir(dir, 4); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'script.json'), JSON.stringify({ scenes: [
    { narration: 'A contract is a written promise.', card: { type: 'define', data: { term: 'Contract', meaning: 'A promise' } } },
    { quiz: { question: 'What is a contract?', options: ['A promise', 'A gift', 'A bill'], answer: 0, explanation: 'It is a written promise.' } },
  ] }));
  fs.writeFileSync(path.join(d, 'review.json'), JSON.stringify({ plan: { objectives: ['Define a contract'] }, review: { scenes: [{ n: 1, min: 3, fix: 'Add one everyday example.' }], lesson: { summary: 'Covers the objective.' } } }));
  const md = renderPack(dir, st);
  assert.match(md, /# Review pack: Intro/);
  assert.match(md, /\| 4 \| Lesson 4 \| written \| 6.1 \| 2 \| 4.3 \| 1 \|/);
  assert.match(md, /## Lesson 4: Lesson 4/);
  assert.match(md, /Look at first/);
  assert.match(md, /1\. Define a contract/);
  assert.match(md, /A contract is a written promise\./);
  assert.match(md, /On screen:\* Contract · A promise/);
  assert.match(md, /\*\*Question:\*\* What is a contract\?/);
  assert.match(md, /\*\*✔\*\* A promise/);
  assert.match(md, /Reviewer: Add one everyday example\./);
  assert.match(md, /Whole-lesson review:\*\* Covers the objective\./);
  assert.match(md, /Nothing is built until a lesson is approved/);
});

test('a batch never includes our own rented GPU model in the free chains', () => {
  const env = { GEMINI_API_KEY: 'g', CF_ACCOUNT_ID: 'a', CF_API_TOKEN: 't', GROQ_API_KEY: 'q', MODAL_LLM_URL: 'https://m', MODAL_LLM_KEY: 'k' };
  for (const [role, chain] of [['script', SAFE_SCRIPT], ['script_strong', SAFE_STRONG], ['judge', SAFE_JUDGE]]) {
    assert.ok(!chain.includes('modal'), `${role} chain`);
    const route = routeFor(role, { ...env, [`AI_${role.toUpperCase()}`]: chain });
    assert.ok(route.length > 0 && route.every(e => e.provider !== 'modal'), `${role} route`);
  }
  assert.ok(!routeFor('script', env).some(e => e.provider === 'modal'), 'the default chain no longer includes it: nothing can start the rented GPU by surprise');
  assert.ok(routeFor('script', { ...env, AI_SCRIPT: 'modal:llm' }).some(e => e.provider === 'modal'), 'but it can still be asked for by name');
});

test('the reviewer is chosen from a family other than the one that wrote the scenes', () => {
  const env = { CF_ACCOUNT_ID: 'a', CF_API_TOKEN: 't', GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q', AI_JUDGE: SAFE_JUDGE };
  assert.equal(familyOf('cloudflare', '@cf/openai/gpt-oss-120b'), 'openai-oss');
  assert.equal(familyOf('gemini', 'gemini-3.1-flash-lite'), 'google');
  const afterOss = withDifferentJudge(env, new Map([['cloudflare:@cf/openai/gpt-oss-120b', 9], ['gemini:gemini-3.1-flash-lite', 2]]));
  assert.equal(afterOss.AI_JUDGE, 'gemini:gemini-3.5-flash-lite', 'gpt-oss wrote most, so a Google model reviews');
  const afterGoogle = withDifferentJudge(env, new Map([['gemini:gemini-3.1-flash-lite', 10]]));
  assert.ok(!/gemini/.test(afterGoogle.AI_JUDGE) && /gpt-oss/.test(afterGoogle.AI_JUDGE), 'Gemini wrote it, so gpt-oss reviews');
  assert.equal(withDifferentJudge(env, new Map()), env, 'nothing known: unchanged');
  const only = { GEMINI_API_KEY: 'g', AI_JUDGE: 'gemini:gemini-3.5-flash-lite' };
  assert.equal(withDifferentJudge(only, new Map([['gemini:gemini-3.1-flash-lite', 5]])).AI_JUDGE, 'gemini:gemini-3.5-flash-lite', 'if no other family is connected the chain is kept');
});

test('reviewers are tried in stages: other family, then the whole free chain, then our own paid model; the review says which answered', async () => {
  const { judgeWithFallback } = await import('../src/stage/review.mjs');
  const A = { id: 'independent' }, B = { id: 'free-whole' }, C = { id: 'paid' };
  const spent = Object.assign(new Error('AI capacity for "judge" is used up for now (cloudflare: daily limit)'), { code: 'AI_EXHAUSTED' });
  const stages = [{ env: A, kind: 'independent' }, { env: B, kind: 'same-family' }, { env: C, kind: 'paid' }];

  // stage 1 spent -> stage 2 answers; told once; later calls start at stage 2
  let told = []; let seen = [];
  let judged = judgeWithFallback(stages, (kind, why) => told.push([kind, why]));
  assert.equal(await judged(async (e) => { seen.push(e.id); if (e === A) throw spent; return 'scored'; }), 'scored');
  assert.deepEqual(seen, ['independent', 'free-whole']);
  assert.equal(told.length, 1); assert.equal(told[0][0], 'same-family'); assert.match(told[0][1], /used up/);
  await judged(async (e) => { seen.push(e.id); return 'again'; });
  assert.deepEqual(seen.slice(2), ['free-whole']);
  assert.equal(told.length, 1, 'told once');

  // stages 1 and 2 spent -> the paid model answers and is reported as paid
  told = []; seen = [];
  judged = judgeWithFallback(stages, (kind) => told.push(kind));
  assert.equal(await judged(async (e) => { seen.push(e.id); if (e !== C) throw spent; return 'paid answer'; }), 'paid answer');
  assert.deepEqual(seen, ['independent', 'free-whole', 'paid']);
  assert.deepEqual(told, ['paid']);

  // every stage spent -> the error reaches the caller (the script is then "not reviewed")
  judged = judgeWithFallback(stages, () => assert.fail('must not be called'));
  await assert.rejects(judged(async () => { throw spent; }), /used up/);
  // a reply that is merely bad is not hidden by the fallback, and a single stage never moves on
  judged = judgeWithFallback(stages, () => assert.fail('must not be called'));
  await assert.rejects(judged(async () => { throw new Error('bad JSON'); }), /bad JSON/);
  judged = judgeWithFallback([{ env: A, kind: 'independent' }], () => assert.fail('must not be called'));
  await assert.rejects(judged(async () => { throw spent; }), /used up/);
  // the first stage answering says nothing
  judged = judgeWithFallback(stages, () => assert.fail('must not be called'));
  assert.equal(await judged(async () => 'fine'), 'fine');
});

test('the review notes say a same-family review, and a skipped review is flagged once', () => {
  const quiz = Array.from({ length: 2 }, () => ({ quiz: { question: 'q' } }));
  const f = flagsOf({ script: { scenes: quiz }, review: { skipped: 'capacity used up', sameFamily: 'cloudflare daily limit', paidReview: 'x' }, warnings: ['the script was not reviewed by a second model: capacity used up', 'scene needed a manual look: x'] });
  const text = f.map(x => x.text);
  assert.equal(text.filter(t => /not reviewed/i.test(t)).length, 1, 'one line, not two');
  assert.ok(text.some(t => /same model family as the writer \(less independent\)/.test(t)));
  assert.ok(text.some(t => /our own model on Modal \(paid GPU time\)/.test(t)));
  assert.ok(text.some(t => /manual look/.test(t)), 'other warnings still come through');
  const g = flagsOf({ script: { scenes: quiz }, review: {}, warnings: ['the script was not reviewed by a second model: x'] });
  assert.equal(g.length, 1, 'without a skipped review the writer warning is kept');
});

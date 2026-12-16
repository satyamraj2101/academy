// The review runs ONCE over the whole script, fixes everything together, checks once, and stops. Mock replies only: no model is called.
import test from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { mergeIssues, planFixes, reviewAndFix, assessedBeforeTaught, parseIssues, rewriteInstruction, countOf, MAX_ROUNDS } from '../src/stage/review-pass.mjs';
import { planProblems } from '../src/stage/write-chunked.mjs';
import { needsRewrite } from '../src/stage/review.mjs';

const spec = (kind, objectives = [], topic = `topic of ${kind}`) => ({ kind, topic, facts: '', mood: 'warm', objectives });
// 11 scenes: hook, define(1), steps(2), steps(3), quiz(2), story(3), quiz(3), define(1 again), bridge, anatomy(4), recap
const basePlan = () => ({
  title: 'T', objectives: ['Define a contract', 'Name the four steps', 'Explain the two sides', 'Read the parts'],
  scenes: [spec('hook'), spec('define', [1]), spec('steps', [2]), spec('steps', [3]), spec('quiz', [2]), spec('story', [3]), spec('quiz', [3]), spec('define', [1]), spec('bridge'), spec('anatomy', [4]), spec('recap', [1, 2, 3, 4])],
});
const scenesFor = (plan) => plan.scenes.map((s, i) => s.kind === 'quiz' ? { id: `s${i + 1}`, quiz: { question: `Q${i + 1}`, options: ['a', 'b', 'c'], answer: 0, explanation: 'x' } } : { id: `s${i + 1}`, narration: `Scene ${i + 1} starts here. Scene ${i + 1} ends here.` });
const row = (n, min = 4, fix = '') => ({ n, scores: { accuracy: min, clarity: 4, concreteness: 4, flow: 4, focus: 4 }, min, issues: fix ? ['weak'] : [], fix });
const ok = () => [];

test('every problem comes out of one look, as one list: low scores, repeats, order, empty scenes, coverage and a quiz before its teaching', () => {
  const plan = basePlan();
  plan.scenes[4] = spec('quiz', [4]);       // a quiz about objective 4, which is only taught in scene 10
  const lesson = {
    coverage: [{ objective: 2, taught: true, checked: false, note: 'no quiz' }],
    issues: parseIssues([
      { type: 'repeat', scenes: [8], action: 'drop', note: 'scene 8 repeats the definition from scene 2' },
      { type: 'order', scenes: [6], action: 'rewrite', note: 'scene 6 uses a term explained only in scene 4' },
      { type: 'nonsense', scenes: [3], note: 'ignored' }, { type: 'order', scenes: [99], note: 'out of range' },
    ], 11),
    repeats: [], order: [],
  };
  const issues = mergeIssues({ rows: [row(3, 2, 'add an example'), row(4, 4)], lesson, plan, needsRewrite });
  assert.deepEqual(issues.map(i => i.type).sort(), ['ahead', 'coverage', 'order', 'repeat', 'weak']);
  assert.equal(parseIssues([{ type: 'order', scenes: [99], note: 'out of range' }], 11).length, 0, 'a scene that does not exist is dropped');
  const ahead = issues.find(i => i.type === 'ahead');
  assert.equal(ahead.scenes[0], 5); assert.equal(ahead.after, 10);
  assert.equal(assessedBeforeTaught(basePlan()).length, 0, 'a good plan has none');
});

test('the combined plan reorders first, then drops scenes that add nothing, then rewrites each scene once with all its issues', () => {
  const plan = basePlan();
  const issues = [
    { type: 'order', scenes: [7], action: 'move', after: 8, note: 'the quiz in scene 7 comes before the idea it asks about' },
    { type: 'repeat', scenes: [8], action: 'drop', note: 'scene 8 only repeats scene 2' },
    { type: 'weak', scenes: [3], action: 'rewrite', note: 'add an example' },
    { type: 'repeat', scenes: [3], action: 'rewrite', note: 'scene 3 repeats scene 2' },
    { type: 'order', scenes: [3], action: 'rewrite', note: 'uses a term from scene 4' },
  ];
  const fix = planFixes({ issues, plan, planOk: planProblems });
  // old scene 8 (index 7) is gone; the quiz (index 6) follows the position of old scene 8, which is now gone, so the move is refused and becomes a rewrite
  assert.deepEqual(fix.dropped, [7]);
  assert.equal(fix.order.length, 10);
  const three = fix.rewrites.get(fix.order.indexOf(2));
  assert.equal(three.length, 3, 'scene 3 is rewritten ONCE with all three of its issues');
  assert.ok(three.some(n => /add an example/.test(n)) && three.some(n => /repeats scene 2/.test(n)) && three.some(n => /uses a term/.test(n)));
  assert.equal(fix.open.length, 0);
});

test('a move is made when it keeps the plan valid, and refused (rewritten instead) when it would break it', () => {
  const plan = basePlan();
  const good = planFixes({ issues: [{ type: 'ahead', scenes: [5], action: 'move', after: 6, note: 'quiz before story' }], plan, planOk: planProblems });
  assert.equal(good.moved.length, 0, 'moving quiz 5 after the story makes the plan worse? it must not break "quiz after 2 teaching scenes"');
  const bad = planFixes({ issues: [{ type: 'order', scenes: [11], action: 'move', after: 3, note: 'move the recap' }], plan, planOk: planProblems });
  assert.equal(bad.moved.length, 0, 'the recap never moves');
  assert.ok([...bad.rewrites.values()].flat().some(n => /stay where they are/.test(n)), 'it is rewritten instead, with the reason');
  const ok2 = planFixes({ issues: [{ type: 'order', scenes: [8], action: 'move', after: 3, note: 'the second definition belongs right after steps' }], plan, planOk: planProblems });
  assert.deepEqual(ok2.moved, [{ from: 7, after: 2 }]);
  assert.deepEqual(ok2.order.slice(0, 5), [0, 1, 2, 7, 3]);
  assert.ok([...ok2.rewrites.values()].flat().some(n => /moved to a new place/.test(n)), 'a moved scene is rewritten so it links to its new neighbours');
});

test('a scene that adds nothing is removed even when it is the only one teaching an objective: the objective moves to the scene before it, which is rewritten', () => {
  const plan = basePlan();
  const fix = planFixes({ issues: [{ type: 'empty', scenes: [10], action: 'drop', note: 'adds nothing' }], plan, planOk: planProblems });
  assert.deepEqual(fix.dropped, [9]);
  assert.equal(fix.order.length, 10);
  assert.ok(fix.plan.scenes.some(s => s.kind === 'define' && s.objectives.includes(4)), 'objective 4 is now taught by the scene before (the second definition)');
  assert.deepEqual(planProblems(fix.plan), [], 'the plan is still valid');
  const heirNotes = fix.rewrites.get(fix.order.indexOf(7));
  assert.ok(heirNotes.some(n => /now also has to teach[^]*Read the parts/.test(n)));
});

test('a removal that would break a plan rule is refused with the rule named, never silently', () => {
  const plan = basePlan();
  const short = { ...plan, scenes: plan.scenes.slice(0, 7).concat(plan.scenes[10]) };       // exactly 8 scenes
  const tiny = planFixes({ issues: [{ type: 'empty', scenes: [2], action: 'drop', note: 'adds nothing' }], plan: short, planOk: () => [] });
  assert.deepEqual(tiny.dropped, []);
  assert.match(tiny.refused[0].why, /rule: a plan has at least 8 scenes/);
  // removing the second scene leaves the first quiz with fewer than two teaching scenes before it
  const early = { ...plan, scenes: [spec('hook'), spec('define', [1]), spec('steps', [2]), spec('quiz', [1, 2]), spec('story', [3]), spec('steps', [3]), spec('quiz', [3]), spec('define', [4]), spec('anatomy', [4]), spec('recap', [1, 2, 3, 4])] };
  assert.deepEqual(planProblems(early), []);
  const r = planFixes({ issues: [{ type: 'repeat', scenes: [2], action: 'drop', note: 'repeats scene 1' }], plan: early, planOk: planProblems });
  assert.deepEqual(r.dropped, []);
  assert.match(r.refused[0].why, /would break a plan rule: a quiz must come after at least two teaching scenes/);
  assert.ok([...r.rewrites.values()].flat().some(n => /repeats scene 1/.test(n)), 'it is rewritten instead');
});

test('in a revision, scenes the creator did not comment on are never changed; their issues stay open with the reason', () => {
  const plan = basePlan();
  const fix = planFixes({ issues: [{ type: 'weak', scenes: [3], action: 'rewrite', note: 'x' }, { type: 'weak', scenes: [4], action: 'rewrite', note: 'y' }, { type: 'repeat', scenes: [8], action: 'drop', note: 'z' }], plan, frozen: new Set([0, 1, 2, 4, 5, 6, 7, 8, 9, 10]), planOk: planProblems });
  assert.deepEqual([...fix.rewrites.keys()], [3]);
  assert.equal(fix.dropped.length, 0);
  assert.equal(fix.open.length, 2);
  assert.ok(fix.open.every(o => /not commented on/.test(o.reason)));
});

test('the rewrite of a scene is told every issue at once and what its neighbours say and teach', () => {
  const plan = basePlan(), scenes = scenesFor(plan);
  const text = rewriteInstruction(['[weak] add an example', '[order] uses a term from scene 4'], plan, scenes, 2);
  assert.match(text, /ALL of these problems/);
  assert.match(text, /add an example/); assert.match(text, /uses a term from scene 4/);
  assert.match(text, /the scene before ends with: "Scene 2 ends here\."/);
  assert.match(text, /the scene after starts with: "Scene 4 starts here\."/);
  assert.match(text, /ALREADY TAUGHT[^\n]*2\. topic of define/);
  assert.match(text, /TAUGHT LATER[^\n]*\[quiz\]/);
});

// ---- the whole procedure, with mock collect / rewrite / rebuild
const harness = ({ issuesBy, rebuildProblems = [] }) => {
  const calls = { collect: 0, rewrite: [], rebuild: 0 };
  return {
    calls,
    collect: async (plan, scenes) => { const issues = issuesBy(calls.collect++, plan, scenes); return { rows: scenes.map((_, i) => row(i + 1)), lesson: null, issues }; },
    rewrite: async (i, instruction, plan, scenes) => { calls.rewrite.push({ i, instruction }); return { ...scenes[i], id: `new${i}`, narration: `Rewritten ${i}.` }; },
    rebuild: () => { calls.rebuild++; return { problems: rebuildProblems }; },
  };
};

test('one round changes everything together; a second round happens only because the count fell (4 to 1), and it stops when it does not fall again', async () => {
  const plan = basePlan(), scenes = scenesFor(plan);
  const h = harness({ issuesBy: (n) => n === 0
    ? [{ type: 'weak', scenes: [3], action: 'rewrite', note: 'add an example' }, { type: 'repeat', scenes: [3], action: 'rewrite', note: 'repeats scene 2' }, { type: 'repeat', scenes: [8], action: 'drop', note: 'adds nothing' }, { type: 'order', scenes: [6], action: 'rewrite', note: 'uses a later term' }]
    : [{ type: 'weak', scenes: [6], action: 'rewrite', note: 'still thin' }] });
  const out = await reviewAndFix({ plan, scenes, ...h, planOk: planProblems });
  assert.equal(h.calls.collect, 3, 'looks: the start, after round 1 (4 to 1: fell, so go on), after round 2 (1 to 1: stop)');
  const round1 = h.calls.rewrite.slice(0, 2).map(c => c.i).sort();
  assert.deepEqual(round1, [2, 5], 'round 1: scenes 3 and 6 are rewritten once each, together (scene 8 is dropped, not rewritten)');
  const three = h.calls.rewrite.find(c => c.i === 2);
  assert.match(three.instruction, /add an example/); assert.match(three.instruction, /repeats scene 2/, 'both issues of scene 3 are in the one call');
  assert.equal(out.scenes.length, 10, 'the dropped scene is gone');
  assert.equal(out.plan.scenes.length, 10, 'the plan follows the scenes');
  assert.equal(out.rounds, 3);
  assert.deepEqual(out.changes.dropped, [8]);
  assert.equal(out.open.length, 1, 'what is still wrong after the fix is listed, not fixed again');
  assert.match(out.open[0].note, /still thin/);
  assert.equal(h.calls.rewrite.length, 3, 'round 2 rewrote the one scene still thin; there is no round 3');
});

test('no problems: nothing is rewritten and the script is left exactly as it is', async () => {
  const plan = basePlan(), scenes = scenesFor(plan), before = JSON.stringify(scenes);
  const h = harness({ issuesBy: () => [] });
  const out = await reviewAndFix({ plan, scenes, ...h, planOk: planProblems });
  assert.equal(h.calls.collect, 1); assert.equal(h.calls.rewrite.length, 0);
  assert.equal(JSON.stringify(out.scenes), before); assert.deepEqual(out.open, []);
});

test('if the fixed version has MORE problems than before, the earlier version is kept (the loop that made things worse cannot happen)', async () => {
  const plan = basePlan(), scenes = scenesFor(plan), before = JSON.stringify(scenes);
  const h = harness({ issuesBy: (n) => n === 0 ? [{ type: 'weak', scenes: [3], action: 'rewrite', note: 'a' }] : [{ type: 'weak', scenes: [3], action: 'rewrite', note: 'a' }, { type: 'repeat', scenes: [4], action: 'rewrite', note: 'new problem' }] });
  const out = await reviewAndFix({ plan, scenes, ...h, planOk: planProblems });
  assert.equal(out.kept, false);
  assert.equal(JSON.stringify(out.scenes), before);
  assert.match(out.note, /earlier version was kept/);
  assert.equal(out.open.length, 1);
});

test('a combined fix that breaks a structural check is thrown away whole', async () => {
  const plan = basePlan(), scenes = scenesFor(plan), before = JSON.stringify(scenes);
  const h = harness({ issuesBy: () => [{ type: 'weak', scenes: [3], action: 'rewrite', note: 'a' }], rebuildProblems: ['scene 3: too short'] });
  const out = await reviewAndFix({ plan, scenes, ...h, planOk: planProblems });
  assert.equal(out.kept, false); assert.equal(JSON.stringify(out.scenes), before);
  assert.equal(h.calls.collect, 1, 'no second look at a version that is thrown away');
});

// ---- the three findings of the real run on the welcome lesson, as mock replies
const welcomePlan = () => ({
  title: 'Welcome', objectives: ['Say what the course covers and who it is for', 'Describe how a lesson works', 'Explain that the course is educational'],
  scenes: [spec('hook'), spec('define', [1], 'what the course covers'), spec('steps', [2], 'how a lesson works'), spec('story', [3]), spec('quiz', [2]), spec('define', [3]), spec('quiz', [1, 3]), spec('recap', [1, 2, 3])],
});

test('finding 2: a redundant scene 2 is REMOVED, the objective only it taught moves to scene 1, and nothing is left open for it', async () => {
  const plan = welcomePlan(); plan.scenes.splice(2, 0, spec('define', [2], 'the four-step method'));       // 9 scenes
  const scenes = scenesFor(plan);
  const repeat = { type: 'repeat', scenes: [2], action: 'drop', note: 'scene 2 restates the course scope already covered in scene 1' };
  const h = harness({ issuesBy: (n, pl) => n === 0 ? [repeat] : [] });
  const out = await reviewAndFix({ plan, scenes, ...h, planOk: planProblems });
  assert.equal(out.scenes.length, 8, 'the scene is gone');
  assert.deepEqual(out.changes.dropped, [2]);
  assert.ok(out.plan.scenes[0].objectives.includes(1), 'scene 1 (the hook) now carries objective 1');
  assert.equal(h.calls.rewrite.length, 1, 'only scene 1 is rewritten, to teach what scene 2 used to');
  assert.match(h.calls.rewrite[0].instruction, /now also has to teach[^]*what the course covers/);
  assert.deepEqual(out.open, []);
});

test('finding 1: weak scenes #1 and #4 are rewritten in one call each, and again only while the problem count strictly falls', async () => {
  const plan = basePlan(), scenes = scenesFor(plan);
  const weak = (n) => ({ type: 'weak', scenes: [n], action: 'rewrite', note: `scene ${n} is thin` });
  const h = harness({ issuesBy: (n) => [[weak(1), weak(4)], [weak(4)], [weak(4)]][n] });
  const out = await reviewAndFix({ plan, scenes, ...h, planOk: planProblems });
  assert.deepEqual(h.calls.rewrite.map(c => c.i), [0, 3, 3], 'round 1 rewrites #1 and #4 together; round 2 only #4 (2 to 1 fell); round 3 does not happen (1 to 1)');
  assert.equal(h.calls.collect, 3);
  assert.equal(out.open.length, 1);
  assert.match(out.open[0].reason, /still found/);
});

test('finding 3: the audit finding "Soomy says CLM but the screen does not show it" is in the same pass and is rewritten with the other issues of that scene', async () => {
  const plan = basePlan(), scenes = scenesFor(plan);
  const clm = { type: 'audit', scenes: [1], action: 'rewrite', note: "Soomy says 'CLM' but nothing on that scene's screen shows it; write it in one of the 'learn' points or stop saying it" };
  const h = harness({ issuesBy: (n) => n === 0 ? [clm, { type: 'weak', scenes: [1], action: 'rewrite', note: 'hook is thin' }] : [] });
  const out = await reviewAndFix({ plan, scenes, ...h, planOk: planProblems });
  assert.equal(h.calls.rewrite.length, 1);
  assert.match(h.calls.rewrite[0].instruction, /\[audit\][^]*CLM/);
  assert.match(h.calls.rewrite[0].instruction, /hook is thin/, 'both problems of scene 1 are fixed in one call');
  assert.deepEqual(out.open, []);
});

test('an audit finding the final checks already put right is not counted, not open, and does not by itself cause a rewrite', async () => {
  const plan = basePlan(), scenes = scenesFor(plan);
  const soft = { type: 'audit', scenes: [1], action: 'rewrite', note: 'Soomy says CLM', autoFixed: true };
  const h = harness({ issuesBy: () => [soft] });
  const out = await reviewAndFix({ plan, scenes, ...h, planOk: planProblems });
  assert.equal(h.calls.rewrite.length, 0);
  assert.deepEqual(out.open.filter(x => !x.autoFixed).length, out.open.length);
  assert.equal(countOf([soft]), 0);
  // but when scene 1 is rewritten anyway, the finding rides along
  const fix = planFixes({ issues: [soft, { type: 'weak', scenes: [1], action: 'rewrite', note: 'thin' }], plan, planOk: planProblems });
  assert.equal(fix.rewrites.get(0).length, 2);
});

test('the number of rounds never exceeds the fixed limit even when the count keeps falling', async () => {
  const plan = basePlan(), scenes = scenesFor(plan);
  const w = (n) => ({ type: 'weak', scenes: [n], action: 'rewrite', note: 'x' });
  const lists = [[w(1), w(2), w(3), w(4)], [w(1), w(2), w(3)], [w(1), w(2)], [w(1)]];
  const h = harness({ issuesBy: (n) => lists[Math.min(n, 3)] });
  await reviewAndFix({ plan, scenes, ...h, planOk: planProblems });
  assert.equal(h.calls.collect, 1 + MAX_ROUNDS);
});

test('an "empty" issue is always a removal, even if the reviewer wrote "rewrite"', () => {
  assert.equal(parseIssues([{ type: 'empty', scenes: [2], action: 'rewrite', note: 'redundant scene' }], 9)[0].action, 'drop');
});

import { reviewPrompt, CAST_NOTE } from '../src/stage/review.mjs';
test('in a first lesson the reviewer is told about the fixed classroom scene it cannot see; in other lessons it is not', () => {
  const args = { lessonTitle: 'L', source: { text: 'T' }, plan: basePlan(), scenes: scenesFor(basePlan()), kinds: basePlan().scenes.map(s => s.kind), from: 0, to: 4 };
  assert.ok(reviewPrompt({ ...args, firstLesson: true }).includes(CAST_NOTE));
  assert.ok(!reviewPrompt(args).includes('FIXED SCENE you do not see'));
});

import { isWeak, summarize } from '../src/stage/review.mjs';
test('low scene rule: a 2 or less, or a 3 with an average under 4; one 3 among 4s and 5s is fine', () => {
  const r = (scores) => ({ scores, min: Math.min(...Object.values(scores)), fix: 'x' });
  assert.equal(isWeak(r({ accuracy: 5, clarity: 3, concreteness: 5, flow: 4, focus: 5 })), false, 'average 4.4 with one 3');
  assert.equal(isWeak(r({ accuracy: 3, clarity: 3, concreteness: 4, flow: 4, focus: 4 })), true, 'average 3.6');
  assert.equal(isWeak(r({ accuracy: 5, clarity: 2, concreteness: 5, flow: 5, focus: 5 })), true, 'a 2 always counts');
  assert.equal(needsRewrite(r({ accuracy: 5, clarity: 3, concreteness: 5, flow: 4, focus: 5 })), false);
  assert.deepEqual(summarize([{ n: 1, ...r({ accuracy: 5, clarity: 3, concreteness: 5, flow: 4, focus: 5 }) }, { n: 2, ...r({ accuracy: 3, clarity: 3, concreteness: 3, flow: 4, focus: 4 }) }]).weak, [2]);
});

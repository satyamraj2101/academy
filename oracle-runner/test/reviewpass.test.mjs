// The review runs ONCE over the whole script, fixes everything together, checks once, and stops. Mock replies only: no model is called.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeIssues, planFixes, reviewAndFix, assessedBeforeTaught, parseIssues, rewriteInstruction } from '../src/stage/review-pass.mjs';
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
  assert.ok([...bad.rewrites.values()].flat().some(n => /cannot be moved/.test(n)), 'it is rewritten instead, with the reason');
  const ok2 = planFixes({ issues: [{ type: 'order', scenes: [8], action: 'move', after: 3, note: 'the second definition belongs right after steps' }], plan, planOk: planProblems });
  assert.deepEqual(ok2.moved, [{ from: 7, after: 2 }]);
  assert.deepEqual(ok2.order.slice(0, 5), [0, 1, 2, 7, 3]);
  assert.ok([...ok2.rewrites.values()].flat().some(n => /moved to a new place/.test(n)), 'a moved scene is rewritten so it links to its new neighbours');
});

test('a scene is never dropped when it is the only scene that teaches an objective, nor below the minimum length', () => {
  const plan = basePlan();
  const only = planFixes({ issues: [{ type: 'empty', scenes: [10], action: 'drop', note: 'adds nothing' }], plan, planOk: planProblems });
  assert.deepEqual(only.dropped, []);
  assert.ok([...only.rewrites.values()].flat().some(n => /only scene that teaches/.test(n)));
  const short = { ...plan, scenes: plan.scenes.slice(0, 8).slice(0, 7).concat(plan.scenes[10]) };
  const tiny = planFixes({ issues: [{ type: 'empty', scenes: [2], action: 'drop', note: 'adds nothing' }], plan: short, planOk: () => [] });
  assert.deepEqual(tiny.dropped, [], 'eight scenes stay');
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

test('one pass: collect once, change everything together, re-check once, then stop even though problems remain', async () => {
  const plan = basePlan(), scenes = scenesFor(plan);
  const h = harness({ issuesBy: (n) => n === 0
    ? [{ type: 'weak', scenes: [3], action: 'rewrite', note: 'add an example' }, { type: 'repeat', scenes: [3], action: 'rewrite', note: 'repeats scene 2' }, { type: 'repeat', scenes: [8], action: 'drop', note: 'adds nothing' }, { type: 'order', scenes: [6], action: 'rewrite', note: 'uses a later term' }]
    : [{ type: 'weak', scenes: [6], action: 'rewrite', note: 'still thin' }] });
  const out = await reviewAndFix({ plan, scenes, ...h, planOk: planProblems });
  assert.equal(h.calls.collect, 2, 'exactly two looks: before and after the fix');
  assert.equal(h.calls.rewrite.length, 2, 'scenes 3 and 6 are rewritten once each, in one round (scene 8 is dropped, not rewritten)');
  const three = h.calls.rewrite.find(c => c.i === 2);
  assert.match(three.instruction, /add an example/); assert.match(three.instruction, /repeats scene 2/, 'both issues of scene 3 are in the one call');
  assert.equal(out.scenes.length, 10, 'the dropped scene is gone');
  assert.equal(out.plan.scenes.length, 10, 'the plan follows the scenes');
  assert.equal(out.rounds, 2);
  assert.deepEqual(out.changes.dropped, [8]);
  assert.equal(out.open.length, 1, 'what is still wrong after the fix is listed, not fixed again');
  assert.match(out.open[0].note, /still thin/);
  assert.equal(h.calls.rewrite.length, 2, 'no third round');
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

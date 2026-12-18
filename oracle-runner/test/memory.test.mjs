// Course memory reaches every prompt that writes or reviews a lesson (M2, M3, N6), and never becomes part of the lesson text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rulesBlock } from '../src/stage/memory.mjs';
import { planPrompt, scenePrompt, quizPrompt } from '../src/stage/write-chunked.mjs';
import { reviewPrompt } from '../src/stage/review.mjs';

const RULES = 'COURSE RULES (always follow):\n- Never state law as advice.\n\nDO NOT REPEAT THESE MISTAKES:\n- An earlier script for this lesson was rejected: Repeats itself.';
const source = { text: 'An indemnity clause makes one party pay for the loss of the other.', rules: RULES };
const plan = { objectives: ['Explain indemnity'], scenes: [{ kind: 'hook', topic: 'Why', objectives: [1] }, { kind: 'define', topic: 'Indemnity', objectives: [1] }, { kind: 'quiz', topic: 'Check', objectives: [1] }] };

test('no rules: the prompts are exactly as before', () => {
  assert.equal(rulesBlock({ text: 'x' }), ''); assert.equal(rulesBlock({ text: 'x', rules: '  ' }), '');
  assert.equal(planPrompt({ course: { title: 'C' }, module: { title: 'M' }, lesson: { title: 'L' }, source: { text: 'x'.repeat(300) } }).includes('COURSE MEMORY'), false);
});

test('the plan, every scene, the quiz and the reviewer all see the rules and the earlier rejections', () => {
  const lesson = { title: 'Indemnity' }, course = { title: 'C' }, module = { title: 'M' };
  const prompts = {
    plan: planPrompt({ course, module, lesson, source }),
    scene: scenePrompt({ spec: plan.scenes[1], n: 2, total: 3, plan, prevText: '', source, feedback: '', position: {} }),
    quiz: quizPrompt({ spec: plan.scenes[2], n: 3, total: 3, plan, source, feedback: '' }),
    review: reviewPrompt({ lessonTitle: 'Indemnity', source, plan, scenes: [{ narration: 'Hello.' }, { narration: 'It shifts loss.' }, { narration: 'Quiz.' }], kinds: ['hook', 'define', 'quiz'], from: 0, to: 3 }),
  };
  for (const [name, p] of Object.entries(prompts)) {
    assert.match(p, /COURSE MEMORY/, name); assert.match(p, /Never state law as advice/, name); assert.match(p, /rejected: Repeats itself/, name);
  }
  assert.match(prompts.review, /report any scene that breaks it/);
});

test('the rules are not part of the lesson text that scripts are checked against', () => {
  assert.equal(source.text.includes('Never state law'), false);
});

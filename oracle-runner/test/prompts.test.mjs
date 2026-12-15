// Q8: a change to the prompts or the models must be run on the fixed test set before it reaches real courses (the set is in src/test/golden at the site root and is scored by
// src/test/goldenSet.test.ts). This test is the gate: it fingerprints the prompts with fixed inputs. If a prompt changes, this fails until someone has run the set with the new
// prompt (see test/golden/README.md) and records the new fingerprint with UPDATE_PROMPT_FINGERPRINT=1, which is the sign that it was done.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { planPrompt, scenePrompt, quizPrompt } from '../src/stage/write-chunked.mjs';
import { reviewPrompt } from '../src/stage/review.mjs';

const FILE = new URL('./golden/prompt-fingerprint.json', import.meta.url);
const source = { text: 'An indemnity clause makes one party pay for the loss of the other. It is often capped.' };
const course = { title: 'Contracts' }, module = { title: 'Risk' }, lesson = { title: 'Indemnity' };
const plan = { objectives: ['Explain an indemnity clause'], scenes: [{ kind: 'hook', topic: 'Why', objectives: [1] }, { kind: 'define', topic: 'Indemnity', objectives: [1] }, { kind: 'quiz', topic: 'Check', objectives: [1] }, { kind: 'recap', topic: 'Recap', objectives: [1] }] };
const sha = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12);

const prompts = () => ({
  plan: planPrompt({ course, module, lesson, source, position: { first: false } }),
  hook: scenePrompt({ spec: plan.scenes[0], n: 1, total: 4, plan, prevText: '', source, feedback: '', position: { first: true, next: 'Liability' } }),
  define: scenePrompt({ spec: plan.scenes[1], n: 2, total: 4, plan, prevText: 'the previous scene was about: Why', source, feedback: '', position: {} }),
  recap: scenePrompt({ spec: plan.scenes[3], n: 4, total: 4, plan, prevText: '', source, feedback: '', position: { next: 'Liability' } }),
  quiz: quizPrompt({ spec: plan.scenes[2], n: 3, total: 4, plan, source, feedback: '' }),
  review: reviewPrompt({ lessonTitle: 'Indemnity', source, plan, scenes: plan.scenes.map(() => ({ narration: 'Hello.' })), kinds: plan.scenes.map(s => s.kind), from: 0, to: 4 }),
});

test('the prompts are the ones the fixed test set was last run with', () => {
  const now = Object.fromEntries(Object.entries(prompts()).map(([k, v]) => [k, sha(v)]));
  if (process.env.UPDATE_PROMPT_FINGERPRINT === '1' || !existsSync(FILE)) { writeFileSync(FILE, JSON.stringify(now, null, 2) + '\n'); return; }
  const was = JSON.parse(readFileSync(FILE, 'utf8'));
  const changed = Object.keys(now).filter(k => now[k] !== was[k]);
  assert.deepEqual(changed, [], `Prompt changed: ${changed.join(', ')}. Run the fixed test set with the new prompts first (test/golden/README.md), then record the new fingerprint with UPDATE_PROMPT_FINGERPRINT=1 npm test.`);
});

test('the course memory block does not change the prompt of a lesson that has no memory', () => {
  const p = prompts();
  assert.equal(p.plan.includes('COURSE MEMORY'), false); assert.equal(p.review.includes('COURSE MEMORY'), false);
});

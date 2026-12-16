import test from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { headingsOf, outlineFrom, documentOutline, shapeFromDocument } from '../src/discovery/structure.mjs';
import { cleanOptions, targetShape } from '../src/discovery/shape.mjs';
import { draftOutline, PER_CALL } from '../src/discovery/outline.mjs';
import { chunkText } from '../src/discovery/chunk.mjs';

const doc = (mods, lessons) => `# The handbook\n\n${Array.from({ length: mods }, (_, m) => `## Area ${m + 1}\n\nIntro.\n\n${Array.from({ length: lessons }, (_, l) => `### Task ${m + 1}-${l + 1}\n\nDo the thing ${m + 1} ${l + 1} with care and check the result.`).join('\n\n')}`).join('\n\n')}`;

test('markdown headings become modules and lessons; the document title is not a module', () => {
  const o = outlineFrom(doc(3, 4));
  assert.equal(o.modules.length, 3);
  assert.equal(o.lessons.length, 12);
  assert.deepEqual(o.modules[0].lessons[0], 'Task 1-1');
});

test('"Module N" and numbered headings are read from plain text, a table of contents counted once', () => {
  const t = 'Contents\nModule 1: Basics ........ 2\n1.1 First steps ........ 3\n\nModule 1: Basics\n1.1 First steps\nText that ends here.\n1.2 Second steps\nModule 2: More\n2.1 Third steps\n3. a list item that is a sentence.';
  assert.deepEqual(headingsOf(t).map(h => h.title), ['Basics', 'First steps', 'Second steps', 'More', 'Third steps']);
  const o = outlineFrom(t);
  assert.deepEqual(o.modules.map(m => m.lessons.length), [2, 1]);
});

test('a document with no structure gives none', () => {
  assert.equal(outlineFrom('Just a paragraph.\n\nAnd another one.'), null);
  assert.equal(documentOutline([{ name: 'a', text: '' }]), null);
});

test('the course takes the size of the document, unless the creator fixed one or asked for an overview', () => {
  const outline = documentOutline([{ name: 'h.md', text: doc(7, 5) }]);
  const base = targetShape({}, 20);
  const shape = shapeFromDocument(base, outline, cleanOptions({}));
  assert.deepEqual([shape.modules, shape.lessons, shape.fromDocument], [7, 35, true]);
  for (const o of [{ modules: 3 }, { totalHours: 2 }, { depth: 'overview' }]) assert.equal(shapeFromDocument(base, outline, cleanOptions(o)), base);
});

test('a draft follows the structure, writes at most three lessons a call, and fills the blank brief', async () => {
  const text = doc(2, 5);
  const resources = [{ id: 'r1', name: 'h.md', text, chunks: chunkText(text, 14000), analysis: { title: 'H', summary: 's', level: 'basic', minutesToRead: 3, topics: [], sections: [], terms: [], procedures: [] } }];
  const batchSizes = [];
  const ask = async (task, prompt) => {
    if (/left parts of the course brief blank/.test(prompt)) return { topic: 'Handbook tasks', audience: 'New staff', level: 'Intermediate', goal: 'Do the tasks.', must: ['Task 1-1'] };
    if (/Design the outline/.test(prompt)) {
      assert.match(prompt, /THE DOCUMENTS' OWN STRUCTURE/);
      assert.match(prompt, /COURSE TOPIC: Handbook tasks/);
      return { title: 'H', modules: [1, 2].map(m => ({ title: `Area ${m}`, lessons: [1, 2, 3, 4, 5].map(l => ({ title: `Task ${m}-${l}`, summary: `How to do task number ${m} ${l} and check it.` })) })) };
    }
    const titles = [...prompt.matchAll(/^\d+\. "([^"]+)"/gm)].map(x => x[1]);
    batchSizes.push(titles.length);
    return { lessons: titles.map(t => ({ title: t, summary: `This lesson teaches ${t} step by step with care.`, objectives: ['Do it'], keyPoints: ['a', 'b'], example: 'Illustration: do it.', mistake: 'Likely: skipping the check.' })) };
  };
  const out = await draftOutline(ask, { brief: { topic: '', audience: '', level: 'Beginner', goal: '' }, requirements: { must: [] }, notes: [], glossary: [], options: cleanOptions({}), resources });
  assert.deepEqual(out.modules.map(m => m.lessons.length), [5, 5]);
  assert.ok(batchSizes.every(n => n <= PER_CALL));
  assert.equal(out.brief.audience, 'New staff');
  assert.deepEqual(out.requirements.must, ['Task 1-1']);
  assert.ok(out.modules.every(m => m.description && m.objectives.length));
  assert.ok(out.modules.flatMap(m => m.lessons).every(l => l.example && l.mistake));
});

const numbered = `# Plan

## 5. Course map

| Part | Unit | Lessons |
|---|---|---|
| A | 0. Start here | 0.1 Welcome · 0.2 One life |
| B | 4. Before signature | 4.1 The request · 4.2 Authoring |

## 6. Drafted

| Lesson | Teaches | Exercise |
|---|---|---|
| 0.1 Welcome | What the course is; who it is for | match the parts |

### Unit 4: Before signature

**Unit description:** "The stages above the line."

#### 4.1 The request: intake and triage

- **Goal:** show that every contract starts with a request.
- **Objectives:** the learner can
    - explain what an intake form is for;
    - explain triage.
- **Teach, in this order:**
    1. Why requests go wrong.
    2. The intake form.
- **Worked example:** a flour supplier.
- **Key terms:**
    - **Triage:** sorting requests.
- **Quiz:** 1. What is it? *(A form)*

## 10. Projects

### 4.1 Something else entirely

Not part of lesson 4.1.
`;

test('a numbered document is read exactly: every unit and lesson, with what it says about each', () => {
  const o = documentOutline([{ id: 'r1', name: 'p.md', text: numbered }]);
  assert.equal(o.exact, true);
  assert.deepEqual(o.modules.map(m => [m.title, m.lessons.length]), [['Start here', 2], ['Before signature', 2]]);
  const [welcome] = o.modules[0].items;
  assert.deepEqual(welcome.fields.keyPoints, ['What the course is', 'Who it is for']);
  assert.equal(welcome.fields.include, 'Exercise: match the parts');
  const [request] = o.modules[1].items;
  assert.equal(request.title, 'The request: intake and triage');
  assert.equal(request.fields.summary, 'Show that every contract starts with a request.');
  assert.deepEqual(request.fields.objectives, ['Explain what an intake form is for', 'Explain triage']);
  assert.equal(request.fields.keyPoints.length, 2);
  assert.equal(request.fields.example, 'a flour supplier.');
  assert.deepEqual(request.fields.terms, [{ term: 'Triage', definition: 'sorting requests.' }]);
  assert.ok(!request.source.includes('Not part of lesson'));
});

test('a numbered document needs no planning call and keeps its content when the model fails', async () => {
  const resources = [{ id: 'r1', name: 'p.md', text: numbered, chunks: chunkText(numbered, 14000), analysis: { title: 'p', summary: 's', level: 'basic', minutesToRead: 1, topics: [], sections: [], terms: [], procedures: [] } }];
  const ask = async (task, prompt) => { assert.doesNotMatch(prompt, /Design the outline/); throw new Error('model down'); };
  const out = await draftOutline(ask, { brief: { topic: 't', audience: 'a', goal: 'g', level: 'Beginner' }, requirements: { must: ['x'] }, notes: [], glossary: [], options: cleanOptions({}), resources });
  assert.deepEqual(out.modules.map(m => m.lessons.length), [2, 2]);
  assert.ok(out.modules.flatMap(m => m.lessons).every(l => l.summary));
  assert.equal(out.modules[1].lessons[0].objectives.length, 2);
});

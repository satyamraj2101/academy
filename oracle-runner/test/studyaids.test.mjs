// The study-aids job on MOCK replies only: no model is called and no key is used. The admin API and the model are both stand-ins.
import test from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { runStudyAidsJob, draftsForLesson, hintLeaks, sectionsOf, checkpointsOfLesson } from '../src/study-aids.mjs';
import { routeFor } from '../src/ai.mjs';

const LESSON_TEXT = '## Liability caps\nA liability cap limits the most one party can owe the other under the contract. It is usually set as a multiple of the fees paid.\n\n## Indemnity\nAn indemnity is a promise to cover the other side for a named loss, such as a third-party claim. It sits outside the cap unless the contract says otherwise.\n\n## Key takeaways\nCaps limit what is owed. Indemnities cover named losses.';
const lesson = (id, extra = []) => ({ id, title: `Lesson ${id}`, content_type: 'blocks', sections: [{ section_type: 'markdown', content: LESSON_TEXT }, ...extra] });
const quizSection = { section_type: 'quiz', content: JSON.stringify({ quizId: 'Z1' }) };
const videoSection = { section_type: 'interactive_video', content: JSON.stringify({ videoId: 'v1', checkpoints: [{ sceneId: 's2', question: 'What does a cap do?', options: ['Limits what one side can owe', 'Sets the price', 'Ends the contract'], answer: 0 }] }) };

function fakeApi({ lessons, existing = [] }) {
  const saved = [], calls = [];
  const api = async (path, opts = {}) => {
    calls.push(`${opts.method || 'GET'} ${path}`);
    if (path.includes('/structure')) return { course: { title: 'Contracts' }, structure: [{ lessons }] };
    if (path.startsWith('/academy/quizzes?id=')) return { questions: [
      { id: 'Q1', question_type: 'mcq', question_text: 'What does a liability cap do?', options: JSON.stringify(['Limits what one side can owe', 'Sets the price']), correct_answer: 'Limits what one side can owe' },
      { id: 'Q2', question_type: 'short_answer', question_text: 'Explain a cap', options: '[]', correct_answer: 'x' },
    ] };
    if (path.startsWith('/academy/study-aids?courseId=')) return { items: existing };
    if (path === '/academy/study-aids') { saved.push(...opts.body.items); return { saved: opts.body.items.length, skipped: 0 }; }
    throw new Error(`unexpected ${path}`);
  };
  return { api, saved, calls };
}

const good = (prompt) => {
  if (prompt.includes('"Why?" explanation')) return { items: [{ id: 'Q1', text: 'A cap sets the most one side can owe, which is why the other options are not about money limits.', section: 'Liability caps' }] };
  if (prompt.includes('end-of-lesson recap')) return { points: ['Caps limit what is owed.', 'Indemnities cover named losses.', 'Indemnities sit outside the cap by default.'], recall: [
    { question: 'What does a cap limit?', options: ['The most one party can owe', 'The contract length'], answer: 0, why: 'A cap limits what can be owed.' },
    { question: 'What does an indemnity cover?', options: ['Named losses', 'Fees', 'Dates'], answer: 0, why: 'It covers named losses.' }] };
  if (prompt.includes('two-step hint')) return { items: [{ id: 'v1:s2', steps: ['Think about who carries the money risk if something goes wrong.', 'Look for the idea that sets a ceiling on one side.'] }] };
  throw new Error('unexpected prompt');
};
const gen = async (p) => ({ json: good(p), model: 'mock:model' });
const report = { setStep() {}, set() {}, state: {} };

test('one lesson makes explanations, a recap with two recall questions, and a hint per checkpoint, all as drafts with their source', async () => {
  const f = fakeApi({ lessons: [lesson('L1', [quizSection, videoSection])] });
  const r = await runStudyAidsJob({ id: 'J1', payload: { courseId: 'C1' } }, report, { api: f.api, gen });
  assert.deepEqual(f.saved.map(x => `${x.kind}:${x.refId}`).sort(), ['explanation:Q1', 'hint:s2', 'recall:1', 'recall:2', 'recap:']);
  assert.equal(r.saved, 5);
  const why = f.saved.find(x => x.kind === 'explanation');
  assert.equal(why.body.section, 'Liability caps', 'the citation is a real heading of the lesson');
  assert.match(why.sourceExcerpt, /Section "Liability caps"/);
  assert.equal(why.answerText, 'Limits what one side can owe');
  assert.ok(f.saved.every(x => x.jobId === 'J1' && x.model === 'mock:model'));
  assert.ok(!f.saved.some(x => x.refId === 'Q2'), 'a short-answer question gets no explanation');
  assert.match(r.note, /drafts/i);
});

test('a citation that is not a real heading is dropped, not invented', async () => {
  const f = fakeApi({ lessons: [lesson('L1', [quizSection])] });
  const g = async (p) => ({ json: p.includes('"Why?"') ? { items: [{ id: 'Q1', text: 'A cap sets the most one side can owe, plain and simple.', section: 'Made up heading' }] } : good(p), model: 'm' });
  await runStudyAidsJob({ id: 'J', payload: { courseId: 'C1' } }, report, { api: f.api, gen: g });
  assert.equal(f.saved.find(x => x.kind === 'explanation').body.section, undefined);
});

test('a hint that gives the answer away, or names an option by letter, is dropped before saving', async () => {
  const f = fakeApi({ lessons: [lesson('L1', [videoSection])] });
  const leak = async (p) => ({ json: p.includes('two-step hint') ? { items: [{ id: 'v1:s2', steps: ['Think about it.', 'The answer is that it limits what one side can owe.'] }] } : good(p), model: 'm' });
  const r = await runStudyAidsJob({ id: 'J', payload: { courseId: 'C1' } }, report, { api: f.api, gen: leak });
  assert.ok(!f.saved.some(x => x.kind === 'hint'));
  assert.ok(r.dropped.some(d => /gave the answer away/.test(d.why)));
  assert.equal(hintLeaks('Limits what one side can owe is the idea', 'Limits what one side can owe'), true);
  assert.equal(hintLeaks('Think about who bears the risk.', 'Limits what one side can owe'), false);
  const letter = async (p) => ({ json: p.includes('"Why?"') ? { items: [{ id: 'Q1', text: 'Option B is wrong because a cap is about money, not time.' }] } : good(p), model: 'm' });
  const f2 = fakeApi({ lessons: [lesson('L1', [quizSection])] });
  await runStudyAidsJob({ id: 'J', payload: { courseId: 'C1' } }, report, { api: f2.api, gen: letter });
  assert.ok(!f2.saved.some(x => x.kind === 'explanation'));
});

test('a recap with the wrong number of points, or a recall question with no valid answer, is not saved', async () => {
  const f = fakeApi({ lessons: [lesson('L1')] });
  const bad = async () => ({ json: { points: ['one', 'two'], recall: [{ question: 'q', options: ['a', 'b'], answer: 5, why: 'x' }, { question: 'q2', options: ['a', 'b'], answer: 1, why: 'ok' }] }, model: 'm' });
  const r = await runStudyAidsJob({ id: 'J', payload: { courseId: 'C1' } }, report, { api: f.api, gen: bad });
  assert.deepEqual(f.saved.map(x => `${x.kind}:${x.refId}`), ['recall:2']);
  assert.equal(r.dropped.length, 2);
});

test('items that already exist are not written again, unless the author asks to redo them; no call is made when nothing is missing', async () => {
  const keys = ['recap:', 'recall:1', 'recall:2'].map(k => { const [kind, ref_id] = k.split(':'); return { lesson_id: 'L1', kind, ref_id }; });
  let calls = 0; const counting = async (p) => { calls++; return gen(p); };
  const f = fakeApi({ lessons: [lesson('L1')], existing: keys });
  await runStudyAidsJob({ id: 'J', payload: { courseId: 'C1' } }, report, { api: f.api, gen: counting });
  assert.equal(calls, 0); assert.equal(f.saved.length, 0);
  await runStudyAidsJob({ id: 'J', payload: { courseId: 'C1', redo: true } }, report, { api: f.api, gen: counting });
  assert.equal(calls, 1); assert.equal(f.saved.length, 3);
});

test('a whole course does every lesson; one lesson does only that one', async () => {
  const f = fakeApi({ lessons: [lesson('L1'), lesson('L2')] });
  await runStudyAidsJob({ id: 'J', payload: { courseId: 'C1' } }, report, { api: f.api, gen });
  assert.deepEqual([...new Set(f.saved.map(x => x.lessonId))], ['L1', 'L2']);
  const g = fakeApi({ lessons: [lesson('L1'), lesson('L2')] });
  await runStudyAidsJob({ id: 'J', payload: { courseId: 'C1', lessonId: 'L2' } }, report, { api: g.api, gen });
  assert.deepEqual([...new Set(g.saved.map(x => x.lessonId))], ['L2']);
  await assert.rejects(() => runStudyAidsJob({ id: 'J', payload: { courseId: 'C1', lessonId: 'nope' } }, report, { api: g.api, gen }), /not in the course/);
});

test('when the free limit runs out part-way, what was written is saved and the error is passed on so the job can wait', async () => {
  const f = fakeApi({ lessons: [lesson('L1'), lesson('L2')] });
  let n = 0;
  const limited = async (p) => { if (++n > 1) { const e = new Error('free limit used up'); e.code = 'AI_EXHAUSTED'; e.retryAt = '2026-12-18T00:00:00Z'; throw e; } return gen(p); };
  await assert.rejects(() => runStudyAidsJob({ id: 'J', payload: { courseId: 'C1' } }, report, { api: f.api, gen: limited }), (e) => e.code === 'AI_EXHAUSTED' && /1 of 2 lessons/.test(e.message));
  assert.ok(f.saved.some(x => x.lessonId === 'L1'), 'lesson 1 was saved before the limit');
});

test('a lesson with almost no text is skipped with a reason, with no model call', async () => {
  let calls = 0;
  const r = await draftsForLesson({ course: { id: 'C' }, lesson: { id: 'L', title: 'T', sections: [{ section_type: 'markdown', content: 'tiny' }] }, existing: new Set(), redo: false, gen: async () => { calls++; return { json: {} }; }, A: async () => ({}) });
  assert.equal(calls, 0); assert.equal(r.items.length, 0); assert.match(r.dropped[0].why, /too little text/);
});

test('the study_aids role uses only the free chain: Gemini Flash Lite, then Groq, then Workers AI, and no paid provider', () => {
  const keys = { GEMINI_API_KEY: 'x', GROQ_API_KEY: 'x', CF_ACCOUNT_ID: 'x', CF_API_TOKEN: 'x', META_API_KEY: 'x', DEEPINFRA_API_KEY: 'x' };
  const prev = process.env.AI_ALLOW_PAID; delete process.env.AI_ALLOW_PAID;
  try {
    const route = routeFor('study_aids', keys).map(e => e.key);
    assert.ok(route.length >= 3);
    assert.match(route[0], /gemini.*flash-lite/);
    assert.ok(route.some(k => k.startsWith('groq')) && route.some(k => k.startsWith('cloudflare')));
    assert.ok(!route.some(k => /^(meta|deepinfra|modal)/.test(k)), route.join(','));
  } finally { if (prev !== undefined) process.env.AI_ALLOW_PAID = prev; }
});

test('helpers: headings are read from the lesson; checkpoints from the video block', () => {
  assert.deepEqual(sectionsOf(LESSON_TEXT).map(s => s.title), ['Liability caps', 'Indemnity', 'Key takeaways']);
  assert.deepEqual(checkpointsOfLesson(lesson('L1', [videoSection])).map(c => [c.id, c.answerText]), [['v1:s2', 'Limits what one side can owe']]);
});

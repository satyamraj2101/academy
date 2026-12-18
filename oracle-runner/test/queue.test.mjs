import { test } from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { reviewDraftJob, reviewIsPending, REVIEW_JOB } from '../src/cloud/review-draft.mjs';
import { VIDEO_JOBS } from '../src/cloud/video-edit.mjs';
import { resetAiState } from '../src/ai.mjs';
import { resetSharedQuota } from '../src/shared-quota.mjs';

const realFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = realFetch; resetAiState(); resetSharedQuota(); });

test('the queued review is a job the video worker takes', () => {
  assert.equal(REVIEW_JOB, 'lesson_script_review');
  assert.ok(VIDEO_JOBS.includes(REVIEW_JOB));
});

test('a review that could not be completed is pending; one switched off on purpose is not', () => {
  assert.equal(reviewIsPending({ skipped: 'AI capacity for "judge" is used up for now' }), true);
  assert.equal(reviewIsPending({ incomplete: 'the reviewer scored 6 of 9 scenes' }), true);
  assert.equal(reviewIsPending({ skipped: 'switched off (AI_NO_REVIEW)' }), false);
  assert.equal(reviewIsPending({ skipped: null, incomplete: null }), false);
  assert.equal(reviewIsPending(null), false);
});

// ---------------------------------------------------------------- a saved draft, a studio that answers, a reviewer that answers
const N = 5;
const scene = (i) => ({ id: `s${i + 1}`, narration: `Scene ${i + 1} says something specific. It ends with ${i + 1}.` });
const draft = (over = {}) => ({
  id: 'd1', status: 'review', script: { title: 'T', scenes: Array.from({ length: N }, (_, i) => scene(i)) }, parts: Array.from({ length: N }, (_, i) => scene(i)),
  plan: { objectives: ['Define a thing'], scenes: Array.from({ length: N }, (_, i) => ({ kind: i === 0 ? 'hook' : i === N - 1 ? 'recap' : 'define', topic: `t${i}`, objectives: [1] })) },
  review: { pending: true, retryAt: '2026-12-16T08:00:00.000Z', skipped: 'AI capacity used up', minutes: 4, writers: { 'gemini:gemini-3.1-flash-lite': 14 }, warnings: ['the script was not reviewed by a second model: x', 'scene needed a manual look: s2'], dismissed: ['short: something'], flags: [{ level: 'warn', text: 'old' }], stats: { calls: 20 } },
  ...over,
});
const LESSON = { lesson: { title: 'A lesson', content_body: '', content_type: 'blocks', sections: [{ section_type: 'markdown', content: 'A thing is defined here. '.repeat(30) }] }, position: { first: false } };
const mkApi = (d, patches) => async (path, opts = {}) => {
  if (opts.method === 'PATCH') { patches.push(opts.body); return { ok: true }; }
  if (path.includes('course-brief')) return { text: 'The company is called Acme.' };
  if (path.includes('video-drafts?id=')) return d;
  throw new Error('unexpected ' + path);
};
const rows = (score) => Array.from({ length: N }, (_, i) => ({ n: i + 1, scores: { accuracy: score, clarity: score, concreteness: score, flow: score, focus: score }, issues: score <= 3 ? ['weak'] : [], fix: score <= 3 ? 'Make it clearer.' : '' }));
const lessonAnswer = { summary: 'ok', coverage: [{ objective: 1, taught: true, checked: true, note: '' }], repeats: [], order: [], issues: [] };
const ENV = { AI_RETRY_BASE_MS: '1', AI_SHARED_QUOTA: 'off', AI_REGISTRY: 'off', AI_JUDGE: 'groq:openai/gpt-oss-120b', GROQ_API_KEY: 'g', AI_MAX_WAIT_MS: '2000', AI_LIMITS: JSON.stringify({ groq: { rpm: 1e6, tpm: 1e9, rpd: 1e9, concurrency: 8 } }) };
const groqReply = (score) => async (u, init) => {
  const asked = JSON.parse(init.body).messages.map(m => m.content).join('\n');
  const isLesson = /Read ALL the scenes below/.test(asked);
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(isLesson ? lessonAnswer : { scenes: rows(score) }) } }], usage: {} }), { status: 200 });
};
const job = { id: 'j1', payload: { courseId: 'c1', lessonId: 'l1', draftId: 'd1' } };

test('a queued review scores the saved scenes, clears "waiting", and brings the draft\'s review and flags up to date', async () => {
  globalThis.fetch = groqReply(2);
  const patches = [];
  const out = await reviewDraftJob(job, { env: ENV, deps: { api: mkApi(draft(), patches), fetchLesson: async () => LESSON } });
  assert.equal(out.draftId, 'd1'); assert.equal(out.scenes, N); assert.equal(out.weak, N);
  assert.equal(patches.length, 1);
  const rv = patches[0].review;
  assert.equal(patches[0].id, 'd1');
  assert.equal(rv.pending, false); assert.equal(rv.skipped, null); assert.equal(rv.retryAt, null); assert.equal(rv.incomplete, null);
  assert.equal(rv.scenes.length, N); assert.ok(rv.scenes.every(s => s.by === 'groq:openai/gpt-oss-120b' && s.min === 2));
  assert.deepEqual(rv.dismissed, ['short: something'], 'what a person dismissed stays dismissed');
  assert.equal(rv.minutes, 4, 'the rest of the earlier review is kept');
  assert.equal(rv.stats.calls, 20); assert.ok(rv.stats.queuedReview.calls >= 2);
  const text = rv.flags.map(f => f.text).join(' | ');
  assert.match(text, /rates 5 scenes low/, 'the new scores become flags');
  assert.doesNotMatch(text, /not reviewed/, 'the "not reviewed" flag is gone now that it was reviewed');
  assert.match(text, /manual look/, 'other warnings stay');
  assert.ok(rv.reviewedLater && rv.open.length >= 1);
});

test('a script that scores well comes out clean and approvable', async () => {
  globalThis.fetch = groqReply(5);
  const patches = [];
  await reviewDraftJob(job, { env: ENV, deps: { api: mkApi(draft({ review: { ...draft().review, warnings: [] } }), patches), fetchLesson: async () => LESSON } });
  const rv = patches[0].review;
  assert.equal(rv.pending, false); assert.equal(rv.summary.weak.length, 0);
  assert.equal(rv.flags.filter(f => /low|not reviewed/.test(f.text)).length, 0);
});

test('a draft that is no longer in review (rejected, approved, replaced) is left alone', async () => {
  const patches = []; let asked = 0; globalThis.fetch = async () => { asked++; throw new Error('no AI call expected'); };
  const out = await reviewDraftJob(job, { env: ENV, deps: { api: mkApi(draft({ status: 'rejected' }), patches), fetchLesson: async () => LESSON } });
  assert.match(out.skipped, /"rejected"/); assert.equal(patches.length, 0); assert.equal(asked, 0);
  const none = await reviewDraftJob(job, { env: ENV, deps: { api: async () => null, fetchLesson: async () => LESSON } });
  assert.match(none.skipped, /gone/);
  const empty = await reviewDraftJob(job, { env: ENV, deps: { api: mkApi(draft({ parts: [] }), patches), fetchLesson: async () => LESSON } });
  assert.match(empty.skipped, /no saved scenes/);
  await assert.rejects(reviewDraftJob({ id: 'x', payload: {} }, { env: ENV }), /missing the course, lesson or draft/);
});

test('when the free reviewers are used up again the error reaches the caller (the job goes back in the queue) and the draft is not touched', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'daily limit' } }), { status: 429, headers: { 'retry-after': '86400' } });
  const patches = [];
  await assert.rejects(reviewDraftJob(job, { env: { ...ENV, AI_MAX_WAIT_MS: '50' }, deps: { api: mkApi(draft(), patches), fetchLesson: async () => LESSON } }), (e) => e.code === 'AI_EXHAUSTED' && !!e.retryAt);
  assert.equal(patches.length, 0, 'it stays pending');
});

test('a real failure (not a limit) stops the waiting: the script becomes approvable, flagged as not reviewed', async () => {
  globalThis.fetch = async () => new Response('boom', { status: 500 });
  const patches = [];
  const out = await reviewDraftJob(job, { env: { ...ENV, AI_BREAKER_AFTER: '99' }, deps: { api: mkApi(draft(), patches), fetchLesson: async () => LESSON } });
  assert.ok(out.gaveUp);
  const rv = patches[0].review;
  assert.equal(rv.pending, false); assert.ok(rv.skipped);
  assert.match(rv.flags.map(f => f.text).join(' | '), /not reviewed by a second model/);
  assert.deepEqual(rv.dismissed, ['short: something']);
});

test('a first lesson\'s scene numbers are the ones the studio shows (the classroom scene is second)', async () => {
  globalThis.fetch = groqReply(2);
  const patches = [];
  await reviewDraftJob(job, { env: ENV, deps: { api: mkApi(draft(), patches), fetchLesson: async () => ({ ...LESSON, position: { first: true } }) } });
  assert.deepEqual(patches[0].review.scenes.map(s => s.n), [1, 3, 4, 5, 6]);
});

test('"reviewed by the writer\'s family" is said only when a model of that family really scored', async () => {
  const { ranInWriterFamily } = await import('../src/stage/review.mjs');
  const writers = new Map([['gemini:gemini-3.1-flash-lite', 14], ['gemini:gemini-3.5-flash-lite', 2]]);
  assert.equal(ranInWriterFamily([{ by: 'cloudflare:@cf/openai/gpt-oss-120b' }, { by: 'groq:openai/gpt-oss-120b' }], writers), false, 'a later stage answered, with another family');
  assert.equal(ranInWriterFamily([{ by: 'groq:openai/gpt-oss-120b' }, { by: 'gemini:gemini-3.5-flash' }], writers), true);
  assert.equal(ranInWriterFamily([{ by: 'panel:groq:openai/gpt-oss-120b+gemini:gemini-3.5-flash-lite' }], writers), true, 'one member of a panel was of the writer\'s family');
  assert.equal(ranInWriterFamily([{ by: 'panel:groq:openai/gpt-oss-120b+cloudflare:@cf/meta/llama-3.3-70b-instruct-fp8-fast' }], writers), false);
  assert.equal(ranInWriterFamily([{ by: 'gemini:gemini-3.5-flash' }], new Map()), false, 'no known writer: nothing to be the same as');
  assert.equal(ranInWriterFamily([], writers), false);
});

test('a queued review keeps the "same family" note only when it was true', async () => {
  // the first stage (other families) is used up, so the whole chain answers; here the chain's answer comes from groq, a different family from the Gemini writer
  const env = { ...ENV, AI_JUDGE: 'groq:openai/gpt-oss-120b' };
  globalThis.fetch = groqReply(5);
  const patches = [];
  await reviewDraftJob(job, { env, deps: { api: mkApi(draft(), patches), fetchLesson: async () => LESSON } });
  assert.equal(patches[0].review.sameFamily, null);
  assert.doesNotMatch(patches[0].review.flags.map(f => f.text).join(' | '), /same model family/);
});

test('a queued review enforces the course\'s own rules on the saved script: a break is a blocking flag with a plain reason, and the length is checked against the lesson\'s approved length', async () => {
  globalThis.fetch = groqReply(5);
  const patches = [];
  const coursePlan = {
    brief: { topic: 'T', duration: 'Lessons run 8 to 12 minutes.', tone: 'Plain.' },
    requirements: { avoid: ['Marketing language, and exclamation marks.', 'Naming any CLM product or vendor, ranking them or making claims.'], examples: [], facts: [] },
    glossary: [], lessons: [{ id: 'l1', title: 'A lesson', moduleNo: 1, no: 1, n: 1, notes: '', longer: { minutes: 10, approved: true, reason: 'A long topic.' } }],
  };
  const bad = draft({ review: { ...draft().review, warnings: [] } });
  bad.script.scenes[1].narration = 'Scene 2 says something! Use Ironclad for it.';
  await reviewDraftJob(job, { env: ENV, deps: { api: mkApi(bad, patches), fetchLesson: async () => ({ ...LESSON, lesson: { ...LESSON.lesson, id: 'l1', coursePlan } }) } });
  const rv = patches[0].review;
  assert.deepEqual(rv.rules.active, ['no exclamation marks', 'no marketing language', 'no product, vendor or ranking claims']);
  assert.ok(rv.rules.problems.some(p => /^scene 2 \(s2\): an exclamation mark in the narration/.test(p)) && rv.rules.problems.some(p => /"Ironclad"/.test(p)));
  assert.ok(rv.flags.some(f => f.level === 'block' && /Ironclad/.test(f.text)), 'a person must rewrite the scene or dismiss the flag');
  // lessons run 4 to 6 minutes (the brief's own wording does not change that); only an approved longer lesson has its own length, and a 4-minute script is short for it
  assert.ok(rv.flags.some(f => /too short: about 4 minutes.*approved length is about 10 minutes/.test(f.text)), 'the approved length per lesson comes from the plan');
});

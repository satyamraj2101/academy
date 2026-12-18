// Course discovery engine: sizing, reading documents, finding passages, and designing a detailed outline. A fake model stands in for the AI,
// so the decisions of the pipeline (retry a bad plan, add what is missing, repair what is thin, never invent) are checked exactly.
import test from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { cleanOptions, targetShape, LIMITS } from '../src/discovery/shape.mjs';
import { chunkText, retrieve, overlap, words, outlineOf } from '../src/discovery/chunk.mjs';
import { cleanPiece, mergePieces, analyzeResource, fnv, piecePrompt, CHUNK_CHARS } from '../src/discovery/analyze.mjs';
import { normalizePlan, planProblems, normalizeDetail, isThin, coverageOf, digestOf, planPrompt, detailPrompt, draftOutline } from '../src/discovery/outline.mjs';
import { runDiscoveryJob } from '../src/discovery/draft.mjs';

// ------------------------------------------------------------------ sizing
test('options are cleaned and 0 means "decide for me"', () => {
  assert.deepEqual(cleanOptions(null), { modules: 0, lessonsPerModule: 0, lessonMinutes: 8, totalHours: 0, depth: 'standard', approach: 'concepts', mode: 'replace', guidance: '', resourceIds: [] });
  const o = cleanOptions({ modules: 99, lessonsPerModule: -3, lessonMinutes: 1, totalHours: 2.26, depth: 'bogus', approach: 'cases', mode: 'append', guidance: '  a   b ', resourceIds: ['ok-1', 'bad id!', 7] });
  assert.equal(o.modules, LIMITS.modules); assert.equal(o.lessonsPerModule, 0); assert.equal(o.lessonMinutes, 3); assert.equal(o.totalHours, 2.5);
  assert.equal(o.depth, 'standard'); assert.equal(o.approach, 'cases'); assert.equal(o.mode, 'append'); assert.equal(o.guidance, 'a b'); assert.deepEqual(o.resourceIds, ['ok-1']);
});

test('the size follows what the creator fixed, then the time, then the material', () => {
  assert.deepEqual(targetShape({ modules: 5, lessonsPerModule: 4, lessonMinutes: 10 }), { modules: 5, lessonsPerModule: 4, lessons: 20, minutes: 200 });
  assert.deepEqual(targetShape({ totalHours: 4, lessonMinutes: 8 }), { modules: 8, lessonsPerModule: 4, lessons: 32, minutes: 256 });
  assert.deepEqual(targetShape({ totalHours: 4, lessonMinutes: 8, modules: 4 }).lessons, 32);
  assert.equal(targetShape({ totalHours: 4, lessonMinutes: 8, modules: 4 }).lessonsPerModule, 8);
  assert.equal(targetShape({ totalHours: 4, lessonMinutes: 8, lessonsPerModule: 4 }).modules, 8);
  assert.equal(targetShape({}).lessons, 12);                                    // nothing known: a small course
  assert.ok(targetShape({}, 40).lessons > targetShape({}, 10).lessons);        // more material, more lessons
  assert.ok(targetShape({ depth: 'deep' }, 20).lessons > targetShape({ depth: 'overview' }, 20).lessons);
  const huge = targetShape({ modules: 12, lessonsPerModule: 15 });
  assert.ok(huge.lessons <= LIMITS.lessons, `${huge.lessons}`);
});

// ------------------------------------------------------------------ chunks and passages
const doc = (n) => Array.from({ length: n }, (_, i) => `## Section ${i + 1}\n\n${`Sentence about topic ${i + 1}. `.repeat(40)}\n\nMore on topic ${i + 1} with the keyword alpha${i}.`).join('\n\n');

test('a document is cut at paragraph borders with its headings kept, and nothing is lost', () => {
  const text = doc(12), chunks = chunkText(text, 2000);
  assert.ok(chunks.length > 3);
  assert.ok(chunks.every(c => c.text.length <= 2600), chunks.map(c => c.text.length).join());
  assert.equal(chunks.map(c => c.text).join('\n\n').replace(/\s+/g, ' ').trim(), text.replace(/\s+/g, ' ').trim());
  assert.equal(chunks[0].heading, 'Section 1');
  assert.ok(outlineOf(chunks).length >= 6);
  assert.deepEqual(chunkText('', 100), []);
  assert.equal(chunkText('x'.repeat(30) + '. ' + 'y'.repeat(30), 20).length >= 2, true);   // one long paragraph is still cut
});

test('the passages for a lesson are the ones that talk about it', () => {
  const docs = [{ id: 'r1', name: 'api.md', chunks: chunkText(doc(10), 1500) }, { id: 'r2', name: 'other.md', chunks: chunkText('Completely different text about gardening and soil and compost. '.repeat(30), 1500) }];
  const r = retrieve(docs, 'topic 7 alpha6', { k: 2, maxChars: 4000 });
  assert.ok(r.text.includes('alpha6'), r.text.slice(0, 200));
  assert.ok(r.used.every(u => u.resourceId === 'r1'));
  assert.ok(r.text.length <= 4200);
  assert.equal(retrieve(docs, 'the and of', {}).text, '');
  assert.equal(retrieve(docs, 'gardening compost', { k: 1 }).used[0].resourceId, 'r2');
});

test('a "must cover" item is found by its words, with endings ignored', () => {
  assert.ok(overlap('Authenticate with a token', 'How to authenticate using a bearer token') >= 0.6);
  assert.ok(overlap('Webhooks', 'We cover templates and envelopes') < 0.3);
  assert.equal(overlap('', 'x'), 1);
  assert.deepEqual(words('The Quick brown fox, and 42'), ['quick', 'brown', 'fox']);
});

// ------------------------------------------------------------------ reading documents
test('the notes from a piece of a document are cleaned and capped', () => {
  const p = cleanPiece({ section: ' A ', topics: Array.from({ length: 20 }, (_, i) => ({ name: `T${i}`, summary: 's', level: 'weird' })), terms: [{ term: 'x', definition: '' }, { term: 'ok', definition: 'd' }], procedures: [{ name: 'p', steps: [] }, { name: 'q', steps: ['a', 'b'] }], facts: ['f', 7, ''] });
  assert.equal(p.section, 'A'); assert.equal(p.topics.length, 8); assert.equal(p.topics[0].level, 'basic');
  assert.deepEqual(p.terms, [{ term: 'ok', definition: 'd' }]); assert.deepEqual(p.procedures.map(x => x.name), ['q']); assert.deepEqual(p.facts, ['f']);
  assert.deepEqual(cleanPiece(null).topics, []);
});

test('pieces are merged without repeats', () => {
  const a = cleanPiece({ section: 'A', topics: [{ name: 'Tokens', summary: 'x' }], terms: [{ term: 'JWT', definition: 'a token' }] });
  const b = cleanPiece({ section: 'B', topics: [{ name: 'tokens', summary: 'y' }, { name: 'Scopes', summary: 'z' }], terms: [{ term: 'jwt', definition: 'again' }] });
  const m = mergePieces([a, b]);
  assert.equal(m.topics.length, 2); assert.equal(m.terms.length, 1); assert.deepEqual(m.sections.map(s => s.title), ['A', 'B']);
});

test('a whole document is read part by part, and one part that fails does not stop the rest', async () => {
  const text = doc(12).repeat(1);
  let calls = 0;
  const ask = async (task, prompt) => {
    calls++;
    if (/part 2 of/.test(prompt)) throw new Error('model said no');
    if (/Reply with ONLY JSON: \{"title"/.test(prompt)) return { title: 'API guide', summary: 'Covers the API.', level: 'intermediate' };
    const n = /part (\d+) of/.exec(prompt)[1];
    return { section: `S${n}`, summary: `Part ${n}`, topics: [{ name: `Topic ${n}`, summary: 'x', level: 'basic' }], terms: [{ term: `Term${n}`, definition: 'd' }] };
  };
  const seen = [];
  const { analysis, chunks } = await analyzeResource(ask, { id: 'r1', name: 'guide.md', text }, { onPart: (i, n) => seen.push([i, n]) });
  assert.ok(chunks.length >= 1);
  const parts = Math.ceil(text.length / CHUNK_CHARS);
  assert.equal(analysis.partsFailed, chunks.length > 1 ? 1 : 0);
  assert.equal(analysis.title, 'API guide');
  assert.equal(analysis.topics.length, chunks.length - analysis.partsFailed);
  assert.deepEqual(seen.at(-1), [chunks.length, chunks.length]);
  assert.ok(calls >= chunks.length, `${calls} calls for ${parts} parts`);
  assert.ok(analysis.minutesToRead >= 1 && analysis.words > 100);
});

test('when the AI runs out of capacity the whole read stops, so it can be resumed', async () => {
  const ask = async () => { const e = new Error('limit'); e.code = 'AI_EXHAUSTED'; throw e; };
  await assert.rejects(analyzeResource(ask, { id: 'r', name: 'x', text: 'Some text. '.repeat(50) }), e => e.code === 'AI_EXHAUSTED');
  assert.notEqual(fnv('a'), fnv('b')); assert.equal(fnv('same'), fnv('same'));
  assert.match(piecePrompt('d.md', 0, 3, 'T'), /part 1 of 3 of the document "d.md"/);
});

// ------------------------------------------------------------------ the outline
const resources = [
  { id: 'r1', name: 'api-guide.md', note: '', text: '', analysis: { title: 'API guide', summary: 'How to use the API.', level: 'intermediate', minutesToRead: 30, sections: [{ title: 'Authentication', summary: 'Tokens' }, { title: 'Envelopes', summary: 'Sending' }], topics: [{ name: 'Tokens', summary: 'Getting a token', level: 'basic' }, { name: 'Envelopes', summary: 'Sending one', level: 'basic' }], terms: [{ term: 'Token', definition: 'x' }], procedures: [{ name: 'Get a token', steps: ['a'] }] }, chunks: chunkText('## Authentication\n\nGet a token by posting your key. Tokens expire after one hour.\n\n## Envelopes\n\nSend an envelope with the send call. The response holds the envelope id.', 400) },
  { id: 'r2', name: 'unused.md', note: '', text: '', analysis: { title: 'Unused', summary: 'Nothing relevant.', level: 'basic', minutesToRead: 5, sections: [], topics: [], terms: [], procedures: [] }, chunks: chunkText('Completely unrelated gardening notes. '.repeat(10), 400) },
];
const ctxOf = (over = {}) => ({
  brief: { topic: 'Using the API', audience: 'Consultants new to the API', level: 'Beginner', goal: 'Authenticate and send an envelope', duration: '', tone: 'practical' },
  requirements: { must: ['Authenticate with a token', 'Send an envelope', 'Handle webhooks'], avoid: [], examples: [], facts: [] },
  notes: [], glossary: [], existing: [], resources, options: cleanOptions({ modules: 2, lessonsPerModule: 2, lessonMinutes: 8 }), ...over,
});
const plan2x2 = () => ({ title: 'Using the API', modules: [
  { title: 'Getting in', description: 'Access', objectives: ['Get a token'], lessons: [{ title: 'Module 1: How tokens work', summary: 'Explains what a token is and how long it lasts.', minutes: 8, sources: [{ resource: 'r1', section: 'Authentication' }, { resource: 'nope', section: 'x' }], covers: ['Authenticate with a token'] }, { title: 'Getting a token', summary: 'Shows how to post the key and read the token.', sources: [{ resource: 'r1', section: 'Authentication' }] }] },
  { title: 'Sending', description: 'Envelopes', objectives: ['Send an envelope'], lessons: [{ title: 'The send call', summary: 'Shows the send call and what comes back.', sources: [{ resource: 'r1', section: 'Envelopes' }], covers: ['Send an envelope'] }, { title: 'Reading the response', summary: 'Explains the envelope id in the response.', sources: [{ resource: 'r1', section: 'Envelopes' }] }] },
] });
const goodDetail = (titles) => ({ lessons: titles.map(t => ({ title: t, summary: `This lesson teaches ${t.toLowerCase()} step by step with the values from the guide.`, objectives: [`Explain ${t.toLowerCase()}`], keyPoints: ['Tokens expire after one hour', 'The key goes in the body'], example: 'Post the key and read the token from the reply.', mistake: 'Using an expired token.', include: '', questions: [], terms: [{ term: 'Token', definition: 'A short-lived credential.' }] })) });
const titlesIn = (prompt) => [...prompt.matchAll(/^\d+\. "([^"]+)"/gm)].map(m => m[1]);

function fakeAsk(over = {}) {
  const log = [];
  const ask = async (task, prompt, opts) => {
    log.push({ task, prompt, opts });
    if (over.fn) { const r = await over.fn(task, prompt, log); if (r !== undefined) return r; }
    if (/Design the outline/.test(prompt)) return plan2x2();
    if (/NOT FOUND IN ANY LESSON/.test(prompt)) return { items: [{ item: 'Handle webhooks', action: 'add', module: 'Sending', after: 'Reading the response', title: 'Handling webhooks', summary: 'Shows how a callback tells you an envelope changed.' }] };
    if (/writing the detailed plan/.test(prompt)) return goodDetail(titlesIn(prompt));
    throw new Error(`unexpected prompt: ${prompt.slice(0, 80)}`);
  };
  return { ask, log };
}

test('a plan is cleaned: numbering removed, unknown documents dropped, empty lessons removed', () => {
  const p = normalizePlan(plan2x2(), resources);
  assert.equal(p.modules[0].lessons[0].title, 'How tokens work');
  assert.deepEqual(p.modules[0].lessons[0].sources, [{ resource: 'r1', section: 'Authentication' }]);
  assert.equal(normalizePlan({ modules: [{ title: 'x', lessons: [{ title: '' }] }] }, resources).modules.length, 0);
});

test('a plan is checked against the size that was asked for', () => {
  const shape = targetShape({ modules: 2, lessonsPerModule: 2 });
  assert.deepEqual(planProblems(normalizePlan(plan2x2(), resources), shape), []);
  const five = { modules: Array.from({ length: 5 }, (_, i) => ({ title: `M${i}`, lessons: [{ title: `L${i}`, summary: 'A summary with enough words in it.' }] })) };
  assert.ok(planProblems(normalizePlan(five, resources), shape).some(p => /must be 2 modules/.test(p)));
  const dup = normalizePlan({ modules: [{ title: 'A', lessons: [{ title: 'Same', summary: 'x' }, { title: 'same', summary: 'A summary with enough words in it.' }] }] }, resources);
  assert.ok(planProblems(dup, targetShape({ modules: 1, lessonsPerModule: 2 })).some(p => /appears twice|no real summary/.test(p)));
});

test('the planning prompt carries the creator\'s answers, the documents, the size and the rules', () => {
  const ctx = ctxOf({ options: cleanOptions({ modules: 2, lessonsPerModule: 2, lessonMinutes: 10, depth: 'deep', approach: 'hands-on', guidance: 'Focus on errors' }) });
  const p = planPrompt(ctx, targetShape(ctx.options), ['The lesson "X" appears twice.']);
  for (const re of [/COURSE TOPIC: Using the API/, /MUST COVER:\n- Authenticate with a token/, /\[r1\] api-guide\.md: API guide/, /Sections: "Authentication"/, /2 modules, about 2 lessons/, /about 10 minutes, which is about 1300 spoken words/, /Deep: each topic explained thoroughly/, /Teach by doing/, /Focus on errors/, /FIX THEM:\n- The lesson "X" appears twice/, /Never invent|Do not add topics the documents do not support/]) assert.match(p, re);
});

test('the detail prompt gives only the passages that belong to the module and forbids inventing', () => {
  const ctx = ctxOf(), p = normalizePlan(plan2x2(), resources);
  const prompt = detailPrompt(ctx, p.modules[0], p.modules[0].lessons, '[api-guide.md, Authentication]\nGet a token by posting your key.');
  assert.match(prompt, /Get a token by posting your key/);
  assert.match(prompt, /Never invent a fact, number, name, endpoint, field, setting or quotation/);
  assert.match(prompt, /1\. "How tokens work"/);
  assert.match(prompt, /Comes from: api-guide\.md, Authentication/);
});

test('the detail is matched back to the planned lessons and thin ones are recognised', () => {
  const planned = normalizePlan(plan2x2(), resources).modules[0].lessons;
  const d = normalizeDetail({ lessons: [{ title: 'getting a token', summary: 'Short', objectives: [], keyPoints: ['one'] }] }, planned);
  assert.equal(d[0].summary, planned[0].summary);          // the answer belongs to lesson 2 by its title, so lesson 1 keeps its planned summary
  assert.equal(d.length, 2);
  assert.equal(d[1].summary, 'Short');
  assert.equal(isThin(d[1]), true);
  assert.equal(d[0].keyPoints.length, 0);
  assert.equal(isThin({ summary: 'This lesson teaches the whole thing in detail.', objectives: ['Do it'], keyPoints: ['a', 'b'] }), false);
});

test('the digest of the documents stays inside its budget and says when a document had no text', () => {
  const many = Array.from({ length: 10 }, (_, i) => ({ ...resources[0], id: `r${i}`, name: `doc${i}.md`, analysis: { ...resources[0].analysis, topics: Array.from({ length: 60 }, (_, j) => ({ name: `Topic ${j}`, summary: 'a summary '.repeat(10), level: 'basic' })) } }));
  assert.ok(digestOf(many, 6000).length <= 6000);
  assert.match(digestOf([{ id: 'x', name: 'scan.pdf', note: '', analysis: null }]), /no readable text/);
});

test('a full draft: the plan, a detailed lesson for each, the sources in the notes, the unused document reported', async () => {
  const { ask, log } = fakeAsk();
  const steps = [];
  const out = await draftOutline(ask, ctxOf({ requirements: { must: ['Authenticate with a token', 'Send an envelope'], avoid: [], examples: [], facts: [] } }), { step: s => steps.push(s) });
  assert.equal(out.modules.length, 2);
  assert.deepEqual(out.modules.map(m => m.lessons.length), [2, 2]);
  const first = out.modules[0].lessons[0];
  assert.equal(first.title, 'How tokens work');
  assert.ok(first.keyPoints.length >= 2 && first.objectives.length >= 1 && first.example);
  assert.match(first.notes, /Drafted from: api-guide\.md, Authentication/);
  assert.deepEqual(first.resourceIds, ['r1']);
  assert.deepEqual(out.unusedResources, ['unused.md']);
  assert.deepEqual(out.glossary, [{ term: 'Token', definition: 'A short-lived credential.' }]);
  assert.ok(out.coverage.every(c => c.covered));
  assert.equal(out.weak.length, 0);
  assert.deepEqual(out.modules.flatMap(m => m.lessons).filter(l => !/^les_/.test(l.id)), []);
  assert.ok(steps.some(s => /Planning about 2 modules and 4 lessons/.test(s)) && steps.includes('Writing the lessons'));
  assert.equal(log.filter(l => /writing the detailed plan/.test(l.prompt)).length, 2);       // one call per module
  assert.ok(log.every(l => l.task === 'outline'));
});

test('a plan of the wrong size is sent back with the problem named, and the second try is used', async () => {
  let plans = 0;
  const { ask, log } = fakeAsk({ fn: async (task, prompt) => { if (/Design the outline/.test(prompt)) { plans++; if (plans === 1) return { title: 'x', modules: [{ title: 'Only', lessons: [{ title: 'One', summary: 'A summary with enough words in it.' }] }] }; } } });
  const out = await draftOutline(ask, ctxOf(), {});
  assert.equal(plans, 2);
  assert.match(log.filter(l => /Design the outline/.test(l.prompt))[1].prompt, /There must be about 4 lessons in all, not 1/);
  assert.equal(out.modules.length, 2);
});

test('a "must cover" item that no lesson teaches becomes a lesson, written from the documents', async () => {
  const { ask, log } = fakeAsk();
  const out = await draftOutline(ask, ctxOf(), {});
  const added = out.modules[1].lessons.map(l => l.title);
  assert.deepEqual(added, ['The send call', 'Reading the response', 'Handling webhooks']);
  assert.equal(out.stats.addedForCoverage, 1);
  assert.ok(out.coverage.find(c => c.item === 'Handle webhooks').covered);
  const cover = log.find(l => /NOT FOUND IN ANY LESSON/.test(l.prompt));
  assert.match(cover.prompt, /- Handle webhooks/);
  assert.ok(out.modules[1].lessons[2].keyPoints.length >= 2, 'the new lesson was detailed too');
});

test('a thin lesson gets a second try, and a worse second answer never replaces a better first one', async () => {
  let detailCalls = 0;
  const thin = (titles) => ({ lessons: titles.map(t => ({ title: t, summary: 'Short.', objectives: [], keyPoints: [] })) });
  const { ask } = fakeAsk({ fn: async (task, prompt) => { if (/writing the detailed plan/.test(prompt)) { detailCalls++; return /Your last answer was too thin/.test(prompt) ? goodDetail(titlesIn(prompt)) : (detailCalls === 1 ? thin(titlesIn(prompt)) : goodDetail(titlesIn(prompt))); } } });
  const out = await draftOutline(ask, ctxOf({ requirements: { must: [], avoid: [], examples: [], facts: [] } }), {});
  assert.equal(out.stats.repaired, 2);
  assert.ok(out.modules[0].lessons.every(l => l.keyPoints.length >= 2));

  const { ask: ask2 } = fakeAsk({ fn: async (task, prompt) => { if (/writing the detailed plan/.test(prompt)) return /too thin/.test(prompt) ? thin(titlesIn(prompt)) : goodDetail(titlesIn(prompt)); } });
  const keep = await draftOutline(ask2, ctxOf({ requirements: { must: [], avoid: [], examples: [], facts: [] } }), {});
  assert.ok(keep.modules[0].lessons.every(l => l.keyPoints.length >= 2));
});

test('what the documents do not say becomes a question for the creator, not an invented fact', async () => {
  const { ask } = fakeAsk({ fn: async (task, prompt) => { if (/writing the detailed plan/.test(prompt)) { const d = goodDetail(titlesIn(prompt)); d.lessons[0].example = ''; d.lessons[0].questions = ['Which environment should the example use?']; return d; } } });
  const out = await draftOutline(ask, ctxOf({ requirements: { must: [], avoid: [], examples: [], facts: [] } }), {});
  assert.equal(out.modules[0].lessons[0].example, '');
  assert.match(out.modules[0].lessons[0].notes, /Questions for the creator:\n- Which environment should the example use\?/);
  assert.ok(out.questions.some(q => /How tokens work: Which environment/.test(q)));
});

test('coverage is judged by the words of each item against every lesson', () => {
  const mods = [{ title: 'M', lessons: [{ title: 'Tokens', summary: 'How to authenticate with a bearer token.', keyPoints: [], covers: [] }] }];
  const c = coverageOf(mods, ['Authenticate with a token', 'Webhooks']);
  assert.equal(c[0].covered, true); assert.equal(c[1].covered, false);
});

test('an outline that cannot be made says so plainly', async () => {
  await assert.rejects(draftOutline(async () => ({ title: 'x', modules: [] }), ctxOf(), {}), /could not produce an outline/);
});

// ------------------------------------------------------------------ the job
test('the job reads a PDF the page could not read, analyses every document once, and reuses the analysis next time', async () => {
  const text = '## Authentication\n\nGet a token by posting your key. Tokens expire after one hour.\n\n'.repeat(3);
  const patches = [];
  const session = (analysisFor) => ({ doc: { brief: { topic: 'Using the API', audience: 'Consultants', level: 'Beginner', goal: 'Authenticate and send an envelope', duration: '', tone: '' }, requirements: { must: [], avoid: [], examples: [], facts: [] }, modules: [{ title: 'Old module' }], notes: [], glossary: [] },
    resources: [{ id: 'r1', kind: 'file', name: 'guide.pdf', text: '', analysis: null, analysis_hash: null }, { id: 'r2', kind: 'text', name: 'notes', text, analysis: analysisFor, analysis_hash: analysisFor ? fnv(text) : null }] });
  const mk = (sess) => ({
    call: async (path, o) => { if (o?.method === 'PATCH') { patches.push(o.body); return {}; } return sess; },
    binary: async () => Buffer.from('%PDF'), read: async ({ name }) => { assert.equal(name, 'guide.pdf'); return text; },
  });
  const fake = fakeAsk({ fn: async (task, prompt) => {
    if (task === 'analyze') return /Reply with ONLY JSON: \{"title"/.test(prompt) ? { title: 'Guide', summary: 'About tokens.', level: 'basic' } : { section: 'Authentication', summary: 'Tokens', topics: [{ name: 'Tokens', summary: 'x', level: 'basic' }], terms: [], procedures: [], facts: [], examples: [], warnings: [] };
  } });
  const report = { setStep() {}, set() {}, log() {} };
  const result = await runDiscoveryJob({ payload: { discoveryId: 'd1', options: { modules: 2, lessonsPerModule: 2 } } }, report, { ask: fake.ask, ...mk(session(null)) });
  assert.equal(result.modules.length, 2);
  assert.ok(patches.some(p => p.id === 'r1' && p.text === text), 'the text of the PDF was saved');
  assert.equal(patches.filter(p => p.analysis).length, 2, 'both documents were analysed and saved');
  assert.ok(patches.filter(p => p.analysis).every(p => p.analysisHash));
  assert.deepEqual(result.resources.map(r => r.analysed), [true, true]);
  assert.match(result.note, /Nothing in the discovery has changed/);

  // second run: r2 already has its analysis for this text, so only r1 would be read again; here r1 also has one
  patches.length = 0;
  const cached = { v: 1, title: 'c', summary: 's', level: 'basic', sections: [], topics: [{ name: 'T', summary: 'x', level: 'basic' }], terms: [], procedures: [], minutesToRead: 1, words: 10 };
  const sess = session(cached); sess.resources[0] = { id: 'r1', kind: 'text', name: 'guide', text, analysis: cached, analysis_hash: fnv(text) };
  const fake2 = fakeAsk({ fn: async (task) => { if (task === 'analyze') throw new Error('should not read again'); } });
  const again = await runDiscoveryJob({ payload: { discoveryId: 'd1', options: {} } }, report, { ask: fake2.ask, ...mk(sess) });
  assert.equal(patches.filter(p => p.analysis).length, 0);
  assert.equal(again.modules.length >= 1, true);
});

test('the job refuses to start from nothing', async () => {
  const report = { setStep() {}, set() {}, log() {} };
  await assert.rejects(runDiscoveryJob({ payload: {} }, report, {}), /missing the discovery/);
  await assert.rejects(runDiscoveryJob({ payload: { discoveryId: 'd' } }, report, { call: async () => ({ doc: { brief: { topic: '' } }, resources: [] }) }), /Write a topic or attach a document/);
});

test('"None" is not a question for the creator', () => {
  const planned = normalizePlan(plan2x2(), resources).modules[0].lessons;
  const d = normalizeDetail({ lessons: [{ title: 'How tokens work', summary: 'A summary that has enough words in it.', questions: ['None', 'N/A', 'no questions', 'Which environment should the example use?', 'Ok?'] }] }, planned);
  assert.deepEqual(d[0].questions, ['Which environment should the example use?']);
});

test('a plan with two lessons on the same thing is sent back, and a label such as "(basic)" is not kept in a source', () => {
  const dup = { modules: [{ title: 'A', lessons: [
    { title: 'Verify webhook signatures', summary: 'Shows how to verify the X-Acme-Signature header with HMAC over the raw body.' },
    { title: 'Verifying webhook signatures safely', summary: 'Shows how to verify the X-Acme-Signature header with HMAC over the raw body safely.' },
    { title: 'Retry after a rate limit', summary: 'Explains the Retry-After header and how long to wait before the next call.' }] }] };
  const p = planProblems(normalizePlan(dup, resources), targetShape({ modules: 1, lessonsPerModule: 3 }));
  assert.ok(p.some(x => /teach nearly the same thing/.test(x)), p.join(' | '));
  const ok = { modules: [{ title: 'A', lessons: [{ title: 'Authenticate', summary: 'Shows how to get a token with client credentials.' }, { title: 'Send a contract', summary: 'Shows how to create and send a contract from a template.' }] }] };
  assert.deepEqual(planProblems(normalizePlan(ok, resources), targetShape({ modules: 1, lessonsPerModule: 2 })), []);
  const src = normalizePlan({ modules: [{ title: 'A', lessons: [{ title: 'L', summary: 'x', sources: [{ resource: 'r1', section: 'Authentication (basic)' }] }] }] }, resources);
  assert.equal(src.modules[0].lessons[0].sources[0].section, 'Authentication');
});

// ------------------------------------------------------------------ a plan of 14 modules (10 core, 3 role paths and a finale)
test('the outline drafter plans 14 modules: the shape allows it, the plan keeps all of them, the size check still holds', () => {
  assert.ok(LIMITS.modules >= 14, `the limit is ${LIMITS.modules}`);
  const shape = targetShape({ modules: 14, lessonsPerModule: 5 });
  assert.equal(shape.modules, 14); assert.equal(shape.lessons, 70);
  const lessons = (m) => Array.from({ length: 5 }, (_, j) => ({ title: `${['Renewals','Payments','Notices','Storage','Approvals','Drafting','Signing','Reports','Alerts','Changes'][j]} at ${['bakeries','printers','software sellers','clinics','parts makers','food makers','shops','schools','banks','farms','ports','mills','labs','hotels'][m]}`, summary: ['covers','shows','names','lists','checks','tests','links','sorts'].map(w => `${String.fromCharCode(97 + m)}${String.fromCharCode(97 + j)}k${w}`).join(' '), objectives: ['Explain the idea'] }));
  const raw = (n) => ({ title: 'Course', modules: Array.from({ length: n }, (_, i) => ({ title: `Module ${i + 1}`, description: 'What it covers.', objectives: ['Do it'], lessons: lessons(i) })) });
  const plan = normalizePlan(raw(14), []);
  assert.equal(plan.modules.length, 14);
  assert.deepEqual(planProblems(plan, shape), [], '14 modules for 14 asked is fine');
  assert.match(planProblems(normalizePlan(raw(11), []), shape).join(' '), /There must be 14 modules, not 11/, 'the size check still catches a plan that is the wrong size');
  assert.equal(normalizePlan(raw(LIMITS.modules + 4), []).modules.length, LIMITS.modules, 'the limit is still a limit');
  assert.ok(targetShape({ modules: 99 }).modules <= LIMITS.modules);
});

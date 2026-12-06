// The "draft the outline" job for a course discovery: read every attached document in full, then design and detail the outline.
// It runs on the same worker as the course jobs, with the same free provider chain, and reports its progress to the screen.
import { api, apiBinary } from '../api.mjs';
import { complete } from '../ai.mjs';
import { toText } from '../parse.mjs';
import { analyzeResource, CHUNK_CHARS, fnv, summaryLine } from './analyze.mjs';
import { chunkText } from './chunk.mjs';
import { draftOutline } from './outline.mjs';
import { cleanOptions } from './shape.mjs';

export const DISCOVERY_JOB = 'discovery_draft';
const FILE_TYPES = ['pdf', 'docx', 'pptx'];

/** The default asker: one JSON answer from the right provider chain. */
export function modelAsk(env = process.env) {
  return async (task, prompt, { maxOut } = {}) => {
    const role = task === 'analyze' ? 'analyze' : 'outline';
    const r = await complete(role, prompt, { json: true, env, maxOut });
    return JSON.parse(r.text);
  };
}

const extOf = (name) => (/\.([A-Za-z0-9]{1,8})$/.exec(name || '')?.[1] || '').toLowerCase();

/**
 * deps: { ask, api, apiBinary, toText } (defaults are the real ones; tests pass fakes).
 * Returns the proposal that is stored as the job's result and shown to the creator for review.
 */
export async function runDiscoveryJob(job, report, deps = {}) {
  const { ask = modelAsk(), call = api, binary = apiBinary, read = toText } = deps;
  const p = job.payload || {};
  if (!p.discoveryId) throw new Error('The job is missing the discovery.');
  report.setStep('Reading the discovery');
  const s = await call(`/academy/discovery?id=${encodeURIComponent(p.discoveryId)}&full=1`);
  const options = cleanOptions(p.options);
  let resources = (s.resources || []).filter(r => !options.resourceIds.length || options.resourceIds.includes(r.id));
  if (!s.doc?.brief?.topic?.trim() && !resources.length) throw new Error('Write a topic or attach a document first.');

  // 1. make sure every document has its text (a PDF the page could not read is read here), then read it in full
  const prepared = [];
  const total = Math.max(1, resources.length);
  let done = 0;
  for (const r of resources) {
    let text = r.text || '';
    if (!text.trim() && r.kind === 'file' && FILE_TYPES.includes(extOf(r.name))) {
      report.setStep(`Opening "${r.name}"`);
      try {
        const buffer = await binary(`/academy/discovery-resources?id=${encodeURIComponent(r.id)}&download=1`);
        text = await read({ buffer, name: r.name });
        await call('/academy/discovery-resources', { method: 'PATCH', body: { id: r.id, text, extracted: 'ok' } });
      } catch (e) { report.log?.(`could not read ${r.name}: ${e.message}`); }
    }
    if (!text.trim()) { prepared.push({ ...r, text: '', analysis: null, chunks: [] }); done++; continue; }
    const hash = fnv(text);
    let analysis = r.analysis && r.analysis_hash === hash ? r.analysis : null, chunks = chunkText(text, CHUNK_CHARS);
    if (!analysis) {
      const res = await analyzeResource(ask, { ...r, text }, { onPart: (i, n) => report.setStep(`Reading "${r.name}" (part ${i} of ${n})`) });
      analysis = res.analysis; chunks = res.chunks;
      await call('/academy/discovery-resources', { method: 'PATCH', body: { id: r.id, analysis, analysisHash: hash } });
    }
    prepared.push({ ...r, text, analysis, chunks });
    report.set({ done: ++done, total: total + 1 });
  }

  const resourceSummary = prepared.map(r => ({ id: r.id, name: r.name, analysed: !!r.analysis, summary: r.analysis ? summaryLine(r.analysis) : 'no readable text' }));
  // the creator only asked to have the documents read (so they can see what was found before drafting)
  if (p.analyzeOnly) return { analyzedOnly: true, resources: resourceSummary, note: 'The documents were read. Open "What the AI found" on each one.' };

  // 2. design and detail the outline
  const doc = s.doc;
  const ctx = {
    brief: doc.brief, requirements: doc.requirements, notes: doc.notes || [], glossary: doc.glossary || [], options,
    existing: options.mode === 'append' ? (doc.modules || []).map(m => m.title) : [], resources: prepared,
  };
  const out = await draftOutline(ask, ctx, { step: (t) => report.setStep(t), progress: (d, t) => report.set({ done: total + (d / t), total: total + 1 }) });
  return {
    ...out, options,
    resources: resourceSummary,
    note: 'This is a proposal. Nothing in the discovery has changed until the creator accepts it.',
  };
}

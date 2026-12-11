// Designing a detailed course outline from what the creator wrote and what the attached documents say. Four stages, each checked:
//   0. brief  - the course topic, audience, goal and must-cover list the creator left blank, read from the documents;
//   1. plan   - modules and lesson titles in teaching order, following the documents' own modules and lessons when they have them;
//   2. detail - for every module, the lesson summaries, objectives, key points, examples and common mistakes, written from the exact
//               passages of the documents that belong to that module (not from a skim of the first page);
//   3. cover  - every "must cover" item is looked for in the result; what is missing is added as a lesson or reported;
//   4. repair - lessons with anything still empty get one more try.
// `ask(task, prompt, { maxOut })` returns a parsed JSON object, so all of this runs in tests without a model.
import { retrieve, overlap, words } from './chunk.mjs';
import { LIMITS, targetShape } from './shape.mjs';
import { documentOutline, shapeFromDocument, outlineText, planFromOutline } from './structure.mjs';

const line = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const text = (v, n) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, n) : '');
const list = (v, n, len = 300) => (Array.isArray(v) ? v.map(x => line(typeof x === 'string' ? x : '', len)).filter(Boolean).slice(0, n) : []);
const rid = (p) => `${p}_${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`;
const nWords = (s) => (String(s).match(/\S+/g) || []).length;
/** A question the creator can answer: not "None" or "N/A", which models write when they have nothing to ask. */
const realQuestion = (q) => nWords(q) >= 3 && !/^(none|n\/a|nothing|no questions?|no further|not applicable)\b/i.test(q);
const stripNumbering = (s) => s.replace(/^(module|lesson|part|chapter)\s*\d+\s*[:.\-–—]\s*/i, '').replace(/^\d+(\.\d+)*\s*[:.\-–—)]\s*/, '').trim();

// ---------------------------------------------------------------- what the AI is shown
/** The analysed documents as compact text: what each is, its sections, topics, terms and procedures. Fits `budget` by trimming the longest lists first. */
export function digestOf(resources, budget = 26000) {
  const build = (cap) => resources.map(r => {
    const a = r.analysis;
    if (!a) return `[${r.id}] ${r.name}${r.note ? ` (${r.note})` : ''}: no readable text`;
    const L = [`[${r.id}] ${r.name}: ${a.title}. ${a.summary} (${a.level}, about ${a.minutesToRead} minutes to read)`];
    if (a.sections?.length) L.push(`  Sections: ${a.sections.slice(0, cap.sections).map(s => `"${s.title}"${s.summary ? ` - ${s.summary.slice(0, 110)}` : ''}`).join('; ')}`);
    if (a.topics?.length) L.push(`  Topics: ${a.topics.slice(0, cap.topics).map(t => `${t.name} (${t.level}): ${t.summary.slice(0, 100)}`).join('; ')}`);
    if (a.procedures?.length) L.push(`  Tasks it explains: ${a.procedures.slice(0, cap.procs).map(p => p.name).join('; ')}`);
    if (a.terms?.length) L.push(`  Terms it defines: ${a.terms.slice(0, cap.terms).map(t => t.term).join(', ')}`);
    return L.join('\n');
  }).join('\n\n');
  for (const cap of [{ sections: 30, topics: 40, procs: 15, terms: 40 }, { sections: 20, topics: 25, procs: 10, terms: 25 }, { sections: 12, topics: 15, procs: 6, terms: 12 }, { sections: 8, topics: 8, procs: 4, terms: 6 }]) {
    const t = build(cap); if (t.length <= budget) return t;
  }
  return build({ sections: 4, topics: 4, procs: 2, terms: 3 }).slice(0, budget);
}

const APPROACH = {
  concepts: 'Teach the ideas first, then show how they are used. Each lesson explains one concept clearly before it shows it in practice.',
  'hands-on': 'Teach by doing. Each lesson is built around one task the learner performs, with the steps and what the result should look like.',
  cases: 'Teach through realistic cases. Each lesson starts from a situation the learner will meet, then teaches what is needed to handle it.',
};
const DEPTH = {
  overview: 'An overview: the essentials of each topic only, so a learner knows what exists and when to use it.',
  standard: 'Standard depth: each topic explained so a learner can use it with the documentation at hand.',
  deep: 'Deep: each topic explained thoroughly, with the edge cases, limits and mistakes the material mentions.',
};

function creatorContext(ctx) {
  const b = ctx.brief, q = ctx.requirements, o = ctx.options;
  const L = [`COURSE TOPIC: ${b.topic}`, `AUDIENCE: ${b.audience}`, `LEVEL: ${b.level}`, `GOAL: ${b.goal}`];
  if (b.duration) L.push(`DURATION THE CREATOR HAS IN MIND: ${b.duration}`);
  if (b.tone) L.push(`TONE: ${b.tone}`);
  for (const [k, v] of [['MUST COVER', q.must], ['MUST AVOID', q.avoid], ['REAL EXAMPLES THE CREATOR OFFERS', q.examples], ['FACTS TO RELY ON', q.facts]]) if (v?.length) L.push(`${k}:\n${v.map(x => `- ${x}`).join('\n')}`);
  if (ctx.notes?.length) L.push(`THE CREATOR'S NOTES:\n${ctx.notes.map(n => `- ${n.title}: ${n.text.slice(0, 700)}`).join('\n')}`);
  if (ctx.glossary?.length) L.push(`TERMS ALREADY DEFINED: ${ctx.glossary.map(g => g.term).join(', ')}`);
  if (o.guidance) L.push(`WHAT THE CREATOR ASKED FOR IN THIS DRAFT: ${o.guidance}`);
  return L.join('\n');
}

// ---------------------------------------------------------------- 1. plan
export function planPrompt(ctx, shape, problems = []) {
  const o = ctx.options;
  return `You are an experienced instructional designer. Design the outline of a video course for the creator below. Each lesson becomes one short teaching video.

${creatorContext(ctx)}

THE DOCUMENTS THE CREATOR ATTACHED (already read in full; ids in square brackets):
${digestOf(ctx.resources) || '(none)'}
${ctx.existing?.length ? `\nTHE OUTLINE ALREADY HAS THESE MODULES, so do not repeat them: ${ctx.existing.join('; ')}\n` : ''}
${ctx.structure ? `\nTHE DOCUMENTS' OWN STRUCTURE. Follow it: keep these modules and lessons, in this order, with titles close to these. Join or split only where a heading is clearly too small or too big for one video.\n${outlineText(ctx.structure)}\n` : ''}
SIZE: ${shape.modules} modules, about ${shape.lessonsPerModule} lessons in each (${shape.lessons} lessons in all, one more or fewer per module is fine). Each lesson is a video of about ${o.lessonMinutes} minutes, which is about ${o.lessonMinutes * 130} spoken words: one idea, taught properly. A topic too big for that is split over lessons; topics too small are joined.
DEPTH: ${DEPTH[o.depth]}
APPROACH: ${APPROACH[o.approach]}

RULES
- Put things in teaching order: nothing is used before it is taught. Each module gives the learner one capability, and its objectives say what they can do.
- Build the lessons from the documents and the creator's notes. Cover everything under MUST COVER. Do not add topics the documents do not support.
- If a MUST COVER item is not in the documents, still give it a lesson and say so in "gap".
- No two lessons teach the same thing. If two would repeat each other, merge them or give each its own part of the topic.
- Titles are specific and plain, for example "How to authenticate with a token". No "Module 1:" or "Lesson 2:" prefixes, no marketing words, no exclamation marks.
- Each lesson names the document and section it comes from.
${problems.length ? `\nYOUR LAST ANSWER HAD THESE PROBLEMS, FIX THEM:\n${problems.map(p => `- ${p}`).join('\n')}\n` : ''}
Reply with ONLY JSON:
{"title":"a course title","modules":[{"title":"","description":"what this module is about and why it comes here","objectives":["what the learner can do after it, starting with a verb"],"lessons":[{"title":"","summary":"one or two sentences on what the lesson teaches","minutes":${o.lessonMinutes},"sources":[{"resource":"document id","section":"section title"}],"covers":["the MUST COVER items this lesson teaches"],"gap":""}]}]}`;
}

/** Cleans the plan the model gave: titles without numbering, sources only from known documents, counts within the limits. */
export function normalizePlan(raw, resources) {
  const known = new Set(resources.map(r => r.id));
  const mods = (Array.isArray(raw?.modules) ? raw.modules : []).slice(0, LIMITS.modules).map(m => ({
    title: stripNumbering(line(m?.title, 200)) || '', description: text(m?.description, 800), objectives: list(m?.objectives, 5),
    lessons: (Array.isArray(m?.lessons) ? m.lessons : []).slice(0, LIMITS.lessonsPerModule).map(l => ({
      title: stripNumbering(line(l?.title, 200)), summary: text(l?.summary, 600), minutes: Math.min(30, Math.max(3, Math.round(Number(l?.minutes)) || 8)),
      sources: (Array.isArray(l?.sources) ? l.sources : []).map(s => ({ resource: line(s?.resource, 80), section: line(s?.section, 160).replace(/\s*\((basic|intermediate|advanced)\)\s*$/i, '') })).filter(s => known.has(s.resource)).slice(0, 5),
      covers: list(l?.covers, 8), gap: line(l?.gap, 300),
    })).filter(l => l.title),
  })).filter(m => m.title && m.lessons.length);
  return { title: line(raw?.title, 200), modules: mods };
}

/** What is wrong with a plan, in words the model can act on. Empty when it is fine. */
export function planProblems(plan, shape) {
  const p = [];
  const total = plan.modules.reduce((n, m) => n + m.lessons.length, 0);
  if (!plan.modules.length) return ['There are no modules with lessons.'];
  if (Math.abs(plan.modules.length - shape.modules) > 1) p.push(`There must be ${shape.modules} modules, not ${plan.modules.length}.`);
  if (total < shape.lessons * 0.7 || total > shape.lessons * 1.3) p.push(`There must be about ${shape.lessons} lessons in all, not ${total}.`);
  const seen = new Set(), all = [];
  for (const m of plan.modules) for (const l of m.lessons) { const k = l.title.toLowerCase(); if (seen.has(k)) p.push(`The lesson "${l.title}" appears twice.`); seen.add(k); if (nWords(l.summary) < 6) p.push(`The lesson "${l.title}" has no real summary.`); all.push(l); }
  // two lessons whose titles and summaries say nearly the same thing would be two videos on one idea
  for (let i = 0; i < all.length && p.length < 8; i++) for (let j = i + 1; j < all.length; j++) {
    const a = `${all[i].title} ${all[i].summary}`, b = `${all[j].title} ${all[j].summary}`;
    if (Math.min(overlap(a, b), overlap(b, a)) >= 0.8) { p.push(`The lessons "${all[i].title}" and "${all[j].title}" teach nearly the same thing. Merge them or separate what each one covers.`); break; }
  }
  return p.slice(0, 8);
}

// ---------------------------------------------------------------- 2. detail
const sourceNames = (lesson, resources) => lesson.sources.map(s => `${resources.find(r => r.id === s.resource)?.name || s.resource}${s.section ? `, ${s.section}` : ''}`);

export function detailPrompt(ctx, mod, lessons, excerpt, { thin = false } = {}) {
  const o = ctx.options;
  return `You are writing the detailed plan of ${lessons.length === 1 ? 'one lesson' : `${lessons.length} lessons`} of a video course. Each lesson becomes a video of about ${o.lessonMinutes} minutes.

${creatorContext(ctx)}

THE MODULE: "${mod.title}" - ${mod.description}
Module objectives: ${mod.objectives.join('; ') || '(none)'}

THE LESSONS TO WRITE UP:
${lessons.map((l, i) => `${i + 1}. "${l.title}": ${l.summary}${l.sources.length ? `\n   Comes from: ${sourceNames(l, ctx.resources).join('; ')}` : ''}${l.gap ? `\n   Note: ${l.gap}` : ''}`).join('\n')}

THE PASSAGES OF THE CREATOR'S DOCUMENTS THAT BELONG TO THIS MODULE:
${excerpt || '(no matching passages found)'}

APPROACH: ${APPROACH[o.approach]}   DEPTH: ${DEPTH[o.depth]}
${thin ? '\nYour last answer was too thin. Be specific: real names, values, steps and wording from the passages.\n' : ''}
RULES
- Write only what the passages and the creator's notes support. Never invent a fact, number, name, endpoint, field, setting or quotation.
- Fill EVERY field of EVERY lesson. What the passages do not give is asked in "questions", not left blank.
- "summary": one or two sentences saying exactly what the learner is taught.
- "objectives": two to four, each starting with a verb and describing something the learner can DO or EXPLAIN afterwards (not "understand").
- "keyPoints": three to five concrete things to remember: specific rules, steps, values or distinctions taken from the passages. Not generic advice.
- "example": one real example, scenario or sample from the passages or the creator's examples. If they give none, write a short everyday situation that applies what the passages say, starting with "Illustration:", with no invented names, numbers or facts.
- "mistake": the most common mistake or limit the passages warn about. If they mention none, name the misunderstanding a beginner is likely to have about what the passages say, starting with "Likely:".
- "include": what the video must show or leave out, from the creator's requirements and the passages.
- "questions": what you could not find in the passages and the creator should answer to make this lesson accurate.
- "terms": terms this lesson needs, with the definition as the passages give it.
- Plain sentences. No marketing words, no exclamation marks.

Reply with ONLY JSON:
{"lessons":[{"title":"the lesson title exactly as given","summary":"","objectives":[""],"keyPoints":[""],"example":"","mistake":"","include":"","questions":[""],"terms":[{"term":"","definition":""}]}]}`;
}

/** Maps the model's detail back onto the planned lessons by title, then by position; anything missing stays empty so it can be repaired. */
export function normalizeDetail(raw, planned) {
  const got = Array.isArray(raw?.lessons) ? raw.lessons : [];
  const byTitle = new Map(got.map(g => [line(g?.title, 200).toLowerCase(), g]));
  const claimed = new Set(planned.map(l => byTitle.get(l.title.toLowerCase())).filter(Boolean));     // an answer matched by title is not also used for another lesson by position
  return planned.map((l, i) => {
    const g = byTitle.get(l.title.toLowerCase()) || (got[i] && !claimed.has(got[i]) ? got[i] : {});
    return {
      summary: text(g.summary, 1000) || l.summary, objectives: list(g.objectives, 5), keyPoints: list(g.keyPoints, 6), example: text(g.example, 1500),
      mistake: text(g.mistake, 800), include: text(g.include, 800), questions: list(g.questions, 5, 300).filter(realQuestion),
      terms: (Array.isArray(g.terms) ? g.terms : []).map(t => ({ term: line(t?.term, 80), definition: line(t?.definition, 500) })).filter(t => t.term && t.definition).slice(0, 8),
    };
  });
}

export const isThin = (d) => nWords(d.summary) < 8 || d.objectives.length < 1 || d.keyPoints.length < 2;
const incomplete = (d) => isThin(d) || !d.example || !d.mistake;   // "include" may rightly be empty
/** Lessons written up in one call. More than this and the model runs short and leaves the later ones empty. */
export const PER_CALL = 3;
const batches = (xs) => Array.from({ length: Math.ceil(xs.length / PER_CALL) }, (_, i) => xs.slice(i * PER_CALL, (i + 1) * PER_CALL));

// ---------------------------------------------------------------- 0. the brief
const LEVELS = ['Beginner', 'Intermediate', 'Advanced', 'Expert'];
export const briefNeeded = (ctx) => ctx.resources.some(r => r.analysis) && (['topic', 'audience', 'goal'].some(k => !ctx.brief[k]?.trim()) || !ctx.requirements.must?.length);
export const briefPrompt = (ctx) => `A course creator attached documents and left parts of the course brief blank. Fill them from the documents only.

${creatorContext(ctx)}

THE DOCUMENTS:
${digestOf(ctx.resources, 12000)}

Reply with ONLY JSON: {"topic":"the course topic in under 12 words","audience":"who the documents are written for","level":"Beginner|Intermediate|Advanced|Expert","goal":"what a learner can do after the course, one sentence","must":["the things the documents show a course on this must cover, at most 12"]}`;

/** What the creator left blank, taken from the model's answer. What the creator wrote is never replaced. */
export function fillBrief(ctx, raw) {
  const brief = {}, requirements = {};
  for (const [k, n] of [['topic', 200], ['audience', 400], ['goal', 600]]) if (!ctx.brief[k]?.trim() && line(raw?.[k], n)) brief[k] = line(raw[k], n);
  if (brief.audience && LEVELS.includes(raw?.level)) brief.level = raw.level;
  const must = list(raw?.must, 12);
  if (!ctx.requirements.must?.length && must.length) requirements.must = must;
  return { brief, requirements };
}

// ---------------------------------------------------------------- 3. coverage
export function coverageOf(modules, mustCover) {
  return mustCover.map(item => {
    const where = [];
    for (const m of modules) for (const l of m.lessons) {
      const hay = `${l.title} ${l.summary} ${l.keyPoints.join(' ')} ${(l.covers || []).join(' ')}`;
      if (overlap(item, hay) >= 0.6 || (l.covers || []).some(c => overlap(item, c) >= 0.8)) where.push({ module: m.title, lesson: l.title });
    }
    return { item, lessons: where, covered: where.length > 0 };
  });
}

export const coverPrompt = (ctx, modules, missing) => `A course outline is missing lessons for some things the creator said it MUST COVER.

THE OUTLINE SO FAR:
${modules.map(m => `Module "${m.title}": ${m.lessons.map(l => l.title).join('; ')}`).join('\n')}

NOT FOUND IN ANY LESSON:
${missing.map(x => `- ${x}`).join('\n')}

THE DOCUMENTS:
${digestOf(ctx.resources, 9000) || '(none)'}

For each item decide: it is already taught by a lesson (name it), or it needs a new lesson (give the module it belongs in, the lesson to put it after, a title and a summary of one or two sentences), or the documents give nothing to teach it from (then say so, and add a lesson only if the creator's notes support one).
Reply with ONLY JSON: {"items":[{"item":"as written above","action":"covered|add|unsupported","lesson":"the lesson that covers it","module":"module title for a new lesson","after":"lesson title to put it after","title":"","summary":"","note":"one short sentence"}]}`;

// ---------------------------------------------------------------- the whole draft
/**
 * Runs the four stages. `hooks.step(text)` and `hooks.progress(done, total)` report to the screen.
 * Returns { title, modules, glossary, coverage, questions, unusedResources, stats, shape, brief, requirements }.
 */
const FIELDS = ['summary', 'objectives', 'keyPoints', 'example', 'mistake', 'include'];

/** One planned lesson as it is filled in. What the document itself says (`l.doc`) is put in first and never overwritten. */
export function draftLesson(l, options = {}) {
  const doc = l.doc || {};
  const lesson = { id: rid('les'), title: l.title, summary: l.summary || '', objectives: [], keyPoints: [], mistake: '', example: '', include: '', notes: '', resourceIds: [...new Set((l.sources || []).map(s => s.resource))], covers: l.covers || [], gap: l.gap || '', minutes: l.minutes || options.lessonMinutes, sources: l.sources || [], fixed: new Set(), source: l.source || '', docTerms: doc.terms || [], terms: doc.terms || [], quiz: doc.quiz || '' };
  for (const k of FIELDS) if (doc[k]?.length) { lesson[k] = doc[k]; lesson.fixed.add(k); }
  if (/^(mini project|capstone)/i.test(l.title)) lesson.wantAssignment = true;
  return lesson;
}

export async function draftOutline(ask, ctx, hooks = {}) {
  const step = hooks.step || (() => {}), progress = hooks.progress || (() => {});
  const topics = ctx.resources.reduce((n, r) => n + (r.analysis?.topics?.length || 0), 0);
  const structure = ctx.options.mode === 'append' ? null : documentOutline(ctx.resources);
  const shape = shapeFromDocument(targetShape(ctx.options, topics), structure, ctx.options);
  const docs = ctx.resources.filter(r => r.chunks?.length).map(r => ({ id: r.id, name: r.name, chunks: r.chunks }));
  const stats = { aiCalls: 0, plannedLessons: 0, repaired: 0, addedForCoverage: 0 };
  const call = async (task, prompt, opts) => { stats.aiCalls++; return ask(task, prompt, opts); };
  const usedSources = new Set();

  let filled = { brief: {}, requirements: {} };
  if (briefNeeded(ctx)) {
    step('Reading the course brief out of the documents');
    try { filled = fillBrief(ctx, await call('outline', briefPrompt(ctx), { maxOut: 1500 })); } catch (e) { if (e?.code === 'AI_EXHAUSTED') throw e; }
  }
  // the creator's own must-cover list is checked strictly; a list the AI read out of the documents only guides the plan
  const mustCover = ctx.requirements.must || [];
  ctx = { ...ctx, structure: shape.fromDocument ? structure : null, brief: { ...ctx.brief, ...filled.brief }, requirements: { ...ctx.requirements, ...filled.requirements } };

  step(`Planning about ${shape.modules} modules and ${shape.lessons} lessons`);
  // a document that numbers its units and lessons IS the plan: nothing is left for a model to count
  const exact = !!(structure?.exact && shape.fromDocument);
  let plan = exact ? planFromOutline(structure) : null, problems = [];
  for (let attempt = 0; !exact && attempt < 3; attempt++) {
    const p = normalizePlan(await call('outline', planPrompt(ctx, shape, problems), { maxOut: Math.min(16000, Math.max(8000, 2000 + shape.lessons * 220)) }), ctx.resources);
    const found = planProblems(p, shape);
    if (!plan || p.modules.length) plan = p;
    if (!found.length) { plan = p; problems = []; break; }
    problems = found;
  }
  if (!plan?.modules.length) throw new Error('The AI could not produce an outline from this material. Add more detail to the brief or the documents and try again.');
  stats.plannedLessons = plan.modules.reduce((n, m) => n + m.lessons.length, 0);
  if (problems.length) stats.planWarnings = problems;

  const glossary = [], questions = [];
  const modules = plan.modules.map(m => ({ id: rid('mod'), title: m.title, description: m.description, objectives: m.objectives, lessons: m.lessons.map(l => draftLesson(l, ctx.options)) }));

  const detail = async (mod, lessons, thin = false) => {
    const q = `${mod.title} ${mod.description} ${lessons.map(l => `${l.title} ${l.summary} ${l.sources.map(s => s.section).join(' ')}`).join(' ')}`;
    const named = new Set(lessons.flatMap(l => l.sources.map(s => s.resource)));
    const pool = docs.filter(d => !named.size || named.has(d.id));
    // a lesson with its own section in the document is written from exactly that
    const own = lessons.every(l => l.source) ? lessons.map(l => `[${l.title}]\n${l.source.slice(0, 4800)}`).join('\n\n') : '';
    const r = own ? { text: own, used: [...named].map(resourceId => ({ resourceId })) } : retrieve(pool.length ? pool : docs, q, { k: 9, maxChars: 15000 });
    for (const u of r.used) usedSources.add(u.resourceId);
    const out = normalizeDetail(await call('outline', detailPrompt(ctx, mod, lessons, r.text, { thin }), { maxOut: 6000 }), lessons);
    lessons.forEach((l, i) => {
      const d = out[i];
      // a second try only adds: it never empties a field or replaces a good answer with a thinner one
      const better = !thin || (isThin(l) && !isThin(d));
      for (const k of FIELDS) if (!l.fixed.has(k) && d[k]?.length && (better || !l[k]?.length)) l[k] = d[k];        // what the document says stays
      if (!thin || d.questions.length) l.questions = d.questions;
      if (d.terms.length) l.terms = [...l.docTerms, ...d.terms];
    });
  };

  step('Writing the lessons');
  for (let mi = 0; mi < modules.length; mi++) {
    for (const group of batches(exact ? modules[mi].lessons.filter(incomplete) : modules[mi].lessons)) {
      // what the document already gave is kept even when a call fails; the second pass tries again
      try { await detail(modules[mi], group); } catch (e) { if (e?.code === 'AI_EXHAUSTED' || !exact) throw e; }
    }
    progress(mi + 1, modules.length + 1);
  }

  step('Checking that everything the creator asked for is covered');
  let coverage = coverageOf(modules, mustCover);
  const missing = coverage.filter(c => !c.covered).map(c => c.item);
  if (missing.length && !exact) {
    try {
      const r = await call('outline', coverPrompt(ctx, modules, missing), { maxOut: 3000 });
      for (const it of Array.isArray(r?.items) ? r.items : []) {
        if (it?.action !== 'add' || !line(it.title, 200) || !missing.includes(line(it.item, 400))) continue;
        const mod = modules.find(m => m.title.toLowerCase() === line(it.module, 200).toLowerCase()) || modules[modules.length - 1];
        if (mod.lessons.length >= LIMITS.lessonsPerModule || modules.reduce((n, m) => n + m.lessons.length, 0) >= LIMITS.lessons) continue;
        const lesson = draftLesson({ title: stripNumbering(line(it.title, 200)), summary: text(it.summary, 600), covers: [line(it.item, 300)], gap: '', minutes: ctx.options.lessonMinutes, sources: [] }, ctx.options);
        const after = mod.lessons.findIndex(l => l.title.toLowerCase() === line(it.after, 200).toLowerCase());
        mod.lessons.splice(after >= 0 ? after + 1 : mod.lessons.length, 0, lesson);
        await detail(mod, [lesson]);
        stats.addedForCoverage++;
      }
    } catch (e) { if (e?.code === 'AI_EXHAUSTED') throw e; }
    coverage = coverageOf(modules, mustCover);
  }

  step('Filling what is still empty');
  for (const m of modules) {
    for (const group of batches(m.lessons.filter(incomplete))) {
      try { await detail(m, group, true); stats.repaired += group.length; } catch (e) { if (e?.code === 'AI_EXHAUSTED') throw e; }
    }
    for (const l of m.lessons) if (!l.summary) l.summary = `Covers ${(l.keyPoints.length ? l.keyPoints.join('; ') : l.title).slice(0, 500)}.`.replace(/\.\.$/, '.');
    if (!m.description) m.description = `Covers: ${m.lessons.map(l => l.title).join('; ')}.`.slice(0, 800);
    if (!m.objectives.length) m.objectives = m.lessons.map(l => l.objectives[0]).filter(Boolean).slice(0, 5);
  }
  progress(modules.length + 1, modules.length + 1);

  // notes: where each lesson comes from, and what the creator still has to answer
  for (const m of modules) for (const l of m.lessons) {
    const names = l.sources.length ? sourceNames(l, ctx.resources) : l.resourceIds.map(id => ctx.resources.find(r => r.id === id)?.name).filter(Boolean);
    const parts = [];
    if (names.length) parts.push(`Drafted from: ${[...new Set(names)].join('; ')}.`);
    if (l.gap) parts.push(`Gap: ${l.gap}`);
    if (l.quiz) parts.push(`Quiz in the document: ${l.quiz}`);
    if (l.questions?.length) { parts.push(`Questions for the creator:\n${l.questions.map(q => `- ${q}`).join('\n')}`); questions.push(...l.questions.map(q => `${l.title}: ${q}`)); }
    l.notes = parts.join('\n\n');
    for (const t of l.terms || []) if (!glossary.some(g => g.term.toLowerCase() === t.term.toLowerCase()) && !(ctx.glossary || []).some(g => g.term.toLowerCase() === t.term.toLowerCase())) glossary.push(t);
  }
  const unusedResources = ctx.resources.filter(r => r.analysis && !usedSources.has(r.id) && !modules.some(m => m.lessons.some(l => l.resourceIds.includes(r.id)))).map(r => r.name);
  const clean = modules.map(m => ({ ...m, lessons: m.lessons.map(({ questions: _q, terms: _t, covers: _c, gap: _g, minutes, sources: _s, fixed: _f, source: _o, docTerms: _d, quiz: _z, ...l }) => ({ ...l, minutes })) }));
  return { title: plan.title, modules: clean, glossary: glossary.slice(0, 100), coverage, questions: questions.slice(0, 40), unusedResources, stats, shape, brief: filled.brief, requirements: filled.requirements, weak: clean.flatMap(m => m.lessons).filter(l => isThin(l)).map(l => l.title) };
}

export { words };

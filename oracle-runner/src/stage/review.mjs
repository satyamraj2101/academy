// The reviewer. The structural checks (audit.mjs) prove a scene can be drawn and says what its card shows; they cannot tell whether it TEACHES well.
// A second model reads the finished scenes against the lesson text and a rubric, scores each one, and says in one concrete sentence how to fix
// a weak one; weak scenes are written again with that instruction. The reviewer is deliberately a different model family from the writer, because
// judge models favour text written by their own family (research on LLM-as-judge self-preference bias). It is advisory: if no reviewer is
// available the script is still produced and the review pack says it was not reviewed.
import { createHash } from 'node:crypto';
import { rulesBlock } from './memory.mjs';
import { complete, routeFor, thinkingFor } from '../ai.mjs';
import { parseIssues } from './review-pass.mjs';

// Alignment (the card shows what is said, every label is said) is NOT judged here: audit.mjs checks it exactly, and a language model over-flags the
// supplementary detail text that cards carry by design.
/** The model family: judges favour text from their own family, so the reviewer must not be the family that wrote the scenes. */
export const familyOf = (provider, model) => /gpt-oss/i.test(model) ? 'openai-oss' : /gemini|gemma/i.test(model) ? 'google' : /muse/i.test(model) ? 'meta' : /llama/i.test(model) ? 'llama' : /mistral|mixtral/i.test(model) ? 'mistral' : /kimi/i.test(model) ? 'moonshot' : /qwen/i.test(model) ? 'qwen' : /deepseek/i.test(model) ? 'deepseek' : /nemotron/i.test(model) ? 'nvidia' : /glm/i.test(model) ? 'zhipu' : String(provider);

/** The environment for a review: the judge chain without the family that wrote most of the scenes (the whole chain if that would leave nothing). */
export function topWriterFamily(writers) {
  const counts = {};
  for (const [k, n] of writers || []) { const i = k.indexOf(':'); const f = familyOf(k.slice(0, i), k.slice(i + 1)); counts[f] = (counts[f] || 0) + n; }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

/**
 * Did any of these scores come from a model of the family that wrote most of the script? The review notes say "reviewed by the same family as the writer" only when this is
 * true: a later stage of the judge chain answering is not enough (the chain can also end on, or simply include, a model of another family).
 */
export function ranInWriterFamily(rows, writers) {
  const top = topWriterFamily(writers);
  if (!top) return false;
  return (rows || []).some(r => { const by = String(r?.by || '').replace(/^panel:/, '').split('+'); return by.some(b => { const i = b.indexOf(':'); return i > 0 && familyOf(b.slice(0, i), b.slice(i + 1)) === top; }); });
}

export function withDifferentJudge(env, writers) {
  const top = topWriterFamily(writers);
  if (!top) return env;
  const keep = [...new Set(routeFor('judge', env).filter(e => familyOf(e.provider, e.model) !== top).map(e => `${e.provider}:${e.model}`))];
  return keep.length ? { ...env, AI_JUDGE: keep.join(',') } : env;
}

const capacitySpent = (e) => e?.code === 'AI_EXHAUSTED' || /used up|All (usable )?providers failed/i.test(String(e?.message));

/**
 * Runs a review call through stages of reviewers, moving to the next stage only when the one before is used up for now (a free tier's daily limit):
 *   1. "independent": other families than the writer (free first);
 *   2. "same-family": the whole free judge chain, which can end on the writer's own family (a Gemini model other than the writer's), free;
 *   3. "paid": our own model on Modal, independent of the writer but paid GPU time, so it is the very last.
 * `stages` is [{ env, kind }]. `onStage(kind, why)` is told once, after a stage other than the first answered: the review notes say which kind of
 * reviewer it was, because a same-family reviewer scores a little too kindly and a paid one costs money. Once a stage was needed, later calls start there.
 */
export function judgeWithFallback(stages, onStage) {
  let at = 0, told = false, firstWhy = '';
  return async (call) => {
    for (;;) {
      try {
        const out = await call(stages[at].env);
        if (at > 0 && !told) { told = true; onStage(stages[at].kind, firstWhy); }
        return out;
      } catch (e) {
        if (!capacitySpent(e) || at >= stages.length - 1) throw e;
        if (!firstWhy) firstWhy = String(e.message || e).slice(0, 120);
        at++;
      }
    }
  };
}

/**
 * The staged judge for one review: other families than the writer first, then the whole free chain, and (unless `allowPaid` is false) our own model on Modal last.
 * `onKind(kind, why)` is told once when a stage after the first answered. Returns { judged, narrowed }: `judged(call)` runs call(env) through the stages, and
 * `narrowed` is the first stage's environment (the one a panel replaces).
 */
export function makeJudge(env, writers, onKind, { allowPaid = true } = {}) {
  const narrowed = withDifferentJudge(env, writers);
  const paidRoute = allowPaid ? routeFor('judge_paid', env) : [];
  const paid = paidRoute.length ? { ...env, AI_JUDGE: [...new Set(paidRoute.map(e => `${e.provider}:${e.model}`))].join(',') } : null;
  const stages = [{ env: narrowed, kind: 'independent' }, ...(narrowed !== env ? [{ env, kind: 'same-family' }] : []), ...(paid ? [{ env: paid, kind: 'paid' }] : [])];
  return { judged: judgeWithFallback(stages, onKind), narrowed };
}

/**
 * The studio shows a course's first lesson with a fixed classroom scene second, so the written scenes' numbers from the second on are one more in what a person sees.
 * `no` turns a written scene's number into the number in the studio; `txt` does the same for "scene 4" and "#4" inside a sentence.
 */
export function finishedNumbering(firstLesson) {
  const no = (n) => (firstLesson && n >= 2 ? n + 1 : n);
  const txt = (t) => (firstLesson ? String(t).replace(/\b(scenes?\s+#?|#)(\d{1,2})\b/gi, (m, p, d) => `${p}${no(Number(d))}`) : String(t));
  return { no, txt };
}

export const DIMENSIONS = ['accuracy', 'clarity', 'concreteness', 'flow', 'focus'];
export const WEAK_AT = 3;     // a score of 3 or less is a candidate
/** Low means: a score of 2 or less, or a 3 with an average under 4. A scene with one 3 among 4s and 5s is fine and is not sent back or flagged. */
export const isWeak = (r) => r.min <= 2 || (r.min <= WEAK_AT && mean(r.scores) < 4);
const mean = (sc) => { const v = Object.values(sc || {}).filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };

const RUBRIC = `You are a strict reviewer of lesson videos for complete beginners in a premium paid course. Score each scene from 1 to 5 on these five things:
- accuracy: every claim is supported by the LESSON TEXT. An invented fact, a made-up name or number, or a claim the lesson never makes scores 1 or 2. A GENERIC everyday example (a bakery buying flour, a phone plan) is allowed when it only illustrates the lesson's idea and invents no name, number or legal claim.
- clarity: a beginner understands it on the first hearing: plain words, short sentences, every term explained before it is used.
- concreteness: the idea is anchored by ONE clear everyday example or picture. Purely abstract talk scores 2 or 3.
- flow: it links to the scene before in one short phrase, does not repeat an opener or an idea already taught, and does not jump.
- focus: every sentence teaches or helps recall. Praise, filler, repeated ideas and sentences that add nothing score 2 or 3.
FIXED ELEMENTS OF THE SHOW: do NOT mark these down, they are the same in every lesson. Do not judge the card layout or whether each small card label is spoken (another tool checks that): (a) the opening card's sample paper ("Service Agreement") and its "Phone plan / 12 months · 20 a month" chip; (b) a quiz scene: Soomy only says "Quiz time!" and the player draws the question and options itself, so judge a quiz only on its question, options and explanation, and give it 5 for flow and focus unless its text is poor; (c) small field names on cards such as "EXAMPLE" and "WHY IT MATTERS"; (d) the sample paper "Service Agreement, 1 March 2026" in a story scene (judge the rows written on it, not the paper); (e) Soomy never reads Lily's question aloud: it appears in her bubble (given as "lilyAsks"); (f) in that scene his answer starts with a short "Good question.", which is the show's fixed reply to her and is never filler: judge whether the answer fits her question and the lesson; (g) the show's own names, Soomy, Indoo, Lily and SpotCLM Academy, are always allowed and are never invented names. Judge only what the lesson's authors wrote.
5 = excellent. 4 = good enough to publish. 3 = needs fixing. 2 or 1 = wrong. Be STRICT: most first drafts deserve 3s and 4s. For any score of 3 or less give ONE concrete instruction that would fix it (what to change, never just "improve").`;

const strings = (o, out = []) => {
  if (typeof o === 'string') out.push(o);
  else if (Array.isArray(o)) o.forEach(v => strings(v, out));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (!['id', 'icon', 'color', 'x', 'from', 'to', 'face', 'pose'].includes(k)) strings(v, out);
  return out;
};
const lastSentence = (t) => String(t || '').trim().split(/(?<=[.!?])\s+/).filter(Boolean).pop() || '';

/** One scene as the reviewer sees it. */
export function brief(sc, n, kind) {
  return { n, kind, narration: sc.narration || (sc.quiz ? 'Quiz time!' : ''), card: sc.card ? strings(sc.card.data).join(' | ').slice(0, 520) : null, ...(sc.lily?.say ? { lilyAsks: sc.lily.say } : {}), ...(sc.quiz ? { quiz: sc.quiz } : {}) };
}

/** In a course's first lesson a fixed classroom scene is added after scene 1; the reviewer does not see it, so it is told. */
export const CAST_NOTE = "A FIXED SCENE you do not see follows scene 1 in this course's first lesson: it introduces Soomy (teacher), Indoo (helper) and Lily (a new analyst) and shows the classroom. Do not judge it. A scene that introduces or describes these three characters again repeats it; Lily may still ask her question in a story scene.";

/**
 * The rubric with its five scoring lines turned round by `rotate` places. A judge tends to favour the score line that comes first (a position bias), so
 * the members of a panel each see a different order and their leanings do not add up. rotate 0 is the rubric exactly as written.
 */
export function rubricFor(rotate = 0) {
  const k = ((Number(rotate) || 0) % DIMENSIONS.length + DIMENSIONS.length) % DIMENSIONS.length;
  if (!k) return RUBRIC;
  const lines = RUBRIC.split('\n');
  const idx = lines.map((l, i) => (DIMENSIONS.some(d => l.startsWith(`- ${d}:`)) ? i : -1)).filter(i => i >= 0);
  if (idx.length !== DIMENSIONS.length) return RUBRIC;
  const block = idx.map(i => lines[i]), turned = [...block.slice(k), ...block.slice(0, k)];
  idx.forEach((i, j) => { lines[i] = turned[j]; });
  return lines.join('\n');
}
const dimensionsFor = (rotate = 0) => { const k = ((Number(rotate) || 0) % DIMENSIONS.length + DIMENSIONS.length) % DIMENSIONS.length; return [...DIMENSIONS.slice(k), ...DIMENSIONS.slice(0, k)]; };

export function reviewPrompt({ lessonTitle, source, plan, scenes, kinds, from, to, firstLesson = false, rotate = 0 }) {
  const items = scenes.slice(from, to).map((sc, k) => brief(sc, from + k + 1, kinds[from + k]));
  const prev = from > 0 ? lastSentence(scenes[from - 1].narration) : '';
  return `${rubricFor(rotate)}${firstLesson ? `\n${CAST_NOTE}` : ''}

LESSON: ${lessonTitle}
LEARNING OBJECTIVES: ${(plan.objectives || []).map((o, i) => `${i + 1}. ${o}`).join(' ')}
LESSON TEXT:
${source.text}${rulesBlock(source)}

${prev ? `The scene before the first one below ends with: "${prev}"\n` : ''}SCENES TO REVIEW (numbered as in the video):
${JSON.stringify(items)}

Reply with ONLY JSON: {"scenes":[{"n":${from + 1},"scores":{${dimensionsFor(rotate).map(d => `"${d}":4`).join(',')}},"issues":["short problem"],"fix":"one concrete instruction, or empty if every score is 4 or 5"}]} with one entry per scene above.`;
}

/** Parses and cleans a reviewer's reply for the scenes numbered from+1 .. to. Anything unusable is dropped, never guessed. */
export function parseReview(text, from, to) {
  let data; try { data = JSON.parse(text); } catch { return []; }
  const out = [];
  // some models answer with the bare list instead of {"scenes": [...]}: both are fine
  for (const r of Array.isArray(data) ? data : Array.isArray(data?.scenes) ? data.scenes : []) {
    const n = Number(r?.n);
    if (!Number.isInteger(n) || n <= from || n > to) continue;
    const scores = {};
    for (const d of DIMENSIONS) { const v = Number(r.scores?.[d]); if (Number.isFinite(v)) scores[d] = Math.min(5, Math.max(1, Math.round(v))); }
    if (Object.keys(scores).length < 4) continue;
    out.push({ n, scores, min: Math.min(...Object.values(scores)), issues: (Array.isArray(r.issues) ? r.issues : []).map(String).slice(0, 4), fix: String(r.fix || '').slice(0, 400) });
  }
  return out;
}

export const needsRewrite = (r) => isWeak(r) && !!r.fix;

/** One group of scenes put to ONE reviewer: the prompt, its answer parsed, and remembered in `cache` when the answer is complete. */
async function scoreChunk({ prompt, from, to, env, think, cache }) {
  const key = cache ? createHash('sha1').update(`${env.AI_JUDGE || ''}|${think || ''}\n${prompt}`).digest('hex') : '';
  if (key && cache.has(key)) { cache.hits = (cache.hits || 0) + 1; return cache.get(key); }
  // a reply that covers fewer scenes than asked is asked for once more, then kept as it is (the review pack says how many scenes were reviewed)
  let rows = [], by = '';
  for (let attempt = 1; attempt <= 2 && rows.length < to - from; attempt++) {
    const r = await complete('judge', prompt, { json: true, env, maxOut: 2200, estOut: 1000, thinking: think });      // four scenes of scores come to well under 1,000 tokens
    const got = parseReview(r.text, from, to);
    if (got.length > rows.length) { rows = got; by = `${r.provider}:${r.model}`; }
  }
  const done = rows.map(x => ({ ...x, by }));
  if (key && done.length === to - from) cache.set(key, done);          // only a complete answer is remembered
  return done;
}

/**
 * The reviewer's scores for every scene, four scenes to a call (so the call fits a small free token limit).
 * `cache` (a Map, one per script) remembers the answer to each exact question: the prompt holds the rubric, the lesson, the scenes asked about and the sentence
 * before them, so when a combined fix has changed some scenes, every group of four that did NOT change (and did not move) is answered from the cache and costs no call.
 * `members` (from panelMembers) turns the review into a panel: see reviewScenesPanel.
 */
export async function reviewScenes({ lessonTitle, source, plan, scenes, kinds, env, chunk = 4, firstLesson = false, cache = null, members = null }) {
  if (members && members.length >= 2) return reviewScenesPanel({ lessonTitle, source, plan, scenes, kinds, env, chunk, firstLesson, cache, members });
  const all = [];
  for (let from = 0; from < scenes.length; from += chunk) {
    const to = Math.min(scenes.length, from + chunk);
    all.push(...await scoreChunk({ prompt: reviewPrompt({ lessonTitle, source, plan, scenes, kinds, from, to, firstLesson }), from, to, env, think: thinkingFor('judge_scenes', env), cache }));
  }
  return all;
}

// ---------------------------------------------------------------- a panel of reviewers
// Research on LLM judges (Verga et al. 2024 and later work) finds that a few judges from DIFFERENT families beat one big judge: their leanings differ, so they do not
// add up, and a family is never asked to mark its own homework. Calls are what a free tier is short of, so the panel is thrifty: two judges answer each group of
// scenes, and a third is asked only when those two disagree.

/** The lower middle value: with two judges the lower score, so a problem one of them saw is not averaged away. */
const lowerMedian = (xs) => { const v = [...xs].sort((a, b) => a - b); return v[Math.floor((v.length - 1) / 2)]; };

/** Do the judges disagree about a scene: one says it is weak and another does not, or a dimension is two points apart? */
export function panelDisagrees(answers) {
  const byScene = new Map();
  for (const a of answers) for (const r of a.rows) (byScene.get(r.n) || byScene.set(r.n, []).get(r.n)).push(r);
  for (const rows of byScene.values()) {
    if (rows.length < 2) continue;
    if (new Set(rows.map(isWeak)).size > 1) return true;
    for (const d of DIMENSIONS) { const v = rows.map(r => r.scores?.[d]).filter(Number.isFinite); if (v.length > 1 && Math.max(...v) - Math.min(...v) >= 2) return true; }
  }
  return false;
}

/** One row per scene from the judges' answers: the lower-middle score of each dimension, the problems any judge who found the scene weak named, the fix of the harshest judge. */
export function aggregatePanel(answers, from, to) {
  const out = [];
  for (let n = from + 1; n <= to; n++) {
    const got = answers.map(a => ({ label: a.label, r: a.rows.find(x => x.n === n) })).filter(x => x.r);
    if (!got.length) continue;
    const scores = {};
    for (const d of DIMENSIONS) { const v = got.map(x => x.r.scores?.[d]).filter(Number.isFinite); if (v.length) scores[d] = lowerMedian(v); }
    const harsh = [...got].sort((a, b) => a.r.min - b.r.min)[0];
    const issues = [...new Set(got.filter(x => x.r.min <= WEAK_AT).flatMap(x => x.r.issues))].slice(0, 4);
    const spread = Math.max(...got.map(x => mean(x.r.scores))) - Math.min(...got.map(x => mean(x.r.scores)));
    out.push({ n, scores, min: Math.min(...Object.values(scores)), issues, fix: harsh.r.fix || got.find(x => x.r.fix)?.r.fix || '', by: `panel:${got.map(x => x.label).join('+')}`, panel: { judges: got.length, spread: Math.round(spread * 10) / 10, disagreed: got.length > 1 && panelDisagrees(got.map(x => ({ rows: [x.r] }))) } });
  }
  return out;
}

async function reviewScenesPanel({ lessonTitle, source, plan, scenes, kinds, env, chunk, firstLesson, cache, members }) {
  const all = [], think = thinkingFor('judge_scenes', env);
  for (let from = 0; from < scenes.length; from += chunk) {
    const to = Math.min(scenes.length, from + chunk);
    const ask = (m, k) => scoreChunk({ prompt: reviewPrompt({ lessonTitle, source, plan, scenes, kinds, from, to, firstLesson, rotate: k }), from, to, env: m.env, think, cache })
      .then(rows => ({ label: m.label, rows }), err => ({ label: m.label, err }));
    const answers = [], errors = [];
    let used = Math.min(2, members.length);
    for (const a of await Promise.all(members.slice(0, used).map((m, k) => ask(m, k)))) (a.err ? errors : answers).push(a);
    while (answers.length < 2 && used < members.length) { const a = await ask(members[used], used); used++; (a.err ? errors : answers).push(a); }       // a member that failed is replaced
    if (!answers.length) throw errors.find(e => e.err?.code === 'AI_EXHAUSTED')?.err || errors[0]?.err || new Error('no reviewer answered');
    if (answers.length >= 2 && panelDisagrees(answers) && used < members.length) {          // the tie-breaker is asked only when the first two disagree
      const a = await ask(members[used], used); used++;
      if (!a.err) answers.push(a);
    }
    all.push(...aggregatePanel(answers, from, to));
  }
  return all;
}

/**
 * The members of a review panel: the first model of each different family from the `panel` role (AI_PANEL overrides it), in order; the writer's own family is left
 * out while at least two others remain; models of a family already on the list come after as replacements for a member that is used up.
 * Each member is { label, family, env } where env pins the reviewer to that one model.
 */
export function panelMembers(env, writers) {
  const seenModel = new Set(), seenFamily = new Set(), primary = [], spare = [];
  for (const e of routeFor('panel', env)) {
    if (seenModel.has(e.mkey)) continue;
    seenModel.add(e.mkey);
    const m = { label: e.mkey, family: familyOf(e.provider, e.model), env: { ...env, AI_JUDGE: e.mkey } };
    if (seenFamily.has(m.family)) spare.push(m); else { seenFamily.add(m.family); primary.push(m); }
  }
  const top = topWriterFamily(writers), others = primary.filter(m => m.family !== top);
  return [...(others.length >= 2 ? others : primary), ...spare];
}
/** The panel is switched on with AI_REVIEW_PANEL=on (it asks about twice as many reviewer calls, so it is off until its capacity is known). */
export const panelEnabled = (env) => /^(on|1|true|yes)$/i.test(String(env.AI_REVIEW_PANEL || ''));

/** Does the whole lesson cover every objective, repeat itself, or teach in the wrong order? One call reads all the scenes in full, so it can name every problem at once. */
export async function reviewLesson({ lessonTitle, source, plan, scenes, kinds, env, firstLesson = false }) {
  const list = scenes.map((sc, i) => ({ n: i + 1, kind: kinds[i], objectives: plan.scenes[i]?.objectives || [], says: sc.quiz ? `QUIZ: ${sc.quiz.question} Options: ${(sc.quiz.options || []).join(' / ')}` : String(sc.narration || '').slice(0, 700) }));
  const prompt = `You review ONE lesson video for complete beginners in a premium course. Read ALL the scenes below and report EVERY problem in ONE answer (the scenes will be fixed together, so a problem you leave out comes back later). Check, from the LESSON TEXT and the scenes:
1. For each learning objective: is it actually TAUGHT in the scenes that claim it (not only named), and is it CHECKED by a quiz or the recap?
2. REPEATS: does any scene repeat an idea or an opening that an earlier scene already used, without adding anything new?
3. EMPTY: does any scene add nothing at all (a pause, a restatement), so that the video is better without it?
4. ORDER: is anything used or asked before it is taught (a term, a step, a quiz question about something later in the video)? Scenes must follow the order the lesson teaches things in.
${firstLesson ? `${CAST_NOTE}\n` : ''}LESSON: ${lessonTitle}
LEARNING OBJECTIVES: ${(plan.objectives || []).map((o, i) => `${i + 1}. ${o}`).join(' ')}
LESSON TEXT:
${source.text}${rulesBlock(source)}
SCENES: ${JSON.stringify(list)}
Reply with ONLY JSON: {"coverage":[{"objective":1,"taught":true,"checked":true,"note":"empty if fine"}],"issues":[{"type":"order|repeat|empty|ahead","scenes":[5],"action":"rewrite|move|drop","after":4,"note":"what is wrong, in one sentence"}],"summary":"two sentences"}
"scenes" lists the scene numbers that must CHANGE (for a repeat, the LATER scene). "action": "move" puts that scene after scene "after" (use it when the content is fine but comes too early); "drop" removes a scene that adds nothing; otherwise "rewrite". An empty "issues" list means the lesson is fine.`;
  const r = await complete('judge', prompt, { json: true, env, maxOut: 2200 });
  let d; try { d = JSON.parse(r.text); } catch { return null; }
  if (!d || Array.isArray(d)) d = {};
  const text = (v) => (Array.isArray(v) ? v : []).map(String).slice(0, 6);
  const issues = parseIssues(d.issues, scenes.length);
  // the older list fields are kept for the review pack and the studio's list ("repeats: ...", "order: ..."): they are written from the structured issues
  const repeats = [...text(d.repeats), ...issues.filter(x => x.type === 'repeat' || x.type === 'empty').map(x => `scene ${x.scenes[0]}: ${x.note}`)];
  const order = [...text(d.order), ...issues.filter(x => x.type === 'order' || x.type === 'ahead').map(x => `scene ${x.scenes[0]}: ${x.note}`)];
  return { coverage: Array.isArray(d.coverage) ? d.coverage.slice(0, 10) : [], repeats: [...new Set(repeats)].slice(0, 6), order: [...new Set(order)].slice(0, 6), issues, summary: String(d.summary || '').slice(0, 400), by: `${r.provider}:${r.model}` };
}

/** The average of each dimension, and the weakest scenes, for the review pack and the tracker. */
export function summarize(rows) {
  const avg = {};
  for (const d of DIMENSIONS) { const v = rows.map(r => r.scores[d]).filter(Number.isFinite); avg[d] = v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null; }
  return { avg, scenes: rows.length, weak: rows.filter(isWeak).map(r => r.n), lowest: rows.length ? Math.min(...rows.map(r => r.min)) : null };
}

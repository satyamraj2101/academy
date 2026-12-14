// The reviewer. The structural checks (audit.mjs) prove a scene can be drawn and says what its card shows; they cannot tell whether it TEACHES well.
// A second model reads the finished scenes against the lesson text and a rubric, scores each one, and says in one concrete sentence how to fix
// a weak one; weak scenes are written again with that instruction. The reviewer is deliberately a different model family from the writer, because
// judge models favour text written by their own family (research on LLM-as-judge self-preference bias). It is advisory: if no reviewer is
// available the script is still produced and the review pack says it was not reviewed.
import { createHash } from 'node:crypto';
import { complete, routeFor, thinkingFor } from '../ai.mjs';
import { parseIssues } from './review-pass.mjs';

// Alignment (the card shows what is said, every label is said) is NOT judged here: audit.mjs checks it exactly, and a language model over-flags the
// supplementary detail text that cards carry by design.
/** The model family: judges favour text from their own family, so the reviewer must not be the family that wrote the scenes. */
export const familyOf = (provider, model) => /gpt-oss/i.test(model) ? 'openai-oss' : /gemini|gemma/i.test(model) ? 'google' : /muse/i.test(model) ? 'meta' : /kimi/i.test(model) ? 'moonshot' : /qwen/i.test(model) ? 'qwen' : String(provider);

/** The environment for a review: the judge chain without the family that wrote most of the scenes (the whole chain if that would leave nothing). */
export function withDifferentJudge(env, writers) {
  const counts = {};
  for (const [k, n] of writers || []) { const i = k.indexOf(':'); const f = familyOf(k.slice(0, i), k.slice(i + 1)); counts[f] = (counts[f] || 0) + n; }
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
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
FIXED ELEMENTS OF THE SHOW: do NOT mark these down, they are the same in every lesson. Do not judge the card layout or whether each small card label is spoken (another tool checks that): (a) the opening card's sample paper ("Service Agreement") and its "Phone plan / 12 months · 20 a month" chip; (b) a quiz scene: Soomy only says "Quiz time!" and the player draws the question and options itself, so judge a quiz only on its question, options and explanation, and give it 5 for flow and focus unless its text is poor; (c) small field names on cards such as "EXAMPLE" and "WHY IT MATTERS"; (d) the sample paper "Service Agreement, 1 March 2026" in a story scene (judge the rows written on it, not the paper); (e) Soomy never reads Lily's question aloud: it appears in her bubble. Judge only what the lesson's authors wrote.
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

export function reviewPrompt({ lessonTitle, source, plan, scenes, kinds, from, to, firstLesson = false }) {
  const items = scenes.slice(from, to).map((sc, k) => brief(sc, from + k + 1, kinds[from + k]));
  const prev = from > 0 ? lastSentence(scenes[from - 1].narration) : '';
  return `${RUBRIC}${firstLesson ? `\n${CAST_NOTE}` : ''}

LESSON: ${lessonTitle}
LEARNING OBJECTIVES: ${(plan.objectives || []).map((o, i) => `${i + 1}. ${o}`).join(' ')}
LESSON TEXT:
${source.text}

${prev ? `The scene before the first one below ends with: "${prev}"\n` : ''}SCENES TO REVIEW (numbered as in the video):
${JSON.stringify(items)}

Reply with ONLY JSON: {"scenes":[{"n":${from + 1},"scores":{"accuracy":4,"clarity":4,"concreteness":4,"flow":4,"focus":4},"issues":["short problem"],"fix":"one concrete instruction, or empty if every score is 4 or 5"}]} with one entry per scene above.`;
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

/**
 * The reviewer's scores for every scene, four scenes to a call (so the call fits a small free token limit).
 * `cache` (a Map, one per script) remembers the answer to each exact question: the prompt holds the rubric, the lesson, the scenes asked about and the sentence
 * before them, so when a combined fix has changed some scenes, every group of four that did NOT change (and did not move) is answered from the cache and costs no call.
 */
export async function reviewScenes({ lessonTitle, source, plan, scenes, kinds, env, chunk = 4, firstLesson = false, cache = null }) {
  const all = [];
  for (let from = 0; from < scenes.length; from += chunk) {
    const to = Math.min(scenes.length, from + chunk);
    const prompt = reviewPrompt({ lessonTitle, source, plan, scenes, kinds, from, to, firstLesson });
    const think = thinkingFor('judge_scenes', env);
    const key = cache ? createHash('sha1').update(`${think || ''}\n${prompt}`).digest('hex') : '';
    if (key && cache.has(key)) { all.push(...cache.get(key)); cache.hits = (cache.hits || 0) + 1; continue; }
    // a reply that covers fewer scenes than asked is asked for once more, then kept as it is (the review pack says how many scenes were reviewed)
    let rows = [], by = '';
    for (let attempt = 1; attempt <= 2 && rows.length < to - from; attempt++) {
      const r = await complete('judge', prompt, { json: true, env, maxOut: 2200, thinking: think });
      const got = parseReview(r.text, from, to);
      if (got.length > rows.length) { rows = got; by = `${r.provider}:${r.model}`; }
    }
    const done = rows.map(x => ({ ...x, by }));
    if (key && done.length === to - from) cache.set(key, done);          // only a complete answer is remembered
    all.push(...done);
  }
  return all;
}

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
${source.text}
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

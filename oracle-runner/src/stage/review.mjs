// The reviewer. The structural checks (audit.mjs) prove a scene can be drawn and says what its card shows; they cannot tell whether it TEACHES well.
// A second model reads the finished scenes against the lesson text and a rubric, scores each one, and says in one concrete sentence how to fix
// a weak one; weak scenes are written again with that instruction. The reviewer is deliberately a different model family from the writer, because
// judge models favour text written by their own family (research on LLM-as-judge self-preference bias). It is advisory: if no reviewer is
// available the script is still produced and the review pack says it was not reviewed.
import { complete, routeFor } from '../ai.mjs';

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

export const DIMENSIONS = ['accuracy', 'clarity', 'concreteness', 'flow', 'focus'];
export const WEAK_AT = 3;     // a score of 3 or less sends a scene back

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

export function reviewPrompt({ lessonTitle, source, plan, scenes, kinds, from, to }) {
  const items = scenes.slice(from, to).map((sc, k) => brief(sc, from + k + 1, kinds[from + k]));
  const prev = from > 0 ? lastSentence(scenes[from - 1].narration) : '';
  return `${RUBRIC}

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

export const needsRewrite = (r) => r.min <= WEAK_AT && !!r.fix;

/** The reviewer's scores for every scene, four scenes to a call (so the call fits a small free token limit). */
export async function reviewScenes({ lessonTitle, source, plan, scenes, kinds, env, chunk = 4 }) {
  const all = [];
  for (let from = 0; from < scenes.length; from += chunk) {
    const to = Math.min(scenes.length, from + chunk);
    // a reply that covers fewer scenes than asked is asked for once more, then kept as it is (the review pack says how many scenes were reviewed)
    let rows = [], by = '';
    for (let attempt = 1; attempt <= 2 && rows.length < to - from; attempt++) {
      const r = await complete('judge', reviewPrompt({ lessonTitle, source, plan, scenes, kinds, from, to }), { json: true, env, maxOut: 2200 });
      const got = parseReview(r.text, from, to);
      if (got.length > rows.length) { rows = got; by = `${r.provider}:${r.model}`; }
    }
    all.push(...rows.map(x => ({ ...x, by })));
  }
  return all;
}

/** Does the whole lesson cover every objective, and does it repeat itself? */
export async function reviewLesson({ lessonTitle, source, plan, scenes, kinds, env }) {
  const list = scenes.map((sc, i) => ({ n: i + 1, kind: kinds[i], objectives: plan.scenes[i]?.objectives || [], says: String(sc.narration || (sc.quiz ? sc.quiz.question : '')).split(/(?<=[.!?])\s+/).slice(0, 3).join(' ') }));
  const prompt = `You review ONE lesson video for complete beginners in a premium course. Check, from the LESSON TEXT and the scene list below:
1. For each learning objective: is it actually TAUGHT in the scenes that claim it (not only named), and is it CHECKED by a quiz or the recap?
2. Does any scene repeat an idea or an opening another scene already used, or add nothing?
3. Is the order sensible for a beginner (no term used before it is explained)?
LESSON: ${lessonTitle}
LEARNING OBJECTIVES: ${(plan.objectives || []).map((o, i) => `${i + 1}. ${o}`).join(' ')}
LESSON TEXT:
${source.text}
SCENES (first sentences only): ${JSON.stringify(list)}
Reply with ONLY JSON: {"coverage":[{"objective":1,"taught":true,"checked":true,"note":"empty if fine"}],"repeats":["scene 5 repeats scene 2: ..."],"order":["a term used before it is explained: ..."],"summary":"two sentences"}`;
  const r = await complete('judge', prompt, { json: true, env, maxOut: 1800 });
  let d; try { d = JSON.parse(r.text); } catch { return null; }
  return { coverage: Array.isArray(d.coverage) ? d.coverage.slice(0, 10) : [], repeats: (Array.isArray(d.repeats) ? d.repeats : []).map(String).slice(0, 6), order: (Array.isArray(d.order) ? d.order : []).map(String).slice(0, 6), summary: String(d.summary || '').slice(0, 400), by: `${r.provider}:${r.model}` };
}

/** The average of each dimension, and the weakest scenes, for the review pack and the tracker. */
export function summarize(rows) {
  const avg = {};
  for (const d of DIMENSIONS) { const v = rows.map(r => r.scores[d]).filter(Number.isFinite); avg[d] = v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null; }
  return { avg, scenes: rows.length, weak: rows.filter(r => r.min <= WEAK_AT).map(r => r.n), lowest: rows.length ? Math.min(...rows.map(r => r.min)) : null };
}

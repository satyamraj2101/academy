// The scene-by-scene script writer. One big request makes a small model write thin, sloppy scripts; a plan followed by one focused request per scene
// (each with a worked example, its own checks and a retry) makes the same model write full, accurate scenes, every time.
//   1. PLAN: one call lists the scenes (what each teaches, which card shows it).
//   2. WRITE: one call per scene, four at a time. Each scene is checked on its own (length, the card, spelling, cut-off text, narration against screen)
//      and rewritten with the exact problems when it fails; card texts that are too long are shortened by a tiny call instead of being cut.
//   3. ASSEMBLE: the fixed classroom introduction goes in for a course's first lesson, the opening is made right, and the whole script is checked once more.
import { complete } from '../ai.mjs';
import { lessonSource } from '../video/lesson-to-script.mjs';
import { validateScript, MOODS, POSES } from './schema.mjs';
import { repairScript, cutsOfScene, applyShortened, patchMismatches } from './repair.mjs';
import { auditScript } from './audit.mjs';
import { shapeProblems } from './cards.mjs';
import { SHOW, WRITING_RULES, CARD_SPECS, GOLD, castScene } from './show.mjs';

const KINDS = ['hook', 'define', 'steps', 'anatomy', 'timeline', 'story', 'quiz', 'bridge', 'recap'];
const CARD_OF = { hook: 'hook', define: 'define', steps: 'steps', anatomy: 'anatomy', timeline: 'timeline', story: 'story', recap: 'steps' };
const MIN_WORDS = { hook: 60, define: 60, steps: 65, anatomy: 65, timeline: 65, story: 70, bridge: 35, recap: 60 };
const WORDS = { hook: '70 to 95', define: '70 to 90', steps: '75 to 95', anatomy: '75 to 95', timeline: '75 to 95', story: '80 to 100', bridge: '45 to 65', recap: '70 to 90' };
const unitLabel = (title) => String(title || '').replace(/^\s*(Unit\s*\d+)\s*[:·-]\s*/i, '$1 · ');
const wordCount = (t) => String(t || '').split(/\s+/).filter(Boolean).length;
const strip = (s) => String(s).trim();

async function pool(items, limit, fn) {
  const out = new Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { for (;;) { const i = next++; if (i >= items.length) return; out[i] = await fn(items[i], i); } }));
  return out;
}

// where this lesson sits in the course: every lesson connects to the one before it and points to the next
function threadText(position) {
  if (!position) return '';
  const p = position, bits = [`This is lesson ${p.n} of ${p.total} in the course.`];
  bits.push(p.prev ? `The PREVIOUS lesson was "${p.prev}".` : 'This is the very first lesson of the course.');
  bits.push(p.next ? `The NEXT lesson is "${p.next}".` : 'This is the last lesson of the course.');
  return bits.join(' ');
}

// ---------------------------------------------------------------- 1. the plan
function planPrompt({ course, module, lesson, source, position, instruction, feedback }) {
  return `You plan ONE lesson video of SpotCLM Academy.

${SHOW}

Plan 10 to 14 scenes, about 6 to 8 minutes in all. Reply with ONLY this JSON: {"title":"...","scenes":[{"kind":"...","topic":"what this scene teaches, one sentence","facts":"the facts from the LESSON TEXT it must use, as a short list","mood":"warm|excited|worried|calm|curious|delighted","focus":"screen"}]}
KINDS: "hook" (scene 1 only: the welcome), "define" (a key term shown on a key-idea card), "steps" (a process, groups or options), "anatomy" (the parts of a document), "timeline" (dates, order, money), "story" (Soomy explains, then Lily asks a beginner question and he answers), "quiz" (a question asked by Soomy), "bridge" (a warm bridge or encouragement, no card; focus "soomy"), "recap" (the last scene: what to remember and a friendly goodbye).
RULES:
- Scene 1 is "hook" and the last scene is "recap". ${position?.first ? 'Do NOT plan a cast scene: the classroom introduction is added for you after scene 1.' : 'Do NOT plan a cast scene.'}
- ONE idea per scene. Use "define" whenever a key term is named for the first time. Cover EVERYTHING the lesson teaches, in the lesson's order.
- 1 or 2 "quiz" scenes, after at least two teaching scenes, never next to each other. 1 or 2 "story" scenes. At most 2 "bridge" scenes.
- Never plan sales or promotion.
${instruction ? `\nREQUEST FROM THE COURSE TEAM (follow it): ${instruction}\n` : ''}${feedback ? `\nYOUR LAST PLAN HAD THESE PROBLEMS, fix them: ${feedback}\n` : ''}
COURSE: ${course.title}
MODULE: ${module.title}
LESSON: ${lesson.title}
WHERE IT SITS: ${threadText(position)}
LESSON TEXT:
${source.text}`;
}

function planProblems(plan) {
  const p = [], sc = plan?.scenes;
  if (!Array.isArray(sc) || sc.length < 8 || sc.length > 16) return [`plan between 8 and 16 scenes (you gave ${Array.isArray(sc) ? sc.length : 0})`];
  sc.forEach((s, i) => { if (!KINDS.includes(s?.kind)) p.push(`scene ${i + 1}: kind must be one of ${KINDS.join(', ')}`); if (!s?.topic) p.push(`scene ${i + 1}: needs a topic`); });
  if (sc[0].kind !== 'hook') p.push('scene 1 must be "hook"');
  if (sc[sc.length - 1].kind !== 'recap') p.push('the last scene must be "recap"');
  if (sc.slice(1).some(s => s.kind === 'hook')) p.push('only scene 1 may be "hook"');
  const q = sc.map((s, i) => s.kind === 'quiz' ? i : -1).filter(i => i >= 0);
  if (!q.length || q.length > 2) p.push('plan 1 or 2 "quiz" scenes');
  if (q.some(i => i < 3)) p.push('a quiz must come after at least two teaching scenes');
  if (q.some((i, k) => k && i - q[k - 1] < 2)) p.push('do not put two quiz scenes next to each other');
  if (!sc.some(s => s.kind === 'story')) p.push('plan at least one "story" scene (Lily asks a question)');
  if (sc.filter(s => s.kind === 'bridge').length > 2) p.push('at most 2 "bridge" scenes');
  return p;
}

// ---------------------------------------------------------------- 2. one scene
function scenePrompt({ spec, n, total, plan, prevText, source, feedback, position }) {
  const kind = spec.kind;
  const outline = plan.scenes.map((s, i) => `${i + 1}. [${s.kind}] ${s.topic}`).join('\n');
  const kindRules = {
    hook: `${position?.prev ? `After the greeting, ONE sentence connects to the previous lesson ("${position.prev}"): what we saw there, and that today builds on it. ` : ''}The FIRST sentence is exactly the greeting: "Hello, I'm Soomy, and welcome to SpotCLM Academy." Then 2 or 3 calm sentences on what this lesson is about and why it matters for the student's career. Then say what the student will learn ("First you will see ..., then ..., and finally ...") and put each point in the card's "learn" list, with a cue for each. NEVER open with a question. The card title1/title2 name the topic of this lesson, never the welcome or "SpotCLM Academy".`,
    define: `Soomy names the term, says what it stands for or means in plain words, gives a familiar everyday example, and says why it matters. The SAME meaning is written on the card. The term is on the screen before he finishes the first sentence.`,
    steps: `Soomy introduces the topic in one sentence, then walks through the panels IN ORDER, naming each panel (use each panel's own name) in its own sentence or two, with a cue for each panel and for its focus. Every panel has a details entry.`,
    anatomy: `Soomy introduces the document in one sentence, then walks through its blocks IN ORDER, naming each block, with a cue for each block and for its focus.`,
    timeline: `Soomy walks along the line from left to right: each marker is named in the narration in order, then the bracket, then the stats.`,
    story: `Soomy explains the idea first. Then Lily, a beginner, asks ONE short question about what he just explained (put the exact words in the card "line" and in lily.say, at most 150 characters). Her question is NOT in the narration: lily.before is the phrase where Soomy starts ANSWERING (start the answer with a short warm "Good question."). Soomy never reads her question and never says "Lily asks".`,
    bridge: `No card (use "card": null). Soomy talks warmly to the student: where we are, why it is going well, what comes next. No new facts.`,
    recap: `The card is a steps card titled "What to remember" with 2 to 4 panels (the big ideas of this lesson). Soomy walks through them in order. The LAST sentence is a friendly goodbye that points to the next lesson ${position?.next ? `("${position.next}"): say in plain words what it will add` : '(there is none: congratulate the student on finishing the course)'}.`,
  }[kind];
  const gold = GOLD[kind] || GOLD.steps;
  const spec_ = kind === 'bridge' ? 'NO card: set "card": null.' : CARD_SPECS[CARD_OF[kind]];
  return `You write ONE scene of a lesson video for SpotCLM Academy: scene ${n} of ${total}.

${SHOW}

${WRITING_RULES}

THE WHOLE PLAN (so this scene fits):
${outline}

THIS SCENE: kind "${kind}". Topic: ${spec.topic}
Facts to use from the lesson text: ${spec.facts || '(see the lesson text)'}
mood: ${spec.mood || 'warm'}.${prevText ? `\nThe scene before it ends with: "${prevText}" (connect to it naturally; do not repeat it).` : ''}
SCENE RULES: ${kindRules}
NARRATION: ${WORDS[kind]} words, spoken slowly and clearly. Never shorter.
CARD: ${spec_}
Also give: "cues" (each {"item":"id","at":"a phrase COPIED EXACTLY from your narration, 2 to 6 words"}; also {"focus":"id","at":"..."} for steps and anatomy), "indoo" (a short bubble line of at most 70 characters tied to a phrase with "at", never repeating the narration; or null), "terms" (1 to 3 of {"term","meaning in plain words, at most 140 characters"} for words a beginner may not know), "hint" (one friendly nudge, never the answer), "mood", "soomy":{"pose":"point|rest|wave"}${kind === 'story' ? ', "lily"' : ''}${['hook', 'define', 'story'].includes(kind) ? ', "image": {"prompt": "a picture that shows the idea of this scene at a glance for a beginner: people and objects in an everyday setting, one clear idea, 1 or 2 sentences, no writing anywhere in it", "alt": "short description of the picture, at most 90 characters"}' : ''}.

REPLY with ONLY one JSON object: {"narration":"...","mood":"...","soomy":{"pose":"..."},"card":{...},"cues":[...],"indoo":{...},"lily":null,"terms":[...],"hint":"..."}
A WORKED EXAMPLE for style and length (its card type may differ from yours: use YOUR card spec above):
${JSON.stringify(gold)}
${feedback ? `\nYOUR LAST ATTEMPT HAD THESE PROBLEMS. Fix all of them:\n${feedback}\n` : ''}
LESSON TEXT:
${source.text}`;
}

function quizPrompt({ spec, n, total, plan, source, feedback }) {
  return `You write ONE question for a lesson video of SpotCLM Academy: scene ${n} of ${total}. In the video Soomy only says "Quiz time!"; the student's player draws the question and options from your data, so they must stand on their own.

THE WHOLE PLAN:
${plan.scenes.map((s, i) => `${i + 1}. [${s.kind}] ${s.topic}`).join('\n')}

Test ONE fact this scene's topic teaches: ${spec.topic}. Facts: ${spec.facts || '(see the lesson text)'}.
Use ONLY facts from the LESSON TEXT. Plain words. Exactly 3 options (each at most 80 characters), one clearly right and two plausible but wrong. Put the right answer at position ${n % 3} (0, 1 or 2). The explanation is one clear sentence.
REPLY with ONLY JSON: {"quiz":{"question":"...","options":["...","...","..."],"answer":0,"explanation":"..."},"mood":"curious","soomy":{"pose":"rest"},"terms":[],"hint":"a friendly nudge, never the answer"}
${feedback ? `\nYOUR LAST ATTEMPT HAD THESE PROBLEMS. Fix them:\n${feedback}\n` : ''}
LESSON TEXT:
${source.text}`;
}

// a tiny call that rewrites too-long card texts to fit, keeping the meaning (instead of cutting them)
async function shorten(cuts, env) {
  const items = cuts.map((c, i) => ({ id: i, max: c.max, text: c.text }));
  const { text } = await complete('script', `Rewrite each text so it is AT MOST "max" characters long. Keep the meaning, use plain words, complete words only (never cut a word), no trailing dots. Reply with ONLY JSON: {"items":[{"id":0,"text":"..."}]}\n${JSON.stringify(items)}`, { json: true, env, maxOut: 1500 });
  const out = {};
  for (const r of JSON.parse(text).items || []) { const c = cuts[r.id]; if (c && typeof r.text === 'string' && r.text.trim() && r.text.trim().length <= c.max) out[c.text] = r.text.trim(); }
  return out;
}

async function writeScene(spec, n, total, plan, prevText, ctx, seedFeedback = '') {
  const { source, env, onProgress, sourceText } = ctx;
  let feedback = seedFeedback, last = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    onProgress?.(attempt === 1 ? `Writing scene ${n} of ${total}` : `Fixing scene ${n} (try ${attempt})`);
    let raw;
    try {
      const prompt = spec.kind === 'quiz' ? quizPrompt({ spec, n, total, plan, source, feedback }) : scenePrompt({ spec, n, total, plan, prevText, source, feedback, position: ctx.position });
      const r = await complete('script', prompt, { json: true, env, maxOut: spec.kind === 'quiz' ? 1500 : 4000 });
      raw = JSON.parse(r.text); ctx.ai = { provider: r.provider, model: r.model };
    } catch (e) { if (e.code === 'AI_EXHAUSTED') throw e; feedback = `- the reply could not be used: ${e.message}`; continue; }
    const id = `s${n}`;
    let sc = spec.kind === 'quiz'
      ? { id, mood: 'curious', soomy: { pose: 'rest' }, quiz: raw.quiz, terms: raw.terms || [], hint: raw.hint || '' }
      : { id, focus: spec.kind === 'bridge' ? 'soomy' : 'screen', mood: raw.mood || spec.mood || 'warm', soomy: raw.soomy || { pose: 'rest' }, narration: strip(raw.narration || ''), image: ['hook', 'define', 'story'].includes(spec.kind) && raw.image?.prompt ? { prompt: String(raw.image.prompt).slice(0, 240), alt: String(raw.image.alt || '').slice(0, 90) } : null, card: spec.kind === 'bridge' ? null : raw.card, cues: raw.cues || [], indoo: raw.indoo || null, lily: spec.kind === 'story' ? (raw.lily || null) : null, terms: raw.terms || [], hint: raw.hint || '' };
    // a story scene whose question is on the card but not in lily: Lily asks exactly what the card says, just before the second half of the narration
    if (spec.kind === 'story' && sc.card?.data?.line && !sc.lily?.say) {
      const sents = sc.narration.split(/(?<=[.!?])\s+/);
      sc.lily = { face: 'smile', say: String(sc.card.data.line).slice(0, 150), before: (sents[Math.min(2, sents.length - 1)] || sents[0] || '').split(/\s+/).slice(0, 4).join(' ') };
    }
    if (sc.lily && !['awe', 'smile', 'smileBig', 'concerned', 'explaining', 'calm', 'cute', 'driven', 'fear', 'serious', 'cheeky'].includes(sc.lily.face)) sc.lily.face = 'smile';
    // small slips in plain fields are put right, not sent back: an unknown mood or pose becomes a safe one
    if (!MOODS[sc.mood]) sc.mood = MOODS[spec.mood] ? spec.mood : 'warm';
    if (!POSES.includes(sc.soomy?.pose)) sc.soomy = { pose: 'rest' };
    last = sc;
    const problems = [];
    if (spec.kind === 'quiz') {
      const q = sc.quiz;
      if (!q?.question || !Array.isArray(q.options) || q.options.length !== 3 || !Number.isInteger(q.answer) || !q.explanation) problems.push('the quiz needs a question, exactly 3 options, an answer (0, 1 or 2) and an explanation');
    } else {
      const w = wordCount(sc.narration);
      if (w < MIN_WORDS[spec.kind]) problems.push(`the narration is only ${w} words; write ${WORDS[spec.kind]} words (add the missing explanation, an everyday example, why it matters)`);
      if (spec.kind !== 'bridge' && sc.card?.type !== CARD_OF[spec.kind]) problems.push(`this scene needs a "${CARD_OF[spec.kind]}" card`);
      if (spec.kind === 'story' && !sc.lily?.say) problems.push('a story scene needs lily {face, say, before}');
      if (spec.kind !== 'bridge') problems.push(...shapeProblems(sc.card));     // items the screen cannot draw are an error, never dropped silently
      if (!problems.length) {
        // card texts that are too long are shortened by a tiny call, not cut
        let cuts = cutsOfScene(sc);
        if (cuts.length) { try { applyShortened(sc, await shorten(cuts, env)); } catch (e) { if (e.code === 'AI_EXHAUSTED') throw e; } cuts = cutsOfScene(sc); }
        for (const c of cuts.slice(0, 3)) problems.push(`the card text "${c.text.slice(0, 60)}" is longer than ${c.max} characters; write a shorter one`);
        // the scene as it will be heard and seen: opening, timing of the cues, then the narration-against-screen checks
        const fixed = repairScript({ title: 'x', unit: '', scenes: [{ ...sc, camera: 'teach' }] }).script.scenes[0];
        const { problems: found } = auditScript({ title: 'x', unit: '', scenes: [fixed] }, { scenesOnly: true, sourceText });
        problems.push(...found.map(p => p.replace(/^scene 1 \(s\d+\): /, '')));
      }
    }
    if (!problems.length) return sc;
    feedback = problems.map(p => `- ${p}`).join('\n');
  }
  // out of tries: hand the last attempt on; the whole-script check will report what is still wrong
  return last ? Object.assign(last, { _unresolved: feedback }) : null;
}

// ---------------------------------------------------------------- 3. the whole script
export async function writeChunkedScript({ course, module, lesson, position }, { instruction = '', env = process.env, onProgress } = {}) {
  const source = lessonSource(lesson);
  if (source.text.length < 120) throw new Error(`"${lesson.title}" has too little text (${source.text.length} characters) to make a video from. Write the lesson first.`);
  const ctx = { source, env, onProgress, ai: null, sourceText: source.text, position };

  // 1. plan
  let plan = null, feedback = '';
  for (let attempt = 1; attempt <= 3 && !plan; attempt++) {
    onProgress?.(attempt === 1 ? 'Planning the video' : `Planning the video (try ${attempt})`);
    try {
      const r = await complete('script', planPrompt({ course, module, lesson, source, position, instruction, feedback }), { json: true, env, maxOut: 4000 });
      ctx.ai = { provider: r.provider, model: r.model };
      const p = JSON.parse(r.text), bad = planProblems(p);
      if (!bad.length) plan = p; else feedback = bad.map(x => `- ${x}`).join('\n');
    } catch (e) { if (e.code === 'AI_EXHAUSTED') throw e; feedback = `- the reply could not be used: ${e.message}`; }
  }
  if (!plan) throw new Error(`The AI could not plan the video. Last problems:\n${feedback}`);

  // 2. write every scene, four at a time
  const total = plan.scenes.length;
  const prev = {};                                   // the last sentence of each scene, so the next one can connect to it
  const scenes = await pool(plan.scenes, 4, async (spec, i) => {
    const prevText = i > 0 && plan.scenes[i - 1].kind !== 'quiz' ? plan.scenes[i - 1].topic : '';
    return writeScene(spec, i + 1, total, plan, prevText ? `the previous scene was about: ${prevText}` : '', ctx);
  });
  if (scenes.some(s => !s)) throw new Error('A scene could not be written.');
  void prev;

  // 3. assemble and check; a scene that is flagged is rewritten on its own (up to two rounds), not the whole script
  const build = () => {
    onProgress?.('Checking the whole script');
    const all = scenes.map((s, i) => ({ ...s, id: `s${i + 1}` }));
    if (position?.first) all.splice(1, 0, castScene());
    const drafted = { title: plan.title || lesson.title, unit: unitLabel(module.title), prev: position?.prev || '', next: position?.next || '', scenes: all.map((sc, i) => ({ ...sc, id: `s${i + 1}-${sc.quiz ? 'quiz' : (sc.card?.type || 'talk')}`, ...(i === 0 ? { camera: 'room>teach' } : {}) })) };
    const { script, notes } = repairScript(drafted);
    let v = validateScript(script);
    let problems = v.ok ? [] : v.errors;
    if (v.ok) problems.push(...auditScript(v.script, { firstLesson: !!position?.first, sourceText: source.text }).problems);
    if (problems.length && v.ok) {
      const patched = patchMismatches(v.script), again = validateScript(patched.script);
      if (again.ok) { v = again; notes.push(...patched.notes); problems = auditScript(v.script, { firstLesson: !!position?.first, sourceText: source.text }).problems; }
    }
    return { v, notes, problems, drafted };
  };
  let r = build();
  for (let round = 1; round <= 2 && r.problems.length; round++) {
    const byScene = new Map();
    for (const p of r.problems) {
      const m = /^scene (\d+)/.exec(p); if (!m) continue;
      const n = Number(m[1]), orig = position?.first ? (n === 1 ? 0 : n === 2 ? -1 : n - 2) : n - 1;      // the cast scene is not one of the written scenes
      if (orig >= 0 && orig < scenes.length) byScene.set(orig, [...(byScene.get(orig) || []), p.replace(/^scene \d+ \([^)]*\): /, '')]);
    }
    if (!byScene.size) break;
    onProgress?.(`Rewriting ${byScene.size} scene${byScene.size > 1 ? 's' : ''} that did not pass (round ${round})`);
    await pool([...byScene.keys()], 3, async (i) => {
      const prevText = i > 0 && plan.scenes[i - 1].kind !== 'quiz' ? plan.scenes[i - 1].topic : '';
      const fresh = await writeScene(plan.scenes[i], i + 1, total, plan, prevText ? `the previous scene was about: ${prevText}` : '', ctx, byScene.get(i).map(x => `- ${x}`).join('\n'));
      if (fresh) scenes[i] = fresh;
    });
    r = build();
  }
  const unresolved = scenes.filter(s => s._unresolved).map(s => `${s.id}: ${s._unresolved.replace(/\n/g, ' ')}`);
  if (r.problems.length) {
    const err = new Error(`The script still has mismatches after writing and checking every scene:\n${r.problems.map(p => `- ${p}`).join('\n')}`);
    err.raw = r.drafted;
    throw err;
  }
  return { script: { ...r.v.script, engine: 'stage' }, warnings: [...r.notes, ...unresolved.map(u => `scene needed a manual look: ${u}`)], source, ai: ctx.ai, attempts: 1 };
}

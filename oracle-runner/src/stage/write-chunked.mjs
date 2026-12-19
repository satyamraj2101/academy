// The scene-by-scene script writer. One big request makes a small model write thin, sloppy scripts; a plan followed by one focused request per scene
// (each with a worked example, its own checks and a retry) makes the same model write full, accurate scenes, every time.
//   1. PLAN: one call lists the scenes (what each teaches, which card shows it).
//   2. WRITE: one call per scene, four at a time. Each scene is checked on its own (length, the card, spelling, cut-off text, narration against screen)
//      and rewritten with the exact problems when it fails; card texts that are too long are shortened by a tiny call instead of being cut.
//   3. ASSEMBLE: the fixed classroom introduction goes in for a course's first lesson, the opening is made right, and the whole script is checked once more.
import { complete, routeFor, PRICES } from '../ai.mjs';
import { rulesBlock } from './memory.mjs';
import { lessonSource } from '../video/lesson-to-script.mjs';
import { validateScript, MOODS, POSES } from './schema.mjs';
import { repairScript, cutsOfScene, applyShortened, patchMismatches, narrationWithoutLilyQuestion } from './repair.mjs';
import { inventedNames } from './spell.mjs';
import { auditScript } from './audit.mjs';
import { shapeProblems } from './cards.mjs';
import { layoutOfScene, layoutAdvice } from './layout.mjs';
import { reviewScenes, reviewLesson, needsRewrite, summarize, makeJudge, finishedNumbering, panelMembers, panelEnabled, ranInWriterFamily } from './review.mjs';
import { mergeIssues, reviewAndFix } from './review-pass.mjs';
import { SHOW, WRITING_RULES, PEDAGOGY, SELF_CHECK, CARD_SPECS, GOLD, castScene } from './show.mjs';
import { repairPlan, objectiveFloor, sceneRange, lessonReadiness } from './plan-fix.mjs';
import { PICTURE_CARDS } from './images.mjs';
import { withTelemetry, mark } from '../telemetry.mjs';
import { worldText, rulesFromPlan, checkScene, checkScript, termOrderProblems, applyScene, forCourse, lengthReport, lengthScale, scaleWords } from './course-rules.mjs';

const KINDS = ['hook', 'define', 'steps', 'anatomy', 'timeline', 'story', 'quiz', 'bridge', 'recap'];
const CARD_OF = { hook: 'hook', define: 'define', steps: 'steps', anatomy: 'anatomy', timeline: 'timeline', story: 'story', recap: 'steps' };
const MIN_WORDS = { hook: 60, define: 60, steps: 65, anatomy: 65, timeline: 65, story: 70, bridge: 35, recap: 60 };
// only these cards draw a scene picture (the story card is Lily's classroom and has no place for one), so only these scenes ask for it
const PICTURE_KINDS = PICTURE_CARDS;
const WORDS = { hook: '70 to 95', define: '70 to 90', steps: '75 to 95', anatomy: '75 to 95', timeline: '75 to 95', story: '80 to 100', bridge: '45 to 65', recap: '70 to 90' };
const unitLabel = (title) => String(title || '').replace(/^\s*(Unit\s*\d+)\s*[:·-]\s*/i, '$1 · ');
const wordCount = (t) => String(t || '').split(/\s+/).filter(Boolean).length;
const strip = (s) => String(s).trim();
const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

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
export function planPrompt({ course, module, lesson, source, position, instruction, feedback }) {
  return forCourse(`You plan ONE lesson video of SpotCLM Academy.

${SHOW}

First write the LEARNING OBJECTIVES: ${objectiveFloor(source.text.length)} to 8 things a student will be able to DO after this lesson, each one short, testable from the LESSON TEXT, and starting with a verb (Define, Name, Explain, Identify, Compare, Apply). Together they cover EVERYTHING the lesson teaches.
Then plan ${sceneRange(source.text.length).join(' to ')} scenes, about ${source.courseRules?.minutes?.longer ? `${source.courseRules.minutes.min} to ${source.courseRules.minutes.max}` : '4 to 6'} minutes in all.${source.text.length < 1200 ? ' The lesson text is SHORT: plan only what it really teaches, never pad it with invented examples, filler or the same idea twice.' : ''} Reply with ONLY this JSON: {"title":"...","objectives":["Define ...","Identify ..."],"scenes":[{"kind":"...","topic":"what this scene teaches, one sentence","objectives":[1],"facts":"the facts from the LESSON TEXT it must use, as a short list","mood":"warm|excited|worried|calm|curious|delighted","focus":"screen"}]}
Every scene (except hook and bridge) lists in "objectives" the numbers of the objectives it teaches or tests.
KINDS: "hook" (scene 1 only: the welcome), "define" (a key term shown on a key-idea card), "steps" (a process, groups or options), "anatomy" (the clauses or parts of ONE contract or other document; a process, a workflow, a path or a set of options is "steps", never "anatomy"), "timeline" (dates, order, money), "story" (Soomy explains, then Lily asks a beginner question and he answers), "quiz" (a question asked by Soomy), "bridge" (a warm bridge or encouragement, no card; focus "soomy"), "recap" (the last scene: what to remember and a friendly goodbye).
RULES:
- Scene 1 is "hook" and the last scene is "recap". ${position?.first ? 'Do NOT plan a cast scene: the classroom introduction is added for you after scene 1.' : 'Do NOT plan a cast scene.'}
- A card shows at most 4 items (panels, blocks or markers). A list of more than 4 (for example eight stages) is split over SEVERAL scenes that each cover at most 4, with topics such as "stages 1 to 4" and "stages 5 to 8".
- ONE idea per scene. Use "define" whenever a key term is named for the first time. Cover EVERYTHING the lesson teaches, in the lesson's order.
- 2 or 3 "quiz" scenes, each after at least two teaching scenes, never next to each other. Each quiz checks a DIFFERENT objective, and every objective is checked by a quiz or by the recap. 1 or 2 "story" scenes. At most 2 "bridge" scenes (a bridge is a short pause for the student to recall the last idea, never praise).
- Every objective is taught by at least one teaching scene (define, steps, anatomy, timeline or story).
- Never plan sales or promotion.
${instruction ? `\nREQUEST FROM THE COURSE TEAM (follow it): ${instruction}\n` : ''}${feedback ? `\nYOUR LAST PLAN HAD THESE PROBLEMS, fix them: ${feedback}\n` : ''}
COURSE: ${course.title}
MODULE: ${module.title}
LESSON: ${lesson.title}
WHERE IT SITS: ${threadText(position)}
LESSON TEXT:
${source.text}${rulesBlock(source)}`, source.courseRules);
}

export function planProblems(plan, { minObjectives = 3 } = {}) {
  const p = [], sc = plan?.scenes;
  if (!Array.isArray(sc) || sc.length < 8 || sc.length > 16) return [`plan between 8 and 16 scenes (you gave ${Array.isArray(sc) ? sc.length : 0})`];
  sc.forEach((s, i) => { if (!KINDS.includes(s?.kind)) p.push(`scene ${i + 1}: kind must be one of ${KINDS.join(', ')}`); if (!s?.topic) p.push(`scene ${i + 1}: needs a topic`); });
  if (sc[0].kind !== 'hook') p.push('scene 1 must be "hook"');
  if (sc[sc.length - 1].kind !== 'recap') p.push('the last scene must be "recap"');
  if (sc.slice(1).some(s => s.kind === 'hook')) p.push('only scene 1 may be "hook"');
  const q = sc.map((s, i) => s.kind === 'quiz' ? i : -1).filter(i => i >= 0);
  if (q.length < 2 || q.length > 3) p.push(`plan 2 or 3 "quiz" scenes (you planned ${q.length}${q.length ? `, at scene ${q.map(i => i + 1).join(', ')}` : ''})`);
  // every objective is taught, and checked by a quiz or the recap: this is what makes "students learn everything" something we can verify
  const obj = plan.objectives;
  if (!Array.isArray(obj) || obj.length < minObjectives || obj.length > 8 || obj.some(o => typeof o !== 'string' || o.trim().length < 8)) {
    const n = Array.isArray(obj) ? obj.length : 0, short = Array.isArray(obj) ? obj.map((o, i) => (typeof o !== 'string' || o.trim().length < 8 ? i + 1 : 0)).filter(Boolean) : [];
    p.push(`give ${minObjectives} to 8 learning objectives in "objectives", each a short testable statement of at least 8 characters that starts with a verb (you gave ${n}${short.length ? `; number ${short.join(', ')} ${short.length === 1 ? 'is' : 'are'} too short or not text` : ''})`);
  }
  else {
    const taught = new Set(), checked = new Set();
    for (const s of sc) for (const k of (Array.isArray(s.objectives) ? s.objectives : [])) (['quiz', 'recap'].includes(s.kind) ? checked : taught).add(Number(k));
    obj.forEach((o, i) => {
      if (!taught.has(i + 1)) p.push(`objective ${i + 1} ("${String(o).slice(0, 50)}") is not taught by any scene: give a define, steps, anatomy, timeline or story scene "objectives":[${i + 1}]`);
      if (!checked.has(i + 1)) p.push(`objective ${i + 1} is never checked: list it in a quiz scene or in the recap's "objectives"`);
    });
  }
  if (q.some(i => i < 3)) p.push('a quiz must come after at least two teaching scenes');
  const touching = q.filter((i, k) => k && i - q[k - 1] < 2);
  if (touching.length) p.push(`do not put two quiz scenes next to each other (scenes ${touching.map(i => `${i} and ${i + 1}`).join('; ')} are neighbours: put a teaching scene or a bridge between them)`);
  if (!sc.some(s => s.kind === 'story')) p.push('plan at least one "story" scene (Lily asks a question)');
  if (sc.filter(s => s.kind === 'bridge').length > 2) p.push('at most 2 "bridge" scenes');
  return p;
}

// ---------------------------------------------------------------- 2. one scene
export function scenePrompt({ spec, n, total, plan, prevText, source, feedback, position }) {
  const scale = lengthScale(source.courseRules);
  const kind = spec.kind;
  const outline = plan.scenes.map((s, i) => `${i + 1}. [${s.kind}] ${s.topic}${s.objectives?.length ? ` (objective ${s.objectives.join(', ')})` : ''}`).join('\n');
  const objectiveLines = (plan.objectives || []).map((o, i) => `${i + 1}. ${o}`).join('\n');
  const mine = (spec.objectives || []).map(k => plan.objectives?.[k - 1]).filter(Boolean);
  const kindRules = {
    hook: `${position?.prev ? `After the greeting, ONE sentence connects to the previous lesson ("${position.prev}"): what we saw there, and that today builds on it. ` : ''}The FIRST sentence is exactly the greeting: "Hello, I'm Soomy, and welcome to SpotCLM Academy." Then 2 or 3 calm sentences on what this lesson is about and why it matters in real work, said through one concrete reason (never the stock lines "this matters for your career" or "this is important for your career"). Then say what the student will learn in natural words ("First you will see what a loan is. Then you will meet the loan period.") and put each point in the card's "learn" list as a SHORT NOUN PHRASE ("What a loan is", "The loan period"), never starting with a verb and never pasted into the narration word for word, with a cue for each. NEVER open with a question. The card title1/title2 name the topic of this lesson, never the welcome or "SpotCLM Academy".`,
    define: `Soomy names the term, says what it stands for or means in plain words, gives a familiar everyday example, and says why it matters. The card shows the short version of the meaning: Soomy says the idea in his own fuller words and never reads the card's meaning, example or why line word for word. The term is on the screen before he finishes the first sentence. When he points at the example note or the margin, he says in that same sentence what the example is or why it matters; never a bare "the note in the margin explains why it matters". When the card has a "think" question, Soomy asks it right after naming the term and gives the student a moment ("Pause and think about it.") before the meaning appears; the question comes only from the lesson text. A "mistake" is added only when the lesson text itself names a common mistake or a look-alike term, and Soomy explains it in his own words.`,
    steps: `Soomy introduces the topic in one sentence, then walks through the panels IN ORDER, naming each panel (use each panel's own name, the same words as on the card) in its own sentence or two ("First, Offer: ...", "Second, Acceptance: ..."), with a cue for each panel and for its focus. Every panel has a details entry. The card holds 2 to 4 panels: teach ONLY the items of this scene's topic, and never count past the panels on the card (a longer list belongs in another scene). A scene that carries on a list from the scene before may keep counting where it left off ("Fourth, Signed: ..." when its card shows stages 4 to 6), and says in its first sentence that these are the next stages.`,
    anatomy: `The card is a page of a real document: its "heading" names the document this lesson is about (for example "Master Services Agreement"), never the example heading unless the lesson is about that document. Soomy introduces the document in one sentence, then walks through its blocks IN ORDER, naming each block, with a cue for each block and for its focus. The card holds 2 to 4 blocks: never count past them. LIMITS: a block "title" is at most 14 characters (short words such as "Parties", "Term", "Price", "Duties"), a "sub" at most 34, a "chip" at most 20. Each block is a clause of a real contract page: give it "text", the clause as it would be written in the contract, at most 140 characters, using only wording and facts from the lesson text (never an invented company name, amount or date); add "redline" {"del","ins"} (each at most 36 characters) only when the lesson is about changing wording, and "signers" (at most 2 names) on the card only when it is about signing; give "lines" (at most 2 of 38 characters) only when there is no clause wording. Soomy SAYS each block title word for word ("The first block is Parties.").`,
    timeline: `Soomy walks along the line from left to right: each marker is named in the narration in order, then the bracket, then the stats.`,
    story: `Soomy explains the idea first. Both Lily's question and Soomy's answer use ONLY what the LESSON TEXT says: no new scenario, no new people, no invented numbers or prices. Then Lily, a beginner, asks ONE short question about what he just explained (put the exact words in the card "line" and in lily.say, at most 150 characters). Her question is NOT in the narration: lily.before is the phrase where Soomy starts ANSWERING (start the answer with a short warm "Good question."). Soomy never reads her question and never says "Lily asks".`,
    bridge: `No card (use "card": null). This is a RECALL PAUSE, not praise: Soomy asks the student to say the last idea out loud in their own words, gives a few seconds, then states the answer in one sentence and previews the next scene in one sentence. No compliments, no new facts.`,
    recap: `The card is a steps card titled "What to remember" with 2 to 4 panels (the big ideas of this lesson). Each panel "name" is a short phrase of plain words, at most 14 characters, with no abbreviations ("Contract", never "Contract def"), and Soomy SAYS each panel name word for word inside a natural sentence as he reaches it ("First, a Contract is ...", "Next come the Two Halves: ..."), never as a label such as "Remember Contract:", with a cue for each panel and its focus. Soomy walks through them in order. The LAST sentence is a friendly goodbye that points to the next lesson ${position?.next ? `("${position.next}"): say in plain words what it will add` : '(there is none: congratulate the student on finishing the course)'}.`,
  }[kind];
  const gold = GOLD[kind] || GOLD.steps;
  const spec_ = kind === 'bridge' ? 'NO card: set "card": null.' : CARD_SPECS[CARD_OF[kind]];
  return forCourse(`You write ONE scene of a lesson video for SpotCLM Academy: scene ${n} of ${total}.

${SHOW}

${WRITING_RULES}

${PEDAGOGY}

THE LESSON'S LEARNING OBJECTIVES:
${objectiveLines || '(see the lesson text)'}
THE WHOLE PLAN (so this scene fits):
${outline}
WHERE THIS LESSON SITS: ${threadText(position) || 'one lesson of the course.'}

THIS SCENE: kind "${kind}". Topic: ${spec.topic}${mine.length ? `\nIT HELPS THE STUDENT TO: ${mine.join(' / ')}` : ''}
Facts to use from the lesson text: ${spec.facts || '(see the lesson text)'}
mood: ${spec.mood || 'warm'}.${prevText ? `\nThe scene before this one taught: ${prevText}. Connect to it naturally in your own words, in a short phrase. Never say "the previous scene" or "the scene before", never open with "Building on", and never repeat this line.` : ''}
SCENE RULES: ${kindRules}
NARRATION: ${scaleWords(WORDS[kind], scale)} words, spoken slowly and clearly. Never shorter.
CARD: ${spec_}
Also give: "cues" (each {"item":"id","at":"a phrase COPIED EXACTLY from your narration, 2 to 6 words"}; also {"focus":"id","at":"..."} for steps and anatomy), "indoo" (a short bubble line of at most 70 characters tied to a phrase with "at", never repeating the narration; or null), "terms" (1 to 3 of {"term","meaning in plain words, at most 140 characters"} for words a beginner may not know), "hint" (one friendly nudge, never the answer), "mood", "soomy":{"pose":"point|rest|wave"}${kind === 'story' ? ', "lily"' : ''}${PICTURE_KINDS.includes(kind) ? ', "image": {"prompt": "a picture that shows the idea of this scene at a glance for a beginner: people and objects in an everyday setting, one clear idea, 1 or 2 sentences, no writing anywhere in it", "alt": "short description of the picture, at most 90 characters"}' : ''}.

${SELF_CHECK}

REPLY with ONLY one JSON object: {"narration":"...","mood":"...","soomy":{"pose":"..."},"card":{...},"cues":[...],"indoo":{...},"lily":null,"terms":[...],"hint":"..."}
A WORKED EXAMPLE of the teaching method, style and length. Its topic (a library loan) has NOTHING to do with your lesson: copy how it teaches, never its facts, names or numbers (its card type may differ from yours: use YOUR card spec above):
${JSON.stringify(gold)}
${feedback ? `\nYOUR LAST ATTEMPT HAD THESE PROBLEMS. Fix all of them:\n${feedback}\n` : ''}
LESSON TEXT:
${source.text}${rulesBlock(source)}`, source.courseRules);
}

export function quizPrompt({ spec, n, total, plan, source, feedback }) {
  return forCourse(`You write ONE question for a lesson video of SpotCLM Academy: scene ${n} of ${total}. In the video Soomy only says "Quiz time!"; the student's player draws the question and options from your data, so they must stand on their own.

THE WHOLE PLAN:
${plan.scenes.map((s, i) => `${i + 1}. [${s.kind}] ${s.topic}`).join('\n')}

Test ONE idea this scene's topic teaches: ${spec.topic}. Facts: ${spec.facts || '(see the lesson text)'}.${(spec.objectives || []).length ? ` It checks: ${(spec.objectives || []).map(k => plan.objectives?.[k - 1]).filter(Boolean).join(' / ')}.` : ''}
Use ONLY facts from the LESSON TEXT. Plain words. Ask the student to APPLY the idea to a short, concrete situation (not to repeat a definition word for word). Exactly 3 options (each at most 80 characters), one clearly right and two plausible but wrong: the wrong ones are mix-ups a real beginner would make (a related term, the right idea in the wrong place), never silly. Put the right answer at position ${n % 3} (0, 1 or 2). The explanation is 1 or 2 short sentences: why the right answer is right AND why the most tempting wrong one is not.
EXAMPLE of the level wanted (a different topic, so never copy it): {"quiz":{"question":"A student borrows a book that is due in two weeks. On day 20 it is still at home. What has happened?","options":["The loan period has passed, so the book is late","The library forgot to scan the card","The book now belongs to the student"],"answer":0,"explanation":"A loan ends on its end date, so after day 14 the book is late. A late book never becomes the student's."}}
REPLY with ONLY JSON: {"quiz":{"question":"...","options":["...","...","..."],"answer":0,"explanation":"..."},"mood":"curious","soomy":{"pose":"rest"},"terms":[],"hint":"a friendly nudge, never the answer"}
${feedback ? `\nYOUR LAST ATTEMPT HAD THESE PROBLEMS. Fix them:\n${feedback}\n` : ''}
LESSON TEXT:
${source.text}${rulesBlock(source)}`, source.courseRules);
}

// a tiny call that rewrites too-long card texts to fit, keeping the meaning (instead of cutting them)
async function shorten(cuts, env) {
  const items = cuts.map((c, i) => ({ id: i, max: c.max, text: c.text }));
  const { text } = await complete('small', `Rewrite each text so it is AT MOST "max" characters long. Keep the meaning, use plain words, complete words only (never cut a word), no trailing dots. Reply with ONLY JSON: {"items":[{"id":0,"text":"..."}]}\n${JSON.stringify(items)}`, { json: true, env, maxOut: 1500 });
  const out = {};
  for (const r of JSON.parse(text).items || []) { const c = cuts[r.id]; if (c && typeof r.text === 'string' && r.text.trim() && r.text.trim().length <= c.max) out[c.text] = r.text.trim(); }
  return out;
}

/** The scene object for a model's raw reply, with small slips in plain fields put right (an unknown mood or pose becomes a safe one). */
// A model sometimes speaks the writing notes it was given ("The previous scene was about: ..."). Those sentences are never meant to be heard.
const STAGE_TALK = /\b(the )?(previous|last|earlier) scene (was about|ends with|ended with|covered|taught)\b|\bthe scene before (this one|it)\b/i;
export function dropStageTalk(text) {
  const t = String(text || '');
  if (!STAGE_TALK.test(t)) return t;
  return t.split(/(?<=[.!?])\s+/).filter(x => !STAGE_TALK.test(x)).join(' ').trim();
}

export function buildScene(raw, spec, n) {
  const id = `s${n}`;
  const sc = spec.kind === 'quiz'
    ? { id, mood: 'curious', soomy: { pose: 'rest' }, quiz: raw.quiz, terms: raw.terms || [], hint: raw.hint || '' }
    : { id, focus: spec.kind === 'bridge' ? 'soomy' : 'screen', mood: raw.mood || spec.mood || 'warm', soomy: raw.soomy || { pose: 'rest' }, narration: dropStageTalk(strip(raw.narration || '')), image: PICTURE_KINDS.includes(spec.kind) && raw.image?.prompt ? { prompt: String(raw.image.prompt).slice(0, 240), alt: String(raw.image.alt || '').slice(0, 90) } : null, card: spec.kind === 'bridge' ? null : raw.card, cues: raw.cues || [], indoo: raw.indoo || null, lily: spec.kind === 'story' ? (raw.lily || null) : null, terms: raw.terms || [], hint: raw.hint || '' };
  // a story scene whose question is on the card but not in lily: Lily asks exactly what the card says, just before the second half of the narration
  if (spec.kind === 'story' && sc.card?.data?.line && !sc.lily?.say) {
    const sents = sc.narration.split(/(?<=[.!?])\s+/);
    sc.lily = { face: 'smile', say: String(sc.card.data.line).slice(0, 150), before: (sents[Math.min(2, sents.length - 1)] || sents[0] || '').split(/\s+/).slice(0, 4).join(' ') };
  }
  if (sc.lily && !['awe', 'smile', 'smileBig', 'concerned', 'explaining', 'calm', 'cute', 'driven', 'fear', 'serious', 'cheeky'].includes(sc.lily.face)) sc.lily.face = 'smile';
  if (!MOODS[sc.mood]) sc.mood = MOODS[spec.mood] ? spec.mood : 'warm';
  if (spec.kind === 'bridge') sc.pause = 4;     // a recall pause: the student has a few seconds to answer out loud
  if (!POSES.includes(sc.soomy?.pose)) sc.soomy = { pose: 'rest' };
  return sc;
}

/** Everything wrong with one written scene (empty when it passes). `shortenCuts: false` reports too-long card texts instead of asking the model to shorten them. */
/** The structure of one scene: a quiz is complete, the narration is long enough, the card is the right kind and every item on it can be drawn. */
export function structuralProblems(sc, spec, scale = 1) {
  const problems = [];
  if (spec.kind === 'quiz') {
    const q = sc.quiz;
    if (!q?.question || !Array.isArray(q.options) || q.options.length !== 3 || !Number.isInteger(q.answer) || !q.explanation) problems.push('the quiz needs a question, exactly 3 options, an answer (0, 1 or 2) and an explanation');
    return problems;
  }
  const w = wordCount(spec.kind === 'story' ? narrationWithoutLilyQuestion(sc) : sc.narration);      // a story is measured as it will be HEARD (Lily's question is not read aloud)
  if (w < MIN_WORDS[spec.kind]) problems.push(`the narration is only ${w} words; write ${scaleWords(WORDS[spec.kind], scale)} words (add the missing explanation, an everyday example, why it matters)`);
  if (spec.kind !== 'bridge' && sc.card?.type !== CARD_OF[spec.kind]) problems.push(`this scene needs a "${CARD_OF[spec.kind]}" card`);
  if (spec.kind === 'story' && !sc.lily?.say) problems.push('a story scene needs lily {face, say, before}');
  if (spec.kind !== 'bridge') problems.push(...shapeProblems(sc.card));     // items the screen cannot draw are an error, never dropped silently
  if (spec.kind !== 'bridge') problems.push(...layoutOfScene(sc).map(layoutAdvice));   // the screen as drawn: nothing covered, cut, crooked or off the screen
  return problems;
}

export async function sceneProblems(sc, spec, { env, sourceText, shortenCuts = true, firstLesson = false, lessonTitle = '', rules = null }) {
  const problems = structuralProblems(sc, spec, lengthScale(rules));
  // the course's own hard rules (exclamation marks, names, vendors, prices, dates, unbuilt features, terms used before they are taught), fixed by rewriting this scene only
  if (rules) problems.push(...checkScene(sc, rules, { sourceText }).filter(f => !f.soft).map(f => f.say), ...termOrderProblems(sc, rules, { sourceText }).problems);
  if (spec.kind === 'quiz' && !problems.length && sourceText !== undefined) {
    const q = sc.quiz, bad = inventedNames([q.question, ...q.options, q.explanation].join(' . '), `${sourceText} ${[...(rules?.approvedNames || []), ...(rules?.people || [])].flatMap(n => n.aliases).join(' ')}`);
    if (bad.length) problems.push(`the quiz uses ${bad.slice(0, 3).map(b => `"${b}"`).join(', ')}, which is not in the lesson text; do not invent names: say "a supplier", "Company A" or "a client"`);
  }
  if (problems.length || spec.kind === 'quiz') return problems;      // (rule problems above stop the card checks: the scene is rewritten first)
  // card texts that are too long are shortened by a tiny call, not cut
  let cuts = cutsOfScene(sc);
  if (cuts.length && shortenCuts) { try { applyShortened(sc, await shorten(cuts, env)); } catch (e) { if (e.code === 'AI_EXHAUSTED') throw e; } cuts = cutsOfScene(sc); }
  for (const c of cuts.slice(0, 3)) problems.push(`the card text "${c.text.slice(0, 60)}" is longer than ${c.max} characters; write a shorter one`);
  // the scene as it will be heard and seen: opening, timing of the cues, then the narration-against-screen checks
  const fixed = repairScript({ title: 'x', unit: '', scenes: [{ ...sc, camera: 'teach' }] }).script.scenes[0];
  const { problems: found } = auditScript({ title: 'x', unit: '', scenes: [fixed] }, { scenesOnly: true, sourceText, firstLesson, lessonTitle });
  problems.push(...found.map(p => p.replace(/^scene 1 \(s\d+\): /, '')));
  return problems;
}

async function writeScene(spec, n, total, plan, prevText, ctx, seedFeedback = '') {
  const { source, env, onProgress, sourceText } = ctx;
  let feedback = seedFeedback, last = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    onProgress?.(attempt === 1 ? `Writing scene ${n} of ${total}` : `Fixing scene ${n} (try ${attempt})`);
    let raw;
    try {
      const prompt = spec.kind === 'quiz' ? quizPrompt({ spec, n, total, plan, source, feedback }) : scenePrompt({ spec, n, total, plan, prevText, source, feedback, position: ctx.position });
      // two tries with the cheap writer; the third goes to a stronger resource (AI_SCRIPT_STRONG), when one is connected
      const strong = attempt >= 3 && routeFor('script_strong', env).length > 0;
      if (strong) ctx.escalations = (ctx.escalations || 0) + 1;
      const ask = (role) => complete(role, prompt, { json: true, env, maxOut: spec.kind === 'quiz' ? 1500 : 4000 });
      let r;
      // a free tier can run out of quota; the escalation is then skipped (another try with the cheap writer) instead of stopping the whole script
      try { r = await ask(strong ? 'script_strong' : 'script'); }
      catch (e) { if (strong && (e.code === 'AI_EXHAUSTED' || /All (usable )?providers failed/.test(e.message))) { ctx.escalationsSkipped = (ctx.escalationsSkipped || 0) + 1; r = await ask('script'); } else throw e; }
      raw = JSON.parse(r.text); ctx.ai = { provider: r.provider, model: r.model };
      const wk = `${r.provider}:${r.model}`; (ctx.writers ||= new Map()).set(wk, (ctx.writers.get(wk) || 0) + 1);      // who wrote what, so the reviewer can be another family
    } catch (e) { if (e.code === 'AI_EXHAUSTED') throw e; feedback = `- the reply could not be used: ${e.message}`; continue; }
    const sc = applyScene(buildScene(raw, spec, n), ctx.rules).scene;      // no model call: exclamation marks and sample dates follow the course
    last = sc;
    const problems = await sceneProblems(sc, spec, { env, sourceText, firstLesson: !!ctx.position?.first, lessonTitle: ctx.lessonTitle, rules: ctx.rules });
    if (!problems.length) return sc;
    feedback = problems.map(p => `- ${p}`).join('\n');
    if (env.WRITER_DEBUG) console.error(`[writer] scene ${n} (${spec.kind}) try ${attempt} needs another try:\n${feedback}`);   // WRITER_DEBUG=1: why scenes are sent back (for provider tests)
  }
  // out of tries: hand the last attempt on; the whole-script check will report what is still wrong
  return last ? Object.assign(last, { _unresolved: feedback }) : null;
}

// ---------------------------------------------------------------- 3. the whole script
/** The lesson text with the creator's confirmed notes after it: the facts, names and numbers in them are allowed in the script. Used by the writer and by a queued review. */
export function sourceWithNotes(own, extraFacts = '') {
  const notes = String(extraFacts || '').trim();
  return notes ? { ...own, text: `${own.text}

CREATOR NOTES (confirmed by the course creator: use them like lesson text; the names and numbers in them are allowed):
${notes}` } : own;
}

/** Writes the script and returns it with `stats`: what the work really did (AI calls, models, time per stage, list-price cost). A throw carries err.stats. */
export async function writeChunkedScript(...args) {
  const { result, stats } = await withTelemetry(() => writeChunkedScriptInner(...args), PRICES);
  return { ...result, stats };
}

async function writeChunkedScriptInner({ course, module, lesson, position }, { instruction = '', env = process.env, onProgress, extraFacts = '', resume = null } = {}) {
  const own = lessonSource(lesson);
  const readiness = lessonReadiness(own.text.length);
  const planOpts = { minObjectives: objectiveFloor(own.text.length) };       // a short lesson is asked for fewer objectives, never padded to reach three
  if (own.text.length < 120 && !resume) throw new Error(`"${lesson.title}" has too little text (${own.text.length} characters) to make a video from. Write the lesson first.`);
  // the course's own rules, read from its plan (course-rules.mjs); a course with no plan has none and the engine behaves as before
  const rules = lesson.courseRules || (lesson.coursePlan ? rulesFromPlan(lesson.coursePlan, { lessonId: lesson.id, n: position?.n }) : null);
  const source = { ...sourceWithNotes(own, extraFacts), rules: String(lesson.memory?.text || ''), courseRules: rules };
  const auditSrc = `${source.text}\n${worldText(rules)}`;       // the approved names are not typos or invented names
  const ctx = { source, env, onProgress, ai: null, sourceText: auditSrc, position, lessonTitle: lesson.title, rules };

  // 1. plan
  mark('plan');
  let plan = resume?.plan || null, feedback = '';
  const planNotes = [];
  for (let attempt = 1; attempt <= 3 && !plan; attempt++) {
    onProgress?.(attempt === 1 ? 'Planning the video' : `Planning the video (try ${attempt})`);
    try {
      const r = await complete('script', planPrompt({ course, module, lesson, source, position, instruction, feedback }), { json: true, env, maxOut: 4000 });
      ctx.ai = { provider: r.provider, model: r.model };
      // what code can put right (two quizzes side by side, an objective no quiz checks) is put right here instead of costing another call
      const fixed = repairPlan(JSON.parse(r.text)), bad = planProblems(fixed.plan, planOpts);
      if (!bad.length) { plan = fixed.plan; planNotes.push(...fixed.notes); } else feedback = bad.map(x => `- ${x}`).join('\n');
    } catch (e) { if (e.code === 'AI_EXHAUSTED') throw e; feedback = `- the reply could not be used: ${e.message}`; }
  }
  if (!plan) throw new Error(`The AI could not plan the video. Last problems:\n${feedback}`);

  // 2. write every scene, four at a time
  mark('write');
  let total = plan.scenes.length;
  const prev = {};                                   // the last sentence of each scene, so the next one can connect to it
  let scenes;
  if (resume) {      // a revision: the scenes the creator did not comment on are kept exactly as they were
    scenes = resume.parts.map(s => JSON.parse(JSON.stringify(s)));
    const todo = [...resume.rewrite.entries()].filter(([k]) => k >= 0 && k < scenes.length);
    onProgress?.(`Rewriting ${todo.length} scene${todo.length === 1 ? '' : 's'} the creator commented on`);
    await pool(todo, 3, async ([k, note]) => {
      const prevText = k > 0 && plan.scenes[k - 1].kind !== 'quiz' ? plan.scenes[k - 1].topic : '';
      const fresh = await writeScene(plan.scenes[k], k + 1, total, plan, prevText, ctx, note);
      if (fresh) scenes[k] = fresh;
    });
  } else {
      scenes = await pool(plan.scenes, 4, async (spec, i) => {
      const prevText = i > 0 && plan.scenes[i - 1].kind !== 'quiz' ? plan.scenes[i - 1].topic : '';
      return writeScene(spec, i + 1, total, plan, prevText, ctx);
    });
  }
  if (scenes.some(s => !s)) throw new Error('A scene could not be written.');
  void prev;

  // 3. assemble and check; a scene that is flagged is rewritten on its own (up to two rounds), not the whole script
  mark('check');
  const build = (sc = scenes, pl = plan) => {
    onProgress?.('Checking the whole script');
    const all = sc.map((s, i) => ({ ...applyScene(s, rules).scene, id: `s${i + 1}` }));
    if (position?.first) all.splice(1, 0, castScene('cast', rules));
    const drafted = { ...(rules?.noExclamation ? { courseRules: { noExclamation: true } } : {}), ...(rules?.asker && (rules.asker.name !== 'Lily' || rules.asker.look) ? { asker: { name: rules.asker.name, role: rules.asker.role, look: rules.asker.look } } : {}), title: pl.title || lesson.title, unit: unitLabel(module.title), prev: position?.prev || '', next: position?.next || '', scenes: all.map((sc, i) => ({ ...sc, id: `s${i + 1}-${sc.quiz ? 'quiz' : (sc.card?.type || 'talk')}`, ...(i === 0 ? { camera: 'room>teach' } : {}) })) };
    const { script, notes } = repairScript(drafted);
    let v = validateScript(script);
    let problems = v.ok ? [] : v.errors;
    // the structure of every scene is checked again on the finished script: a scene that still cannot be drawn (a card with one block while Soomy names
    // four, a narration far too short) is rewritten on its own, and if it still fails the whole script fails. It is never shipped with a warning.
    const structural = [];
    sc.forEach((s, i) => { for (const p of structuralProblems(s, pl.scenes[i], lengthScale(rules))) structural.push(`scene ${position?.first ? (i === 0 ? 1 : i + 2) : i + 1} (${s.id}): ${p}`); });
    problems.push(...structural);
    const ruleList = (script) => (rules ? checkScript(script, rules, { sourceText: auditSrc }).problems.map(x => x.message) : []);
    if (v.ok) problems.push(...auditScript(v.script, { firstLesson: !!position?.first, sourceText: auditSrc, lessonTitle: lesson.title }).problems, ...ruleList(v.script));
    if (problems.length && v.ok) {
      const patched = patchMismatches(v.script), again = validateScript(patched.script);
      if (again.ok) { v = again; notes.push(...patched.notes); problems = [...structural, ...auditScript(v.script, { firstLesson: !!position?.first, sourceText: auditSrc, lessonTitle: lesson.title }).problems, ...ruleList(v.script)]; }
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
      const fresh = await writeScene(plan.scenes[i], i + 1, total, plan, prevText, ctx, byScene.get(i).map(x => `- ${x}`).join('\n'));
      if (fresh) scenes[i] = fresh;
    });
    r = build();
  }
  let unresolved = scenes.filter(s => s._unresolved).map(s => `${s.id}: ${s._unresolved.replace(/\n/g, ' ')}`);
  // A script that cannot be drawn at all (it breaks the schema) is a failure. One that is drawable but still has a narration/card mismatch after the
  // rewrites is NOT thrown away (about 25 AI calls): it goes on to the review, which may still fix it, and if it cannot, the problems are kept as
  // BLOCKING flags. A person must fix them (rewrite the scene) or dismiss them before the script can be approved (video-drafts.ts).
  if (r.problems.length && !r.v.ok) {
    const err = new Error(`The script still has mismatches after writing and checking every scene:\n${r.problems.map(p => `- ${p}`).join('\n')}`);
    err.raw = r.drafted;
    throw err;
  }
  // 4. the review: ONE look at the whole script collects every problem (scene scores, repeats, order, coverage, quizzes before their teaching), ONE combined
  // fix handles them together (reorder, drop, rewrite each scene with all of its issues and its neighbours), ONE re-check, then it stops and lists what is open.
  // A fixed version is only kept if it passes every structural check and has no more problems than before. No reviewer never stops a script.
  mark('review');
  const kinds0 = plan.scenes.map(s => s.kind), review = { rounds: 0, skipped: null, scenes: [], lesson: null, summary: null, rewritten: 0, open: [], changes: null };
  if (!env.AI_NO_REVIEW) {
    // The reviewer is a different family from the writer; when every such reviewer is used up for now the whole free judge chain is used (it can end on the
    // writer's own family), and only after that our own model on Modal (paid). The review says which kind answered (see judgeWithFallback).
    const { judged, narrowed } = makeJudge(env, ctx.writers, (kind, why) => { if (kind === 'same-family') review.sameFamily = why; else if (kind === 'paid') review.paidReview = why; });
    const scoreCache = new Map();        // one per script: groups of scenes the combined fix did not change are not scored again
    const panel = panelEnabled(env) ? panelMembers(env, ctx.writers) : null;       // AI_REVIEW_PANEL=on: two judges of different families, a third on disagreement
    try {
      onProgress?.('Reviewing the script');
      const collect = async (pl, sc) => {
        const kinds = pl.scenes.map(s => s.kind);
        const rows = await judged(je => reviewScenes({ lessonTitle: lesson.title, source, plan: pl, scenes: sc, kinds, env: je, firstLesson: !!position?.first, cache: scoreCache, members: panel && panel.length >= 2 && je === narrowed ? panel : null }));
        let lessonReview = null, lessonSkipped = null;
        try { lessonReview = await judged(je => reviewLesson({ lessonTitle: lesson.title, source, plan: pl, scenes: sc, kinds, env: je, firstLesson: !!position?.first })); } catch (e) { lessonSkipped = String(e.message).slice(0, 120); }
        // the checks that need no model (on-screen text for spoken terms, card shapes, spelling, timing) are a third source in the same list
        const issues = mergeIssues({ rows, lesson: lessonReview, plan: pl, needsRewrite });
        const built = build(sc, pl);
        const writtenNo = (n) => (position?.first ? (n === 1 ? 1 : n === 2 ? 0 : n - 1) : n);       // the numbers in an audit message are the finished script's; the cast scene is not a written one
        const seenAudit = new Set();
        for (const p of built.problems) { const m = /^scene (\d+)[^:]*: (.*)$/s.exec(p); const n = m ? writtenNo(Number(m[1])) : 0; if (n >= 1 && n <= sc.length && !seenAudit.has(p)) { seenAudit.add(p); issues.push({ type: 'audit', scenes: [n], action: 'rewrite', note: clip(m[2], 300) }); } }
        // a scene the writer gave up on: the final checks may have put it right on their own (a term added to the card); that is reported, not counted
        sc.forEach((x, i) => { if (x._unresolved && !built.problems.length) issues.push({ type: 'audit', scenes: [i + 1], action: 'rewrite', note: clip(x._unresolved.replace(/\n/g, ' ').replace(/^- /, ''), 300), autoFixed: true }); });
        return { rows, lesson: lessonReview, lessonSkipped, issues, autoFixed: built.notes };
      };
      const frozen = new Set(resume ? scenes.map((_, i) => i).filter(i => !resume.rewrite.has(i)) : []);
      const out = await reviewAndFix({
        plan, scenes, frozen, collect, planOk: (pl) => planProblems(pl, planOpts), onProgress,
        rewrite: async (i, instruction, pl, sc) => writeScene(pl.scenes[i], i + 1, pl.scenes.length, pl, i > 0 && pl.scenes[i - 1].kind !== 'quiz' ? pl.scenes[i - 1].topic : '', ctx, instruction),
        rebuild: (pl, sc) => build(sc, pl),
      });
      void kinds0;
      if (out.built) { plan = out.plan; scenes = out.scenes; total = plan.scenes.length; r = out.built; }
      review.rounds = out.rounds;
      // the studio shows the finished script, where the classroom scene sits second: its numbers are the written scenes' numbers with that one skipped
      const { no, txt } = finishedNumbering(!!position?.first);
      review.scenes = out.final.rows.map(x => ({ ...x, n: no(x.n) }));
      review.lesson = out.final.lesson && { ...out.final.lesson, repeats: out.final.lesson.repeats.map(txt), order: out.final.lesson.order.map(txt), summary: txt(out.final.lesson.summary), issues: out.final.lesson.issues.map(x => ({ ...x, scenes: x.scenes.map(no), note: txt(x.note) })) };
      if (out.final.lessonSkipped) review.lessonSkipped = out.final.lessonSkipped;
      review.open = out.open.filter(x => x.type !== 'audit' || !x.autoFixed).map(({ type, scenes: ns, note, reason }) => ({ type, scenes: ns.map(no), note: txt(note), reason }));
      review.autoFixed = (out.final.autoFixed || []).slice(0, 10);
      review.rewritten = out.changes.rewritten.length;
      review.changes = { moved: out.changes.moved, dropped: out.changes.dropped.map(no), rewritten: out.changes.rewritten.map(no), failed: out.changes.failed, refused: out.changes.refused.map(x => ({ ...x, scenes: x.scenes.map(no) })), kept: out.kept, rounds: out.rounds, ...(out.note ? { note: out.note } : {}) };
      review.summary = summarize(review.scenes);
      if (review.sameFamily && !ranInWriterFamily(review.scenes, ctx.writers)) review.sameFamily = null;       // a later stage answered, but with a model of another family: say nothing about the writer's
      if (review.scenes.some(x => x.panel)) review.panel = { members: panel.map(m => m.label), judges: Math.max(...review.scenes.map(x => x.panel?.judges || 0)), disagreed: review.scenes.filter(x => x.panel?.disagreed).length, scenes: review.scenes.length };
      // a scene the writer gave up on that the checks (or the combined fix) put right is no longer a manual job
      if (!r.problems.length) unresolved = [];
      if (review.scenes.length < scenes.length) review.incomplete = `the reviewer scored ${review.scenes.length} of ${scenes.length} scenes`;
    } catch (e) { review.skipped = String(e.message || e).slice(0, 200); if (e?.retryAt) review.retryAt = e.retryAt; }       // retryAt: when the free limit that ran out starts again
  } else review.skipped = 'switched off (AI_NO_REVIEW)';
  mark(null);
  const blocking = r.v.ok ? r.problems.map(p => clip(p, 400)) : [];
  if (blocking.length) review.blocking = blocking;
  const ruleWarnings = rules ? checkScript(r.v.script, rules, { sourceText: source.text }).warnings : [];
  const length = lengthReport(r.v.script, rules);
  return { readiness, planNotes, blocking, rules: rules ? { active: rules.active, minutes: rules.minutes } : null, length, script: { ...r.v.script, engine: 'stage' }, review, plan, parts: scenes.map(({ _unresolved, ...rest }) => rest), extraChars: String(extraFacts).trim().length, writers: Object.fromEntries(ctx.writers || []), warnings: [...r.notes, ...ruleWarnings, ...(length.status !== 'ok' ? [length.message] : []), ...unresolved.map(u => `scene needed a manual look: ${u}`), ...(review.skipped ? [`the script was not reviewed by a second model: ${review.skipped}`] : []), ...(review.incomplete ? [`the review is incomplete: ${review.incomplete}`] : [])], source, ai: ctx.ai, attempts: 1, escalations: ctx.escalations || 0, escalationsSkipped: ctx.escalationsSkipped || 0 };
}

// The AI script writer: turns a lesson's written notes into a studio script (see schema.mjs), checks it with the same rules the renderer uses,
// and asks the AI to fix whatever is wrong, up to three times.
//   node src/stage/write-script.mjs --course <id> --lesson <id> --out <script.json> [--instruction "..."]
import { writeFileSync } from 'node:fs';
import { complete } from '../ai.mjs';
import { fetchLesson, lessonSource } from '../video/lesson-to-script.mjs';
import { validateScript } from './schema.mjs';
import { repairScript, patchMismatches, findCuts } from './repair.mjs';
import { auditScript } from './audit.mjs';
import { writeChunkedScript } from './write-chunked.mjs';
import { rulesBlock } from './memory.mjs';
import { rulesFromPlan, checkScript, applyScene, forCourse, lengthReport, lengthScale, scaleWords } from './course-rules.mjs';

const unitLabel = (title) => String(title || '').replace(/^\s*(Unit\s*\d+)\s*[:·-]\s*/i, '$1 · ');

function prompt({ course, module, lesson, source, feedback, instruction, base, position }) {
  return forCourse(`You write the script for one lesson video of SpotCLM Academy, an online school where complete beginners learn contract lifecycle management (CLM) for a career.

THE SHOW (these facts are fixed for every video: use them and never contradict them)
- Lessons are taught in a bright, friendly classroom with a big TV screen. The screen is where each idea is SHOWN while Soomy explains it.
- SOOMY is the instructor and the LEAD of the whole course: a friendly white-and-blue teacher robot whose face is a screen showing a sound wave while he speaks. He is the ONLY voice in the video. He opens, explains everything, asks every quick-check question, gives every answer and closes. Warm, patient, calm and a little playful; he speaks slowly and clearly, like a good teacher.
- INDOO is Soomy's small, curious helper: a white, round-eyed, jellyfish-shaped robot. Indoo never speaks aloud. Indoo pops up beside the screen with a short hint in a speech bubble and a happy chirp when a word is tricky or a step is easy to miss, and every student can press the "Ask Indoo AI" button in the video player to ask any question about the lesson and get a plain answer. Indoo is curious and encouraging.
- LILY is a new CLM analyst and the student's stand-in. She has no voice of her own: when she has a beginner's question it appears in a speech bubble next to her face (she is raising her hand), the video has Soomy read it aloud so no student misses it, and then Soomy answers it. She never explains or answers anything.

THE STRUCTURE OF EVERY VIDEO (about 4 to 6 minutes, 8 to 14 scenes)
1. Scene 1, the welcome (a "hook" card). The FIRST sentence is the greeting (see rule 13). Then 2 or 3 calm sentences on what this lesson is about and why it matters in real work, said through one concrete reason (never the stock lines "this matters for your career" or "this is important for your career"). Then Soomy says what the student will learn ("First you will see ..., then ..., and finally ...") and each point appears in the card's "learn" list as he says it. NEVER open with a sudden question such as "Have you ever ...?": ease the student in.
2. If this is the FIRST LESSON OF THE COURSE (see LESSON POSITION below): scene 2 is a "cast" scene that introduces the classroom. Soomy introduces himself and his way of teaching. Then Indoo: what Indoo does (hint bubbles, the happy chirp, the "Ask Indoo AI" button). Then Lily: the student's stand-in whose questions appear in a bubble and who Soomy always answers. Each person appears on the card as Soomy names them.
3. Teaching scenes, ONE idea per scene. Whenever Soomy defines or names an important term (CLM, contract, party ...), show a "define" card (the term, what it stands for, the meaning in plain words, an example, why it matters). Use steps, anatomy, timeline or story cards for processes, the parts of a document, dates and a student's question. The screen must EXPLAIN: show the example, the parts, the steps. It is a classroom board, not decoration.
4. After every two or three teaching scenes, a short question scene asked by Soomy (1 or 2 in the whole video).
5. The last scene is a short recap and a friendly goodbye that says what comes next.

GOAL: a complete beginner finishes the video UNDERSTANDING the lesson, feeling calm, welcome and curious, never lost and never rushed.

HARD RULES
1. Use ONLY facts, names, numbers and examples that are in the LESSON TEXT below. Never invent statistics, percentages, laws or company claims. You may use everyday examples the lesson itself uses.
2. Plain words. Sentences of 18 words or fewer, one idea each. Explain every new term in simple words the first time it is used. No idioms, no slang. Write for people who may read the captions in a second language.
3. Write NARRATION as natural speech for Soomy: short sentences, direct address ("you"), a little warmth. Never read bullet lists aloud like a slide.
4. 8 to 14 scenes in total, about 4 to 6 minutes (650 to 850 words of narration in all; a lesson with an approved longer length may run longer). Each teaching scene's narration is 55 to 85 words (never more than 900 characters). Scene 1 is the welcome (card type "hook"), see THE STRUCTURE.
5. Use varied cards: "define", "steps", "anatomy", "timeline", "story", "cast" and "hook" (see below). Pick the card that SHOWS the idea best. Do not use the same card type three times in a row.
6. Cues make things appear on the exact word. "at" must be a phrase COPIED EXACTLY from that scene's narration (2 to 6 words). Reveal each card item (and move focus) when Soomy starts talking about it.
7. Lily: in 1 or 2 scenes at most, ALWAYS a "story" card (that is the only card that shows her face) where Lily asks a short beginner question about what Soomy has just explained. Put the same words in card data "line" and in lily.say (max 160 characters). Her question appears in her bubble and the video has Soomy read it aloud there (in his voice, from lily.say), so it is never part of his narration. lily.before is a phrase from the narration: her question appears just before that sentence, and the sentences from there on are Soomy ANSWERING her (start with a short warm acknowledgement such as "Good question."). Soomy's narration must NEVER read, quote or repeat her question and never say that Lily asks or says something: the video reads lily.say for you at that moment. Never put lily on any other card type. Quick-check question scenes are asked by Soomy, never by Lily.
8. Indoo: a short line (at most 70 characters) in at most half of the scenes, tied to a phrase with "at". Curious or cheerful, never repeating the narration.
9. Include 1 or 2 QUESTION scenes after the main ideas, each testing one fact from the lesson. A question scene has no card and no cues: just "quiz" {question, options (exactly 3, short), answer (0, 1 or 2), explanation (one clear sentence)}. Leave its "narration" out: in the video Soomy only says "Quiz time!" and the screen waits. The student's player draws the question and options from this data and shows the explanation afterwards, so write them so they stand on their own, and never rely on the video to say them.
10. The last scene is a short recap: a "steps" card with 2 to 4 panels, "What to remember".
11. For each scene give 1 to 3 "terms" ONLY for words the student will meet in the lesson and might not know: {term, meaning in plain words, at most 140 characters}. Also a short "hint": one friendly nudge (never the full answer).
12b. "focus" says what the camera looks at in a scene: "screen" (the default: zoom in so the card fills the frame, when the card carries the explanation), "soomy" (zoom out to the classroom when Soomy talks to the student: a warm bridge, encouragement, the goodbye; the card may be left out) or "indoo" (zoom out when introducing Indoo). Use "soomy" or "indoo" in at most 2 scenes of a video; teaching scenes use "screen".
12. mood is one of warm, excited, worried, calm, curious, delighted: pick what fits the moment (a risk or a mistake is "worried", a reveal is "excited"). soomy.pose is point, rest or wave: use "point" when he shows something on the card, "wave" at the start, "rest" when he talks to the student.
13. THE OPENING IS FIXED. The FIRST sentence of scene 1 is Soomy greeting the student, introducing himself and welcoming them to SpotCLM Academy, for example "Hello, I'm Soomy, and welcome to SpotCLM Academy." Never put the welcome later or at the end. Then he tells the student what THIS lesson is about. The hook card's title1/title2 name the topic of THIS lesson (for example "What is" / "CLM?"), not a side example, and never the welcome or the words "SpotCLM Academy" (a welcome banner on the card already says it; each title line is at most 14 characters).
13b. WHAT HE SAYS MUST BE ON THE SCREEN. Every acronym, name or term Soomy stresses in a scene (CLM, Counterparty, a **bold** term) must be written on that scene's card (a title, a panel, a detail line). Every part the card shows must be named in the narration. If he defines something, the definition is on the card. Do not say a term on a scene whose card does not show it.
13f. NO SALES. The video teaches; it never sells. Do not advertise the course, prices, certificates, discounts or other courses, and never tell the student to buy, enrol, sign up or share. Sales and promotion are separate free videos.
13d. SPELLING AND FIT. Every word on the screen and in the narration is spelled correctly (US English). Every text on a card fits its limit below: never write a longer text hoping it will fit, because it would be cut off.
13e. EXPLAIN THE SCREEN, DO NOT READ IT. The card shows the short version (a term, a few key words, an example line); Soomy names what is on the screen and then explains it in his own fuller words. He never reads a card's meaning, example line, why line, tip or clause text word for word, but he does say every title, panel name and block title with the same words. When he defines a term, the term is on screen before he finishes the sentence. When he points ("look at the note at the bottom of the page"), he names only parts the card really has: a define card is a page with the term and meaning in the middle, the example on a yellow sticky note on the lower part of the page and the why line in the right margin under "Why it matters"; there is no box and no coloured card. A pointer always carries the idea: "the note in the margin says why it matters: ..." goes on to give the reason, never stops there.
13c. In a steps, anatomy or timeline scene the narration walks through the card's items IN ORDER: first a sentence that introduces the topic (the title), then one or two sentences for p1 that use p1's own name or words, then p2, and so on. Never talk about p3 before p2. Every panel must be spoken about.
14. Keep every text field SHORT so it fits on screen (limits below).

CARD TYPES AND THEIR DATA (every id must be unique inside the card; text limits are strict)
- hook (scene 1 only): {"title1":"What is","title2":"CLM?" (each at most 14 characters; the topic of THIS lesson),"learn":[2 or 3 points, each at most 38 characters, what the student will learn],"paper":{"heading":"Service Agreement"},"chip":{"label":"Everyday contract","title":"Phone plan","line":"12 months · 20 a month"}}. Items: welcome, title, l1, l2, l3 (the learn points), paper, chip. Cue each learn point when Soomy says it.
- define (a key idea): {"term":"at most 16 characters","full":"at most 36 characters, what an acronym stands for (optional)","meaning":"at most 130 characters, plain words","example":{"label":"EXAMPLE","l1":"at most 46 characters","l2":"at most 46 characters"},"why":"at most 100 characters, why it matters (optional)"}. Items: term, meaning, example, why.
- cast (first lesson of a course only): {"title":"Meet your classroom","people":[{"id":"soomy","name":"Soomy","role":"at most 30 characters","help":"at most 130 characters"},{"id":"indoo","name":"Indoo","role":"...","help":"..."},{"id":"lily","name":"Lily","role":"...","help":"..."}]}. Items: title, soomy, indoo, lily.
- steps: {"title":"at most 36 characters","panels":[2 to 4 of {"id":"p1","name":"at most 14 characters","l1":"at most 24 characters","l2":"at most 24 characters","icon":"gift|check|coins|target|clock|lock|doc|people|money|calendar"}],"details":{"p1":{"label":"same as the name","h1":"at most 26 characters","h2":"at most 26 characters","example":{"label":"Example: ...","l1":"at most 46 characters","l2":"at most 46 characters"},"tip":"at most 55 characters"}}}. EVERY panel needs a details entry. Items: title, p1... Use cues {"item":"p1"} and {"focus":"p1"} together so the highlight follows the voice.
- anatomy (a real contract page, one clause per block): {"heading":"Service Agreement","date":"1 March 2026","blocks":[2 to 4 of {"id":"parties","color":"amber|green|blue|rose|sky","title":"at most 14 characters","sub":"at most 34 characters","chip":"at most 20 characters","text":"the clause as written in the contract, at most 140 characters, using only wording and facts from the lesson text","redline":{"del":"old wording","ins":"new wording"} (only when the lesson is about changing a contract),"lines":[1 or 2 lines of at most 38 characters, only when there is no clause wording]}],"signers":[up to 2 names, only when the lesson is about signing]}. Items and focus: the block ids.
- timeline (dates and money): {"title":"…","subtitle":"…","zones":[{"from":0,"to":0.56,"label":"…","color":"sky|rose|amber|green"}],"markers":[{"id":"m1","x":0.0,"label":"Signed","date":"1 March","color":"sky|amber|rose","below":false,"flag":false,"lock":false}],"bracket":{"from":0.56,"to":0.94,"label":"60 days of notice"},"stats":[2 or 3 of {"id":"s1","big":"12,000","label":"at most 30 characters","color":"white|amber|rose","hot":false}]}. x, from and to run from 0 to 1 along the line. Items: title, the marker ids, bracket, the stat ids.
- story (Lily asks): {"line":"at most 150 characters, exactly the words Lily says","paper":{"heading":"…","date":"…","rows":[1 or 2 of {"id":"r1","color":"green|blue|amber|rose","text":"at most 48 characters","chip":"at most 8 characters"}]}}. Items: bubble, r1... Set scene.lily = {"face":"awe|smile|concerned|explaining|calm|smileBig","say":"same words as line","before":"phrase from the narration"}.

OUTPUT: ONLY one JSON object, no commentary: {"title":"...","scenes":[{"id":"short-unique-id","narration":"...","mood":"...","soomy":{"pose":"..."},"card":{"type":"...","data":{...}},"cues":[...],"indoo":{"say":"...","at":"..."},"lily":{...},"terms":[...],"hint":"..."}, ...]}. For question scenes: {"id":"...","mood":"curious","soomy":{"pose":"rest"},"quiz":{...},"terms":[],"hint":"..."}. Do not include "camera" or "unit".

LESSON POSITION: ${position?.first ? 'THIS IS THE FIRST LESSON OF THE COURSE. Include the "cast" scene (scene 2) that introduces Soomy, Indoo and Lily.' : `Lesson ${position?.n || '?'} of ${position?.total || '?'}. Do NOT include a cast scene; the characters are already known.`}

${base ? `CURRENT SCRIPT (keep every scene the request does not touch, word for word):\n${JSON.stringify(base)}\n\nREQUEST FROM THE COURSE TEAM: ${instruction || '(improve it)'}\n\n` : instruction ? `REQUEST FROM THE COURSE TEAM: ${instruction}\n\n` : ''}${feedback ? `YOUR LAST ATTEMPT HAD THESE PROBLEMS. Fix them all and return the whole script again:\n${feedback}\n\n` : ''}COURSE: ${course.title}
MODULE: ${module.title}
LESSON: ${lesson.title}

LESSON TEXT:
${source.text}${rulesBlock(source)}`, source.courseRules);
}

// numbers the video says or shows that the lesson text never mentions (a warning for the course team, not a failure)
function ungrounded(script, sourceText) {
  const txt = sourceText.replace(/[,\s]/g, '');
  // only the words a student reads or hears: positions on a card (a marker at 0.25 of the line) are numbers too, but not claims
  const words = (o, out = []) => { if (typeof o === 'string') out.push(o); else if (o && typeof o === 'object') for (const v of Object.values(o)) words(v, out); return out; };
  const hay = words(script.scenes.map(s => [s.narration, s.card?.data, s.quiz, s.lily?.say, s.indoo?.say])).join(' ').replace(/[,\s]/g, '');
  const nums = new Set((hay.match(/\d[\d.]*/g) || []).filter(n => n.length >= 2));
  return [...nums].filter(n => !txt.includes(n));
}


// Second pass: the first draft gets the structure right but writes thin narration. The AI rewrites only the narration of each teaching scene,
// fuller and warmer, with the same facts, and the cues are timed again afterwards.
async function deepen(script, source, { env, lesson }) {
  const targets = script.scenes.filter(s => !s.quiz);
  const list = targets.map(s => {
    const keep = [s.lily?.before, s.indoo?.at].filter(Boolean);
    return `SCENE "${s.id}" (shows a ${s.card?.type} card; mood ${s.mood})${keep.length ? `; keep these exact phrases in the new narration: ${keep.map(k => `"${k}"`).join(', ')}` : ''}${s.lily?.say ? `; Lily asks "${s.lily.say}" just before the sentence containing the phrase above, so the narration must lead up to her question and then answer it` : ''}
CURRENT: ${s.narration}`;
  }).join('\n\n');
  const text = `You are improving the narration of a lesson video for complete beginners. The narrator is Soomy, a warm and patient teacher robot. Below are the scenes with their current narration, then the LESSON TEXT.
Rewrite ONLY the narration of every scene so that it teaches fully and warmly. Soomy leads and explains everything. Where Lily asks something, Soomy only answers it AFTER she has spoken: his narration never reads, quotes or repeats her question and never says that Lily asks or says something.

- 70 to 90 words per scene, spoken slowly and clearly (the first scene and the last scene 60 to 85 words). Add the missing explanation: an everyday example, why it matters, a plain-words restatement. Never repeat a sentence.
- Open each scene with a relatable moment, a question or a short story beat, then explain the idea step by step in plain words, with an everyday example the lesson itself uses. Close with a short bridge to what comes next.
- Sentences of 20 words or fewer, one idea each. Explain every new term the first time it appears. Talk to the student as "you".
- Use ONLY facts, names and numbers from the LESSON TEXT. Do not invent anything. Keep every phrase you were told to keep, word for word.
- Keep the same teaching order as the current narration of each scene.
OUTPUT: only JSON: {"scenes":[{"id":"...","narration":"..."}]} with one entry per scene below, in the same order.

${list}

LESSON TEXT:
${source.text}`;
  const { text: out } = await complete('script', text, { json: true, env, maxOut: 12000 });
  const byId = new Map((JSON.parse(out).scenes || []).map(x => [x.id, String(x.narration || '').trim()]));
  let changed = 0;
  const scenes = script.scenes.map(sc => { const n = byId.get(sc.id); if (!sc.quiz && n && n.split(/\s+/).length >= sc.narration.split(/\s+/).length) { changed++; return { ...sc, narration: n.slice(0, 880) }; } return sc; });
  return { script: { ...script, scenes }, changed };
}

export async function writeStageScript({ course, module, lesson, position }, { instruction = '', base = null, env = process.env, onProgress } = {}) {
  // A new video (or a full rewrite) is written scene by scene: a plan, then one focused request per scene. Changes to an existing script keep the one-request path below.
  if (!base && env.AI_WRITER !== 'oneshot') return writeChunkedScript({ course, module, lesson, position }, { instruction, env, onProgress });
  const rules = lesson.courseRules || (lesson.coursePlan ? rulesFromPlan(lesson.coursePlan, { lessonId: lesson.id, n: position?.n }) : null);
  const source = { ...lessonSource(lesson), rules: String(lesson.memory?.text || ''), courseRules: rules };
  if (source.text.length < 120) throw new Error(`"${lesson.title}" has too little text (${source.text.length} characters) to make a video from. Write the lesson first.`);
  let feedback = '', last = null, lastRaw = null;
  for (let attempt = 1; attempt <= 4; attempt++) {
    onProgress?.(attempt === 1 ? 'Writing the script' : `Fixing the script (try ${attempt}): ${feedback.split('\n')[0].replace(/^- /, '').slice(0, 110)}`);
    let raw;
    try {
      const { text, provider, model } = await complete('script', prompt({ course, module, lesson, source, feedback, instruction, base, position }), { json: true, env, maxOut: 14000 });
      raw = JSON.parse(text); last = { provider, model }; lastRaw = raw;
    } catch (e) {
      if (e.code === 'AI_EXHAUSTED') throw e;
      feedback = `- The reply could not be used: ${e.message}`; continue;
    }
    const drafted = { title: raw.title || lesson.title, unit: unitLabel(module.title), scenes: (raw.scenes || []).map((sc, i) => ({ ...sc, ...(i === 0 ? { camera: 'room>teach' } : {}) })) };
    const cuts = attempt < 4 ? findCuts(drafted) : [];          // texts too long for their place on a card: ask for shorter ones instead of cutting them
    const { script, notes } = repairScript(rules ? { ...drafted, ...(rules.noExclamation ? { courseRules: { noExclamation: true } } : {}), scenes: drafted.scenes.map(x => applyScene(x, rules).scene) } : drafted);
    let v = validateScript(script);
    let problems = [...(v.ok ? [] : v.errors), ...cuts];
    let extra = notes;
    if (v.ok) {
      const thin = (x) => x.script.scenes.reduce((n, sc) => n + (sc.quiz ? 0 : sc.narration.split(/\s+/).length), 0) < 700;
      // a small model writes thin narration: the "fuller and warmer" pass is repeated (up to three times) until the video is long enough
      for (let pass = 1; pass <= 3 && thin(v); pass++) {
        try {
          onProgress?.(pass === 1 ? 'Making the narration fuller and warmer' : `Making the narration fuller (pass ${pass})`);
          const d = await deepen(v.script, source, { env, lesson });
          const r2 = repairScript(d.script);
          const v2 = validateScript(r2.script);
          if (v2.ok) { v = v2; extra = [...notes, ...r2.notes]; } else break;
        } catch (e) { if (e.code === 'AI_EXHAUSTED') throw e; break; /* keep what we have and report it below */ }
      }
    }
    if (v.ok) {
      if (v.script.scenes[0].card?.type !== 'hook') problems.push('scene 1 must use a "hook" card');
      if (v.script.scenes.length < 8) problems.push('use at least 8 scenes (10 to 14 is ideal): one idea per scene');
      if (!v.script.scenes.some(s => s.quiz)) problems.push('add at least one question scene (with a "quiz")');
      const sc = v.script.scenes;
      const words = sc.reduce((n, s) => n + (s.quiz ? 0 : s.narration.split(/\s+/).length), 0);
      if (words < 600 * lengthScale(rules)) problems.push(`the narration is only ${words} words in total; teach the lesson fully and slowly (${scaleWords('650 to 850', lengthScale(rules))} words, about ${rules?.minutes?.longer ? `${rules.minutes.min} to ${rules.minutes.max}` : '4 to 6'} minutes)`);
      sc.forEach((s, i) => { const n = s.quiz ? 99 : s.narration.split(/\s+/).length; if (n < (i === sc.length - 1 ? 35 : 45)) problems.push(`scene ${i + 1} (${s.id}) has only ${n} words of narration; write at least 50 (a short story or example, then the explanation)`); });
      if (!sc.some(s => s.lily?.say)) problems.push('add one story scene where Lily asks a beginner question (lily.say, shown in her bubble) and Soomy answers her');
      // the screen must show what Soomy says, and Soomy must say what the screen shows. Any mismatch is an ERROR: the AI is asked to fix it, and a video with a
      // mismatch is never published (the live video stays as it is). On the last try only what can be fixed safely is patched.
      let audit = auditScript(v.script, { firstLesson: !!position?.first, sourceText: source.text });
      if (rules) audit.problems.push(...checkScript(v.script, rules, { sourceText: source.text }).problems.map(x => x.message));
      if (attempt < 4) problems.push(...audit.problems);
      else if (audit.problems.length) {
        const patched = patchMismatches(v.script), again = validateScript(patched.script);
        if (again.ok) { v = again; extra.push(...patched.notes); audit = auditScript(v.script, { firstLesson: !!position?.first, sourceText: source.text }); }
        problems.push(...audit.problems);
      }
    }
    if (!problems.length) {
      const length = lengthReport(v.script, rules);
      const warnings = [...extra, ...(length.status !== 'ok' ? [length.message] : []), ...ungrounded(v.script, source.text).map(n => `the number "${n}" is not in the lesson text: check it`)];
      return { script: { ...v.script, engine: 'stage' }, warnings, source, ai: last, attempts: attempt };
    }
    feedback = problems.map(p => `- ${p}`).join('\n');
  }
  const err = new Error(`The AI could not produce a script without mismatches after 4 tries. Last problems:
${feedback}`);
  err.raw = lastRaw;
  throw err;
}

if (process.argv[1]?.endsWith('write-script.mjs')) {
  const args = process.argv.slice(2), opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
  const [courseId, lessonId, out] = [opt('course'), opt('lesson'), opt('out')];
  if (!courseId || !lessonId || !out) { console.error('usage: write-script.mjs --course <id> --lesson <id> --out <script.json> [--instruction "..."]'); process.exit(1); }
  try {
    const found = await fetchLesson(courseId, lessonId);
    const r = await writeStageScript(found, { instruction: opt('instruction') || '', onProgress: (m) => console.log(m) });
    writeFileSync(out, JSON.stringify(r.script, null, 2));
    console.log(`Wrote ${out}: ${r.script.scenes.length} scenes via ${r.ai.provider}:${r.ai.model} in ${r.attempts} attempt(s)`);
    r.warnings.forEach(w => console.log('warning:', w));
  } catch (e) { if (e.raw) writeFileSync(out + '.raw.json', JSON.stringify(e.raw, null, 2)); console.error(e.message); process.exit(1); }
}

// The AI script writer: turns a lesson's written notes into a studio script (see schema.mjs), checks it with the same rules the renderer uses,
// and asks the AI to fix whatever is wrong, up to three times.
//   node src/stage/write-script.mjs --course <id> --lesson <id> --out <script.json> [--instruction "..."]
import { writeFileSync } from 'node:fs';
import { complete } from '../ai.mjs';
import { fetchLesson, lessonSource } from '../video/lesson-to-script.mjs';
import { validateScript } from './schema.mjs';
import { repairScript, patchMismatches } from './repair.mjs';
import { auditScript } from './audit.mjs';

const unitLabel = (title) => String(title || '').replace(/^\s*(Unit\s*\d+)\s*[:·-]\s*/i, '$1 · ');

function prompt({ course, module, lesson, source, feedback, instruction, base }) {
  return `You write the script for one lesson video of SpotCLM Academy, a course for beginners who want a career in contract lifecycle management (CLM). Three characters appear:
- SOOMY, a friendly teacher robot and the LEAD of the whole course. He opens the video, introduces every idea, explains everything, asks every quick-check question, gives every answer, and closes. All narration is his. Warm, patient, a little playful.
- LILY, a new CLM analyst, the student's stand-in. She does NOT speak aloud: she only raises a question, shown as a speech bubble next to her face on screen (the student raising a hand). She never explains, never states a fact, never gives an answer. Soomy is the ONLY voice in the whole video and he answers her.
- INDOO, a small curious helper robot. She never speaks aloud: she shows a short line in a speech bubble (a beginner's "wait, why?" or a happy reaction).

GOAL: a complete beginner finishes the video UNDERSTANDING the lesson, feeling curious and calm, never lost. Teach it as a short story AND a clear explanation: open from everyday life (a phone plan, renting a flat), show why it matters, explain each idea in plain words, then let the student check themselves.

HARD RULES
1. Use ONLY facts, names, numbers and examples that are in the LESSON TEXT below. Never invent statistics, percentages, laws or company claims. You may use everyday examples the lesson itself uses.
2. Plain words. Sentences of 20 words or fewer, one idea each. Explain every new term in simple words the first time it is used. No idioms, no slang. Write for people who may read the captions in a second language.
3. Write NARRATION as natural speech for Soomy: short sentences, direct address ("you"), a little warmth. Never read bullet lists aloud like a slide.
4. 5 to 8 scenes in total, about 3 to 5 minutes. Each scene's narration is 60 to 140 words (never more than 900 characters). Scene 1 is a hook (card type "hook") that opens with a real-life moment or a question and promises what the student will learn.
5. Use varied cards: "steps", "anatomy", "timeline", "story" and "hook" (see below). Pick the card that SHOWS the idea best. Do not use the same card type three times in a row.
6. Cues make things appear on the exact word. "at" must be a phrase COPIED EXACTLY from that scene's narration (2 to 6 words). Reveal each card item (and move focus) when Soomy starts talking about it.
7. Lily: in 1 or 2 scenes at most, ALWAYS a "story" card (that is the only card that shows her face) where Lily asks a short beginner question about what Soomy has just explained. Put the same words in card data "line" and in lily.say (max 160 characters). Her question appears in her bubble while Soomy pauses; nobody reads it aloud. lily.before is a phrase from the narration: her question appears just before that sentence, and the sentences from there on are Soomy ANSWERING her (start with a short warm acknowledgement such as "Good question."). Soomy's narration must NEVER read, quote or repeat her question and never say that Lily asks or says something: she says it herself. Never put lily on any other card type. Quick-check question scenes are asked by Soomy, never by Lily.
8. Indoo: a short line (at most 70 characters) in at most half of the scenes, tied to a phrase with "at". Curious or cheerful, never repeating the narration.
9. Include 1 or 2 QUESTION scenes after the main ideas, each testing one fact from the lesson. A question scene has no card and no cues: just "quiz" {question, options (exactly 3, short), answer (0, 1 or 2), explanation (one clear sentence)}. Leave its "narration" out (the engine reads the question and options aloud).
10. The last scene is a short recap: a "steps" card with 2 to 4 panels, "What to remember".
11. For each scene give 1 to 3 "terms" ONLY for words the student will meet in the lesson and might not know: {term, meaning in plain words, at most 140 characters}. Also a short "hint": one friendly nudge (never the full answer).
12. mood is one of warm, excited, worried, calm, curious, delighted: pick what fits the moment (a risk or a mistake is "worried", a reveal is "excited"). soomy.pose is point, rest or wave: use "point" when he shows something on the card, "wave" at the start, "rest" when he talks to the student.
13. THE OPENING IS FIXED. The FIRST sentence of scene 1 is Soomy greeting the student, introducing himself and welcoming them to SpotCLM Academy, for example "Hello, I'm Soomy, and welcome to SpotCLM Academy." Never put the welcome later or at the end. Then he tells the student what THIS lesson is about. The hook card's title1/title2 name the topic of THIS lesson (for example "What is" / "CLM?"), not a side example, and never the welcome or the words "SpotCLM Academy" (a welcome banner on the card already says it; each title line is at most 14 characters).
13b. WHAT HE SAYS MUST BE ON THE SCREEN. Every acronym, name or term Soomy stresses in a scene (CLM, Counterparty, a **bold** term) must be written on that scene's card (a title, a panel, a detail line). Every part the card shows must be named in the narration. If he defines something, the definition is on the card. Do not say a term on a scene whose card does not show it.
13c. In a steps, anatomy or timeline scene the narration walks through the card's items IN ORDER: first a sentence that introduces the topic (the title), then one or two sentences for p1 that use p1's own name or words, then p2, and so on. Never talk about p3 before p2. Every panel must be spoken about.
14. Keep every text field SHORT so it fits on screen (limits below).

CARD TYPES AND THEIR DATA (every id must be unique inside the card; text limits are strict)
- hook (scene 1 only): {"title1":"What is a","title2":"contract?" (both short),"subtitle":"at most 40 characters","paper":{"heading":"Service Agreement"},"chip":{"label":"Everyday contract","title":"Phone plan","line":"12 months · 20 a month"}}. Items: title, paper, chip.
- steps: {"title":"at most 36 characters","panels":[2 to 4 of {"id":"p1","name":"at most 14 characters","l1":"at most 24 characters","l2":"at most 24 characters","icon":"gift|check|coins|target|clock|lock|doc|people|money|calendar"}],"details":{"p1":{"label":"same as the name","h1":"at most 26 characters","h2":"at most 26 characters","example":{"label":"Example: ...","l1":"at most 46 characters","l2":"at most 46 characters"},"tip":"at most 55 characters"}}}. EVERY panel needs a details entry. Items: title, p1... Use cues {"item":"p1"} and {"focus":"p1"} together so the highlight follows the voice.
- anatomy (a document with colour-coded parts): {"heading":"Service Agreement","date":"1 March 2026","blocks":[2 to 4 of {"id":"parties","color":"amber|green|blue|rose|sky","title":"at most 14 characters","sub":"at most 34 characters","chip":"at most 20 characters","lines":[1 or 2 lines of at most 38 characters]}]}. Items and focus: the block ids.
- timeline (dates and money): {"title":"…","subtitle":"…","zones":[{"from":0,"to":0.56,"label":"…","color":"sky|rose|amber|green"}],"markers":[{"id":"m1","x":0.0,"label":"Signed","date":"1 March","color":"sky|amber|rose","below":false,"flag":false,"lock":false}],"bracket":{"from":0.56,"to":0.94,"label":"60 days of notice"},"stats":[2 or 3 of {"id":"s1","big":"12,000","label":"at most 30 characters","color":"white|amber|rose","hot":false}]}. x, from and to run from 0 to 1 along the line. Items: title, the marker ids, bracket, the stat ids.
- story (Lily asks): {"line":"at most 150 characters, exactly the words Lily says","paper":{"heading":"…","date":"…","rows":[1 or 2 of {"id":"r1","color":"green|blue|amber|rose","text":"at most 48 characters","chip":"at most 8 characters"}]}}. Items: bubble, r1... Set scene.lily = {"face":"awe|smile|concerned|explaining|calm|smileBig","say":"same words as line","before":"phrase from the narration"}.

OUTPUT: ONLY one JSON object, no commentary: {"title":"...","scenes":[{"id":"short-unique-id","narration":"...","mood":"...","soomy":{"pose":"..."},"card":{"type":"...","data":{...}},"cues":[...],"indoo":{"say":"...","at":"..."},"lily":{...},"terms":[...],"hint":"..."}, ...]}. For question scenes: {"id":"...","mood":"curious","soomy":{"pose":"rest"},"quiz":{...},"terms":[],"hint":"..."}. Do not include "camera" or "unit".

${base ? `CURRENT SCRIPT (keep every scene the request does not touch, word for word):\n${JSON.stringify(base)}\n\nREQUEST FROM THE COURSE TEAM: ${instruction || '(improve it)'}\n\n` : instruction ? `REQUEST FROM THE COURSE TEAM: ${instruction}\n\n` : ''}${feedback ? `YOUR LAST ATTEMPT HAD THESE PROBLEMS. Fix them all and return the whole script again:\n${feedback}\n\n` : ''}COURSE: ${course.title}
MODULE: ${module.title}
LESSON: ${lesson.title}

LESSON TEXT:
${source.text}`;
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

- 70 to 110 words per scene (the first scene and the last scene 55 to 90 words).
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

export async function writeStageScript({ course, module, lesson }, { instruction = '', base = null, env = process.env, onProgress } = {}) {
  const source = lessonSource(lesson);
  if (source.text.length < 120) throw new Error(`"${lesson.title}" has too little text (${source.text.length} characters) to make a video from. Write the lesson first.`);
  let feedback = '', last = null, lastRaw = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    onProgress?.(attempt === 1 ? 'Writing the script' : `Fixing the script (try ${attempt}): ${feedback.split('\n')[0].replace(/^- /, '').slice(0, 110)}`);
    let raw;
    try {
      const { text, provider, model } = await complete('script', prompt({ course, module, lesson, source, feedback, instruction, base }), { json: true, env, maxOut: 14000 });
      raw = JSON.parse(text); last = { provider, model }; lastRaw = raw;
    } catch (e) {
      if (e.code === 'AI_EXHAUSTED') throw e;
      feedback = `- The reply could not be used: ${e.message}`; continue;
    }
    const drafted = { title: raw.title || lesson.title, unit: unitLabel(module.title), scenes: (raw.scenes || []).map((sc, i) => ({ ...sc, ...(i === 0 ? { camera: 'room>teach' } : {}) })) };
    const { script, notes } = repairScript(drafted);
    let v = validateScript(script);
    let problems = v.ok ? [] : v.errors;
    let extra = notes;
    if (v.ok) {
      const thin = (x) => x.script.scenes.reduce((n, sc) => n + (sc.quiz ? 0 : sc.narration.split(/\s+/).length), 0) < 480;
      if (thin(v)) {
        try {
          onProgress?.('Making the narration fuller and warmer');
          const d = await deepen(v.script, source, { env, lesson });
          const r2 = repairScript(d.script);
          const v2 = validateScript(r2.script);
          if (v2.ok) { v = v2; extra = [...notes, ...r2.notes]; }
        } catch (e) { if (e.code === 'AI_EXHAUSTED') throw e; /* keep the first draft and report it below */ }
      }
    }
    if (v.ok) {
      if (v.script.scenes[0].card?.type !== 'hook') problems.push('scene 1 must use a "hook" card');
      if (v.script.scenes.length < 4) problems.push('use at least 4 scenes');
      if (!v.script.scenes.some(s => s.quiz)) problems.push('add at least one question scene (with a "quiz")');
      const sc = v.script.scenes;
      const words = sc.reduce((n, s) => n + (s.quiz ? 0 : s.narration.split(/\s+/).length), 0);
      if (words < 420) problems.push(`the narration is only ${words} words in total; teach the lesson fully and warmly`);
      sc.forEach((s, i) => { const n = s.quiz ? 99 : s.narration.split(/\s+/).length; if (n < (i === sc.length - 1 ? 40 : 50)) problems.push(`scene ${i + 1} (${s.id}) has only ${n} words of narration; write at least 50 (a short story or example, then the explanation)`); });
      if (!sc.some(s => s.lily?.say)) problems.push('add one story scene where Lily asks a beginner question (lily.say, shown in her bubble) and Soomy answers her');
      // the screen must show what Soomy says (strict on the first two tries; on the last it is reported to the course team instead of failing the video)
      let audit = auditScript(v.script);
      if (attempt < 3) problems.push(...audit.problems);
      else if (audit.problems.length) {
        // the AI had its chances: patch what can be patched safely, and report whatever is left for a person to check
        const patched = patchMismatches(v.script), again = validateScript(patched.script);
        if (again.ok) { v = again; extra.push(...patched.notes); audit = auditScript(v.script); }
        extra.push(...audit.problems.map(p => `MISMATCH (check by hand): ${p}`));
      }
      for (let i = 1; i < sc.length; i++) if (sc[i].quiz && sc[i - 1].quiz) problems.push('do not put two question scenes next to each other; teach something between them');
      if (sc.slice(0, 2).some(s => s.quiz)) problems.push('the first two scenes must teach, not ask questions');
    }
    if (!problems.length) {
      const warnings = [...extra, ...ungrounded(v.script, source.text).map(n => `the number "${n}" is not in the lesson text: check it`)];
      return { script: { ...v.script, engine: 'stage' }, warnings, source, ai: last, attempts: attempt };
    }
    feedback = problems.map(p => `- ${p}`).join('\n');
  }
  const err = new Error(`The AI could not produce a valid script after 3 tries. Last problems:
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

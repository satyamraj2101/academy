import { LOOK_NAMES } from './lily.mjs';
// The studio script: what an AI (or a person) writes for a lesson video. validateScript() checks it and explains every problem in plain words,
// so a wrong script is caught before any rendering starts.
//
// {
//   "title": "What a contract is", "unit": "Unit 1 · What a contract is",
//   "scenes": [{
//     "id": "intro", "camera": "room" | "teach" | "room>teach",   // the first scene starts in the room and zooms in; the rest default to the close teaching layout
//     "narration": "What Soomy says.", "mood": "warm",            // warm, excited, worried, calm, curious, delighted
//     "card": { "type": "hook" | "steps" | "anatomy" | "timeline" | "story", "data": { ... } },
//     "soomy": { "pose": "point" | "rest" | "wave" },
//     "indoo": { "say": "A short line", "at": "phrase in the narration" },
//     "lily":  { "face": "smile" | "awe" | ..., "say": "What Lily asks; Soomy reads it aloud", "before": "phrase: Soomy reads it just before this" },
//     "cues": [ { "item": "p1", "at": "phrase" }, { "focus": "p2", "at": "phrase" } ],
//     "terms": [ { "term": "Consideration", "meaning": "What each side gives in return." } ],   // up to 3, shown in the player's key terms
//     "hint": "One friendly nudge for the Ask Indoo AI button",
//     "quiz": { "question": "...", "options": ["A", "B", "C"], "answer": 1, "explanation": "Why." }   // a question scene: the video pauses for the student
//   }]
// }
import { cleanCourseWords } from './pronounce.mjs';
import { CARDS, itemIds } from './cards.mjs';

export const POSES = ['point', 'rest', 'wave'];
// How much feeling Soomy puts in, [exaggeration, cfg]. Kept in a very narrow band on purpose: wide swings in either number change the pace, the pitch and the
// brightness, so the same voice sounds like different people from line to line. cfg is the same for every mood (it also sets the pace).
export const MOODS = { warm: [0.5, 0.4], excited: [0.56, 0.4], worried: [0.5, 0.4], calm: [0.46, 0.4], curious: [0.5, 0.4], delighted: [0.56, 0.4] };
export const LILY_FACES = ['smile', 'smileBig', 'concerned', 'awe', 'explaining', 'calm', 'cute', 'driven', 'fear', 'serious', 'cheeky'];
export const LIMITS = { scenes: 24, narration: 900, indoo: 90, cues: 14, lily: 220, term: 40, meaning: 140, hint: 200, question: 200, option: 80, explanation: 260 };

const has = (text, phrase) => String(text).toLowerCase().includes(String(phrase).toLowerCase());
const LETTER = 'ABC';
export const FOCUS = ['screen', 'soomy', 'indoo'];   // what the camera looks at: the big screen (zoom in), or Soomy / Indoo (zoom out to the room)

/** The course's asking character when it is not the default Lily: { name, role, look } (look is one of the Open Peeps looks in lily.mjs). */
const askerOf = (a) => (a && typeof a === 'object' && String(a.name || '').trim() ? { name: String(a.name).trim().slice(0, 40), role: String(a.role || 'CLM analyst').trim().slice(0, 60), look: LOOK_NAMES.includes(a.look) ? a.look : 'lily' } : null);
export function validateScript(input) {
  const errors = [];
  const err = (where, msg) => errors.push(`${where}: ${msg}`);
  const s = input && typeof input === 'object' ? input : {};
  if (!Array.isArray(s.scenes) || s.scenes.length < 1) return { ok: false, errors: ['The script needs at least one scene.'] };
  if (s.scenes.length > LIMITS.scenes) err('script', `use at most ${LIMITS.scenes} scenes`);
  const ids = new Set();
  const scenes = s.scenes.map((raw, i) => {
    const w = `scene ${i + 1}${raw?.id ? ` (${raw.id})` : ''}`;
    const q = raw?.quiz || null;
    const focus = FOCUS.includes(raw?.focus) ? raw.focus : 'screen';
    if (raw?.focus != null && !FOCUS.includes(raw.focus)) err(w, `focus must be one of ${FOCUS.join(', ')}`);
    const sc = { id: String(raw?.id || `s${i + 1}`), focus, title: raw?.title ? String(raw.title).slice(0, 120) : '', camera: raw?.camera || (i === 0 ? 'room>teach' : focus === 'screen' ? 'teach' : 'room'), narration: String(raw?.narration || '').trim(), mood: raw?.mood || 'warm',
      card: raw?.card || null, soomy: { pose: raw?.soomy?.pose || 'rest' }, indoo: raw?.indoo || null, lily: raw?.lily || null, cues: Array.isArray(raw?.cues) ? raw.cues : [], pause: Number.isFinite(raw?.pause) ? raw.pause : 0.5,
      terms: Array.isArray(raw?.terms) ? raw.terms.slice(0, 3).map(t => ({ term: String(t?.term || '').slice(0, LIMITS.term).trim(), meaning: String(t?.meaning || '').slice(0, LIMITS.meaning).trim() })).filter(t => t.term && t.meaning) : [],
      hint: raw?.hint ? String(raw.hint).slice(0, LIMITS.hint) : '', quiz: null,
      image: raw?.image?.prompt ? { prompt: String(raw.image.prompt).trim().slice(0, 240), alt: String(raw.image.alt || '').trim().slice(0, 90) } : null };
    if (ids.has(sc.id)) err(w, 'two scenes share the same id'); ids.add(sc.id);

    if (q) { // a question scene: Soomy reads the question, the video waits, then he gives the answer
      const options = Array.isArray(q.options) ? q.options.map(o => String(o || '').trim()) : [];
      if (!q.question || String(q.question).length > LIMITS.question) err(w, `the question needs text of at most ${LIMITS.question} characters`);
      if (options.length !== 3 || options.some(o => !o || o.length > LIMITS.option)) err(w, `a question needs exactly 3 options, each at most ${LIMITS.option} characters`);
      if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer > 2) err(w, 'the answer must be 0, 1 or 2 (the position of the right option)');
      if (!q.explanation || String(q.explanation).length > LIMITS.explanation) err(w, `the explanation needs text of at most ${LIMITS.explanation} characters`);
      if (i === 0) err(w, 'the first scene cannot be a question');
      const question = String(q.question || '').trim(), explanation = String(q.explanation || '').trim();
      // The video itself says only "Quiz time" and then holds still. The question, the options and the answer live in the data (checkpoints) and the player draws them,
      // so they can be edited later without making the video again, and what plays after the hold is the same whatever the student answers.
      sc.quiz = { question, options, answer: q.answer, explanation, answerNarration: '' };
      sc.card = { type: 'quiz', data: {} };
      sc.narration = s.courseRules?.noExclamation ? 'Quiz time.' : 'Quiz time!';     // a course that forbids exclamation marks has its own quiz line (course-rules.mjs)
      sc.focus = 'screen';
      sc.camera = 'teach';
    }
    if (!sc.narration) err(w, 'has no narration, so there is nothing for Soomy to say');
    if (sc.narration.length > LIMITS.narration) err(w, `narration is longer than ${LIMITS.narration} characters; split it into two scenes`);
    if (!['room', 'teach', 'room>teach'].includes(sc.camera)) err(w, 'camera must be "room", "teach" or "room>teach" (starts in the room, then zooms in)');
    if (!MOODS[sc.mood]) err(w, `mood must be one of ${Object.keys(MOODS).join(', ')}`);
    if (!POSES.includes(sc.soomy.pose)) err(w, `soomy pose must be one of ${POSES.join(', ')}`);
    if (sc.card && sc.card.type !== 'quiz') {
      if (!CARDS[sc.card.type]) err(w, `unknown card type "${sc.card.type}" (use ${Object.keys(CARDS).filter(k => k !== 'quiz' && k !== 'idle').join(', ')})`);
      else if (!sc.card.data || typeof sc.card.data !== 'object') err(w, 'the card has no data');
    } else if (!sc.card && sc.camera !== 'room') err(w, 'a scene that zooms in needs a card to show');
    const valid = sc.card && CARDS[sc.card.type] ? new Set(itemIds(sc.card)) : new Set();
    if (sc.cues.length > LIMITS.cues) err(w, `use at most ${LIMITS.cues} cues`);
    sc.cues.forEach((c, k) => {
      const cw = `${w}, cue ${k + 1}`;
      if (!c.at || !has(sc.narration, c.at)) err(cw, `the phrase "${c.at ?? ''}" is not in the narration, so it cannot trigger anything`);
      const target = c.item ?? c.focus;
      if (!target) err(cw, 'needs "item" (something to reveal) or "focus" (something to highlight)');
      else if (valid.size && !valid.has(target)) err(cw, `"${target}" is not part of this card (it has: ${[...valid].join(', ')})`);
    });
    if (sc.indoo) {
      if (!sc.indoo.say || sc.indoo.say.length > LIMITS.indoo) err(w, `Indoo needs a line of at most ${LIMITS.indoo} characters`);
      if (sc.indoo.at && !has(sc.narration, sc.indoo.at)) err(w, `Indoo's cue phrase "${sc.indoo.at}" is not in the narration`);
    }
    if (sc.lily?.face && !LILY_FACES.includes(sc.lily.face)) err(w, `Lily's face must be one of ${LILY_FACES.join(', ')}`);
    if (sc.lily?.say) {
      // The one fixed rule of the show: Soomy explains everything; Lily only ever asks, and only in a scene that shows her face while she speaks.
      if (sc.card?.type !== 'story') err(w, `Lily can only speak in a "story" scene, where her face is on screen (this scene shows a ${sc.card?.type || 'quiz'} card)`);
      if (sc.lily.say.length > LIMITS.lily) err(w, `Lily's spoken line is too long (at most ${LIMITS.lily} characters)`);
      if (sc.lily.before && !has(sc.narration, sc.lily.before)) err(w, `Lily's "before" phrase "${sc.lily.before}" is not in the narration`);
    }
    return sc;
  });
  if (errors.length) return { ok: false, errors };
  const pronounce = cleanCourseWords(s.pronounce);    // X1: the course's pronunciation list, kept for the voice step
  return { ok: true, script: { title: String(s.title || 'Lesson video'), unit: String(s.unit || ''), ...(s.prev ? { prev: String(s.prev).slice(0, 80) } : {}), ...(s.next ? { next: String(s.next).slice(0, 80) } : {}), ...(s.courseRules?.noExclamation ? { courseRules: { noExclamation: true } } : {}), ...(askerOf(s.asker) ? { asker: askerOf(s.asker) } : {}), ...(pronounce.length ? { pronounce } : {}), ...(s.opening === false ? { opening: false } : {}), scenes } };   // opening:false (no welcome screen, see timeline.mjs) survives the plan step
}

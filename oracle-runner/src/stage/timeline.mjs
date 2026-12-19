// Turns a validated script plus the recorded voices into one timeline: when each scene starts, when the camera moves, when each item appears
// (at the very word that triggers it), when Lily and Indoo speak, and the captions and chapters. Everything the renderer needs is in the result.
import { itemIds } from './cards.mjs';
import { splitSentences } from './text.mjs';
import { OPENING } from './opening.mjs';

export const ZOOM = 2.0;       // seconds the camera takes to move between the room and the close teaching layout
export const SENT_GAP = 0.36;  // silence between sentences: time to take each one in
export const TAIL = 0.6;       // quiet moment after the last word of a scene
export const THINK = 4.0;      // seconds the video waits for a student to think about a question

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// words of a caption, split into parts that fit on one line
const parts = (text, max = 80) => {
  const out = []; let cur = '';
  for (const w of text.split(/\s+/)) { if (cur && (cur + ' ' + w).length > max) { out.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; }
  if (cur) out.push(cur);
  return out;
};

// The name of each part of the lesson, as students see it on the board and in the player's chapter list: always a real title, never a scene id,
// and never the same name twice. A scene without a title of its own is named from what it shows (a key term, Lily's question, a quick check).
const GENERIC = new Set(['quiz', 'story', 'talk']);
const looksLikeId = (t, sc) => !t || t === sc.id || /^s\d+[-_]/i.test(t) || /^[a-z0-9]+([-_][a-z0-9]+)+$/.test(t);
const sentenceOf = (s) => String(s || '').split(/(?<=[.?])\s+/)[0].trim();
export function partTitles(scenes) {
  const parts = (scenes || []).map((sc, i) => {
    const d = sc.card?.data || {}, type = sc.card?.type;
    if (sc.title && !looksLikeId(sc.title, sc)) return { title: String(sc.title), topic: String(sc.title) };
    if (type === 'hook') { const t = [d.title1, d.title2].filter(Boolean).join(' ') || 'Welcome'; return { title: t, topic: t }; }
    if (type === 'define' && d.term) return { title: `Key term: ${d.term}`, topic: String(d.term) };
    if (type === 'story') { const q = sentenceOf(d.line || sc.lily?.say); return { title: q ? `Lily asks: ${q}` : 'Lily asks a question', kind: 'story' }; }
    if (type === 'quiz') return { title: 'Quick check', kind: 'quiz' };
    if (type === 'anatomy') { const t = d.heading ? `Inside the ${d.heading}` : 'Inside the document'; return { title: t, topic: t }; }
    if (d.title) return { title: String(d.title), topic: String(d.title) };
    // Soomy talking to the student, with no card: a question to the student is their turn, anything else ties the ideas together
    const asks = /\?/.test(String(sc.narration || '')) && /\byou(r)?\b/i.test(String(sc.narration || ''));
    return { title: i === scenes.length - 1 ? 'Wrapping up' : asks ? 'Your turn' : 'Putting it together', kind: 'talk' };
  });
  const topicBefore = (i) => { for (let j = i - 1; j >= 0; j--) if (parts[j].topic) return parts[j].topic; return ''; };
  const count = (t) => parts.filter(p => p.title === t).length;
  const named = parts.map((p, i) => (count(p.title) > 1 && GENERIC.has(p.kind) && topicBefore(i) ? `${p.title}: ${topicBefore(i)}` : p.title));
  // anything still repeated gets its place in the lesson
  return named.map((t, i) => (named.filter(x => x === t).length > 1 ? `${t} (part ${named.slice(0, i + 1).filter(x => x === t).length})` : t));
}

export function buildTimeline(script, voice, { fps = 24 } = {}) {
  const titles = partTitles(script.scenes);
  const opening = script.opening === false ? 0 : OPENING;   // the welcome screen before the classroom (see opening.mjs)
  let cursor = opening, cur = 0;                     // cur = camera state now (0 room, 1 teach)
  const cam = [];                              // pairs of keyframes: (start of a move, end of a move)
  const goTo = (t, target) => { cam.push({ t, u: cur }, { t: t + ZOOM, u: target }); cur = target; };
  const scenes = [], captions = [], chapters = [], audio = [], checkpoints = [];

  script.scenes.forEach((sc, i) => {
    const vs = voice.scenes[sc.id]?.sentences, lily = voice.scenes[sc.id]?.lily || null;
    if (!vs?.length) throw new Error(`No voice for scene "${sc.id}"`);
    const sents = splitSentences(sc.narration);
    const va = voice.scenes[sc.id]?.answer || [];
    if (sents.length !== vs.length) throw new Error(`Scene "${sc.id}": the voice has ${vs.length} sentences but the text has ${sents.length}`);
    // where Lily's spoken line goes: just before the sentence that contains her "before" phrase (or at the very start)
    let j0 = -1;
    if (lily) {
      const idx = sc.lily?.before ? sc.narration.toLowerCase().indexOf(String(sc.lily.before).toLowerCase()) : 0;
      j0 = Math.max(0, sents.findIndex(s => idx >= s.start && idx < s.end + 1));
    }
    const voiceDur = vs.reduce((n, s) => n + s.dur, 0) + SENT_GAP * (vs.length - 1) + (lily ? lily.dur + SENT_GAP : 0)
      + (sc.quiz ? THINK + SENT_GAP : 0);
    const start = cursor;
    let changes = false;
    if (sc.camera === 'room') { if (cur !== 0) { goTo(start, 0); changes = true; } }
    else if (sc.camera === 'teach') { if (cur !== 1) { goTo(start, 1); changes = true; } }
    else { // room>teach: begin in the room, look around for a moment, then zoom in
      if (cur !== 0) { goTo(start, 0); changes = true; }
      goTo(start + (i === 0 ? 0.9 : 0) + clamp(voiceDur * 0.22, 1.6, 3.2), 1);
    }
    const narrStart = start + (i === 0 ? 0.9 : changes ? 0.8 : 0.3);
    const sentStart = [];
    let t = narrStart, lilySay = null;
    vs.forEach((s, j) => {
      if (lily && j === j0) { lilySay = { t0: t, t1: t + lily.dur, text: lily.text, silent: !!lily.silent || lily.reader === 'soomy', reader: lily.reader || 'lily' }; if (lily.file) audio.push({ file: lily.file, start: t, dur: lily.dur, who: lily.reader === 'soomy' ? 'soomy' : 'lily' }); t += lily.dur + SENT_GAP; }
      sentStart.push(t); audio.push({ file: s.file, start: t, dur: s.dur, who: 'soomy' }); t += s.dur + SENT_GAP;
    });
    // a question scene: Soomy says "Quiz time!", then the video holds still for THINK seconds. The player pauses here and draws the question from the checkpoint data.
    let quiz = null;
    const ansStart = [];
    if (sc.quiz) {
      const qEnd = t - SENT_GAP, pauseAt = qEnd + 0.7, revealAt = qEnd + THINK + SENT_GAP;
      t = revealAt;
      quiz = { t0: pauseAt, t1: revealAt };
      checkpoints.push({ sceneId: sc.id, question: sc.quiz.question, options: sc.quiz.options, answer: sc.quiz.answer, explanation: sc.quiz.explanation, pauseAt: +pauseAt.toFixed(2), revealAt: +revealAt.toFixed(2) });
    }
    const phraseTime = (phrase) => {
      const idx = sc.narration.toLowerCase().indexOf(String(phrase).toLowerCase());
      const j = Math.max(0, sents.findIndex(s => idx >= s.start && idx < s.end + 1));
      const s = sents[j], f = clamp((idx - s.start) / Math.max(1, s.end - s.start), 0, 1);
      return sentStart[j] + f * vs[j].dur * 0.94;
    };
    const end = narrStart + voiceDur + TAIL + sc.pause;
    const reveals = {}, focus = [];
    if (lilySay && sc.card?.type === 'story') reveals.bubble = lilySay.t0;     // her question appears as she asks it
    for (const c of sc.cues) {
      const tt = phraseTime(c.at);
      if (c.item) reveals[c.item] = tt;
      if (c.focus) focus.push({ id: c.focus, t: tt });
    }
    if (lilySay && sc.card?.type === 'story') reveals.bubble = lilySay.t0;
    // a card is never shown empty: the first thing on it appears right away, the rest as Soomy gets to them
    if (sc.card && ['steps', 'anatomy', 'define', 'cast', 'timeline', 'story'].includes(sc.card.type)) {      // a story's paper shows its first row at once, not only when Soomy reaches it
      const first = itemIds(sc.card).find(id => id !== 'title' && id !== 'welcome' && id !== 'bubble');
      if (first && reveals[first] !== undefined && reveals[first] > narrStart + 0.5) reveals[first] = narrStart + 0.5;
    }
    focus.sort((a, b) => a.t - b.t);
    let indoo = null;
    if (sc.indoo) { const t0 = sc.indoo.at ? phraseTime(sc.indoo.at) + 0.35 : narrStart + voiceDur * 0.6; indoo = { say: sc.indoo.say, t0, t1: Math.min(t0 + Math.max(3.4, 1.2 + sc.indoo.say.length / 13), end - 0.1) }; }

    // captions: each sentence on screen while it is spoken (Lily's with her name), long ones in two parts
    const addCaption = (text, a0, dur, who) => { const ps = parts(text), total = ps.reduce((n, p) => n + p.length, 0); let a = a0; ps.forEach(p => { const d = dur * (p.length / total); captions.push({ start: +a.toFixed(2), end: +(a + d).toFixed(2), text: p, who }); a += d; }); };
    vs.forEach((s, j) => addCaption(s.text, sentStart[j], s.dur, 'soomy'));
    va.forEach((s, j) => addCaption(s.text, ansStart[j], s.dur, 'soomy'));
    if (lilySay) addCaption(lily.text, lilySay.t0, lily.dur, 'lily');
    captions.sort((a, b) => a.start - b.start);
    const title = titles[i];
    chapters.push({ id: sc.id, title, start: +start.toFixed(2), end: +end.toFixed(2), ...(sc.terms?.length ? { terms: sc.terms } : {}), ...(sc.hint ? { hint: sc.hint } : {}) });
    scenes.push({ id: sc.id, index: i, start, end, narrStart, voiceDur, camera: sc.camera, card: sc.card, mood: sc.mood, soomy: sc.soomy, lily: sc.lily, lilySay, reveals, focus, indoo, quiz });
    cursor = end;
  });

  if (opening && chapters.length) chapters[0].start = 0;     // the first chapter takes in the welcome screen
  const duration = cursor + 0.6;
  return { fps, opening, duration, frames: Math.ceil(duration * fps), unit: script.unit, prev: script.prev || '', next: script.next || '', title: script.title, asker: script.asker || null, total: script.scenes.length, camera: cam, scenes, captions, chapters, checkpoints, audio };
}

// camera state at time t: 0 = the whole room, 1 = the close teaching layout (eased between keyframes)
export function cameraAt(timeline, t) {
  const k = timeline.camera;
  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  let u = 0;
  for (let i = 0; i + 1 < k.length; i += 2) {
    const a = k[i], b = k[i + 1];
    if (t >= b.t) { u = b.u; continue; }
    if (t > a.t) { u = a.u + (b.u - a.u) * ease((t - a.t) / (b.t - a.t)); }
    break;
  }
  return u;
}

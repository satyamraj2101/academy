// Turns a validated script plus the recorded voice into one timeline: when each scene starts, when the camera moves, when each item appears
// (at the very word that triggers it), when Indoo speaks, and the captions and chapters. Everything the renderer needs is in the result.
import { splitSentences } from './text.mjs';

export const ZOOM = 2.0;       // seconds the camera takes to move between the room and the close teaching layout
export const SENT_GAP = 0.22;  // silence between sentences
export const TAIL = 0.45;      // quiet moment after the last word of a scene

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function buildTimeline(script, voice, { fps = 24 } = {}) {
  let cursor = 0, cur = 0;                     // cur = camera state now (0 room, 1 teach)
  const cam = [];                              // pairs of keyframes: (start of a move, end of a move)
  const goTo = (t, target) => { cam.push({ t, u: cur }, { t: t + ZOOM, u: target }); cur = target; };
  const scenes = [], captions = [], chapters = [], audio = [];

  script.scenes.forEach((sc, i) => {
    const vs = voice.scenes[sc.id]?.sentences;
    if (!vs?.length) throw new Error(`No voice for scene "${sc.id}"`);
    const sents = splitSentences(sc.narration);
    if (sents.length !== vs.length) throw new Error(`Scene "${sc.id}": the voice has ${vs.length} sentences but the text has ${sents.length}`);
    const voiceDur = vs.reduce((n, s) => n + s.dur, 0) + SENT_GAP * (vs.length - 1);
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
    let t = narrStart;
    vs.forEach((s, j) => { sentStart.push(t); audio.push({ file: s.file, start: t, dur: s.dur }); t += s.dur + SENT_GAP; });
    const phraseTime = (phrase) => {
      const idx = sc.narration.toLowerCase().indexOf(String(phrase).toLowerCase());
      const j = Math.max(0, sents.findIndex(s => idx >= s.start && idx < s.end + 1));
      const s = sents[j], f = clamp((idx - s.start) / Math.max(1, s.end - s.start), 0, 1);
      return sentStart[j] + f * vs[j].dur * 0.94;
    };
    const end = narrStart + voiceDur + TAIL + sc.pause;
    const reveals = {}, focus = [];
    for (const c of sc.cues) {
      const tt = phraseTime(c.at);
      if (c.item) reveals[c.item] = tt;
      if (c.focus) focus.push({ id: c.focus, t: tt });
    }
    focus.sort((a, b) => a.t - b.t);
    let indoo = null;
    if (sc.indoo) { const t0 = sc.indoo.at ? phraseTime(sc.indoo.at) + 0.35 : narrStart + voiceDur * 0.6; indoo = { say: sc.indoo.say, t0, t1: Math.min(t0 + 3.6, end - 0.1) }; }

    // captions: each sentence on screen while it is spoken, long ones in two parts
    vs.forEach((s, j) => {
      const words = s.text.split(/\s+/), parts = [];
      let curText = '';
      for (const w of words) { if (curText && (curText + ' ' + w).length > 80) { parts.push(curText); curText = w; } else curText = curText ? curText + ' ' + w : w; }
      if (curText) parts.push(curText);
      const total = parts.reduce((n, p) => n + p.length, 0);
      let a = sentStart[j];
      parts.forEach(p => { const d = s.dur * (p.length / total); captions.push({ start: +a.toFixed(2), end: +(a + d).toFixed(2), text: p }); a += d; });
    });
    const title = sc.title || sc.card?.data?.title || [sc.card?.data?.title1, sc.card?.data?.title2].filter(Boolean).join(' ') || sc.id;
    chapters.push({ id: sc.id, title, start: +start.toFixed(2), end: +end.toFixed(2) });
    scenes.push({ id: sc.id, index: i, start, end, narrStart, voiceDur, camera: sc.camera, card: sc.card, mood: sc.mood, soomy: sc.soomy, lily: sc.lily, reveals, focus, indoo });
    cursor = end;
  });

  const duration = cursor + 0.6;
  return { fps, duration, frames: Math.ceil(duration * fps), unit: script.unit, title: script.title, total: script.scenes.length, camera: cam, scenes, captions, chapters, audio };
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

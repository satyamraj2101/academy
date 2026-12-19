// The layout check: draws every scene's card as it looks once everything is on it (and once for each item Soomy can focus on), notes where each
// text, panel, arrow and photo landed, and reports what a student would see as broken. Each problem names its scene and its rule:
//   text-outside-box    a text runs past the panel it sits on (a stamp too small for its words)
//   text-covered        a panel drawn later lies over a text (a sticky note on the definition)
//   text-overlap        two texts overlap
//   safe-area           something is closer than 40 px to the edge of the screen
//   card-cut            a panel runs off the screen
//   behind-character    a text sits where Indoo stands in front of the screen
//   loose-arrow         an arrow does not start at one object and end at another, or ends on a text
//   internal-id         a scene or item id is shown to the student
//   empty-label         a chip, stamp or tab with nothing written on it
//   photo-off-center    a photo's subject is off-centre, too small, or cut by the frame
// The script check (audit.mjs) sends a scene with a problem back to be rewritten; the render writes the report next to the video.
import { renderCard, itemIds, CARDS } from './cards.mjs';
import { collectLayout } from './measure.mjs';

export const SCREEN = { w: 1920, h: 1080 }, SAFE = 40;
// where Indoo stands in front of the screen's lower-right corner (in screen pixels)
export const INDOO_ZONE = { x: 1660, y: 930, w: 260, h: 150 };
const ID_RE = /\b[sS]\d{1,3}[-_][a-z][\w-]*\b/;

const inter = (a, b) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return w > 0 && h > 0 ? { w, h } : null; };
const inside = (a, b, tol = 2) => a.x >= b.x - tol && a.y >= b.y - tol && a.x + a.w <= b.x + b.w + tol && a.y + a.h <= b.y + b.h + tol;
const distTo = (px, py, b) => Math.hypot(Math.max(b.x - px, 0, px - (b.x + b.w)), Math.max(b.y - py, 0, py - (b.y + b.h)));
const short = (s) => `"${String(s).slice(0, 40)}${String(s).length > 40 ? '…' : ''}"`;

/** The rules, applied to one drawn layout. Returns [{ rule, detail }]. ids are the ids that must never be shown. */
export function checkLayout(L, ids = []) {
  const out = [], add = (rule, detail) => { if (!out.some(o => o.rule === rule && o.detail === detail)) out.push({ rule, detail }); };
  // drawing order: texts and boxes carry the order in which they were drawn (z)
  let z = 0; const items = [];
  for (const t of L.texts) items.push({ ...t, type: 'text', z: t.z ?? z++ });
  for (const b of L.boxes) items.push({ ...b, type: 'box', z: b.z ?? z++ });
  const texts = items.filter(i => i.type === 'text' && i.text.trim() && i.w > 0), boxes = items.filter(i => i.type === 'box');
  for (const t of texts) {
    const owner = boxes.filter(b => b.z < t.z && inside(t, b)).sort((a, b) => b.z - a.z)[0];
    for (const b of boxes) {
      const o = inter(t, b);
      if (!o || o.w < 3 || o.h < 3) continue;
      if (b.z > t.z && !inside(t, b, -2)) add('text-covered', `the ${b.kind} drawn over ${short(t.text)}`);
      else if (b.z > t.z) add('text-covered', `the ${b.kind} covers ${short(t.text)}`);
      else if (!inside(t, b) && (!owner || b.z > owner.z)) add('text-outside-box', `${short(t.text)} runs past its ${b.kind} (${Math.round(t.x + t.w - (b.x + b.w))} px)`);
    }
    if (t.x < SAFE || t.y < SAFE || t.x + t.w > SCREEN.w - SAFE || t.y + t.h > SCREEN.h - SAFE) add('safe-area', `${short(t.text)} is within ${SAFE} px of the screen edge`);
    if (inter(t, INDOO_ZONE)) add('behind-character', `${short(t.text)} is where Indoo stands`);
    if (ID_RE.test(t.text) || ids.includes(t.text.trim())) add('internal-id', `${short(t.text)} is an id, not a title`);
  }
  for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
    const a = texts[i], b = texts[j], o = inter(a, b);
    if (o && o.w > 6 && o.h > Math.min(a.h, b.h) * 0.3) add('text-overlap', `${short(a.text)} overlaps ${short(b.text)}`);
  }
  for (const b of boxes) {
    if (b.x < 0 || b.y < 0 || b.x + b.w > SCREEN.w || b.y + b.h > SCREEN.h) add('card-cut', `the ${b.kind} runs off the screen`);
    else if (b.x < SAFE || b.y < SAFE || b.x + b.w > SCREEN.w - SAFE || b.y + b.h > SCREEN.h - SAFE) add('safe-area', `the ${b.kind} is within ${SAFE} px of the screen edge`);
    if (['chip', 'stamp', 'tab'].includes(b.kind) && !texts.some(t => inside(t, b, 4))) add('empty-label', `a ${b.kind} with nothing written on it`);
  }
  for (const a of L.arrows) {
    const near = (x, y) => boxes.filter(b => distTo(x, y, b) <= 40).sort((p, q) => distTo(x, y, p) - distTo(x, y, q))[0];
    const s = near(a.x0, a.y0), e = near(a.x1, a.y1);
    if (!s || !e) add('loose-arrow', `an arrow ${!s ? 'starts' : 'ends'} at nothing`);
    else if (s === e) add('loose-arrow', 'an arrow starts and ends at the same object');
    const onText = texts.find(t => a.x1 > t.x - 4 && a.x1 < t.x + t.w + 4 && a.y1 > t.y - 4 && a.y1 < t.y + t.h + 4);
    if (onText) add('loose-arrow', `an arrow ends on the text ${short(onText.text)}`);
  }
  for (const p of L.photos) {
    const { win: W, subject: S } = p, dx = (S.x + S.w / 2) - (W.x + W.w / 2), dy = (S.y + S.h / 2) - (W.y + W.h / 2);
    const fill = Math.max(S.w / W.w, S.h / W.h);
    if (Math.abs(dx) > W.w * 0.1 || Math.abs(dy) > W.h * 0.1) add('photo-off-center', `the photo's subject is ${Math.round(Math.hypot(dx, dy))} px from the middle of its frame`);
    if (S.x < W.x - 2 || S.y < W.y - 2 || S.x + S.w > W.x + W.w + 2 || S.y + S.h > W.y + W.h + 2) add('photo-off-center', 'the photo\'s subject is cut by its frame');
    if (fill < 0.4) add('photo-off-center', `the photo's subject fills only ${Math.round(fill * 100)}% of its frame`);
  }
  return out;
}

/** One scene's problems, as [{ rule, detail }]. extra goes into the card state (sprites for the cast's photos). */
export function layoutOfScene(sc, { ids = [], extra = {} } = {}) {
  const card = sc?.card;
  if (!card || !CARDS[card.type] || card.type === 'idle' || card.type === 'quiz') return [];
  const focusIds = [null, ...itemIds(card)];
  const out = [];
  for (const focus of focusIds) {
    const st = { r: () => 1, focus, t: 40, t0: 0, unit: '', step: 1, total: 1, quiz: { think: 0 }, lilyFace: 'smile', pill: '', ...extra };
    let L;
    try { L = collectLayout(() => renderCard(card, st)); } catch (e) { out.push({ rule: 'draw-error', detail: e.message }); break; }
    for (const p of checkLayout(L, ids)) if (!out.some(o => o.rule === p.rule && o.detail === p.detail)) out.push(p);
  }
  return out;
}

/** Every scene of a script or timeline: [{ scene, index, rule, detail }]. */
export function layoutReport(scenes, opts = {}) {
  const ids = (scenes || []).flatMap(s => [s.id, ...(s.card ? itemIds(s.card) : [])]).filter(Boolean);
  return (scenes || []).flatMap((s, i) => layoutOfScene(s, { ...opts, ids }).map(p => ({ scene: s.id, index: i, ...p })));
}

/** A report line a person can read: which scene and which rule. */
export const formatLayout = (p) => `scene ${p.index + 1} (${p.scene}): [${p.rule}] ${p.detail}`;

// what the writer is told, per rule: the engine places everything, so what a script can change is the length of its words (or a missing title)
const FIX = {
  'text-outside-box': 'shorten that text', 'text-covered': 'shorten the texts on this card', 'text-overlap': 'shorten one of the two texts',
  'safe-area': 'shorten that text', 'card-cut': 'use fewer or shorter items on this card', 'behind-character': 'shorten that text',
  'loose-arrow': 'use the card as specified', 'internal-id': 'write a real title for the student, never an id', 'empty-label': 'give every label its words',
  'photo-off-center': 'describe a picture with one clear subject in the middle', 'draw-error': 'use the card as specified',
};
export const layoutAdvice = (p) => `the screen breaks a layout rule (${p.rule}): ${p.detail}; ${FIX[p.rule] || 'fix it'}`;

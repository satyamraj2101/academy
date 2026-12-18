// Lesson cards for the big screen, as templates. A script gives each card its data; the engine fills the template and reveals parts on cue.
//   renderCard(card, st) -> SVG content for one 1920x1080 screen
//   st.r(id)   progress 0..1 of an item's appearance (items without their own cue appear with the card)
//   st.focus   id of the item being talked about right now (highlighted)
// Every card follows one look: a heading with a small label that says what kind of screen it is, glass panels, one accent colour per idea,
// numbered badges, and the item being talked about lifted and lit while the others step back, so the student always knows where to look.
import { C, COLOR, T, R, glass, fx, ICONS, frame, esc, heading, bulb, tick, flagIcon } from './theme.mjs';
import { lilyInner } from './lily.mjs';
import { lockup } from '../video/brand.mjs';
import { fitLine, fitParagraph, collectOverflows, textWidth } from './measure.mjs';
import { S, sheet, greek, signature, contractPage, P, pageH, SERIF } from './paper.mjs';
import { prop, propFor, ICON_PROP, PROP_DEFS } from './props.mjs';

// text that is made to fit its box: it shrinks a little, and if it still does not fit the overflow is reported (see overflowsOfScene)
const TF = (x, y, s, size, o = {}) => { const f = fitLine(s, size, o.w ?? 400, o.maxW, o.min ?? 0.78); return T(x, y, f.text, f.size, o); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pad2 = (n) => String(n).padStart(2, '0');
// an icon drawn smaller, for badges
const icon = (name, cx, cy, k = 0.62) => `<g transform="translate(${cx} ${cy}) scale(${k}) translate(${-cx} ${-cy})">${(ICONS[name] || ICONS.doc)(cx, cy)}</g>`;

const hook = (d, st) => {
  // a contract page, tilted a little on the desk: serif title, a rule, faint ordinary wording with two highlighter marks, a signature
  const g = greek(1090, 352, 480, 12, 19, { op: 0.55 });
  const paper = `<g transform="rotate(-5 1330 560)">${sheet(1050, 180, 560, pageH(560))}
    ${S(1330, 262, String(d.paper?.heading || 'Service Agreement').toUpperCase(), 30, { w: 600, anchor: 'middle', ls: 2 })}
    <line x1="1090" y1="288" x2="1570" y2="288" stroke="${P.rule}" stroke-width="2"/><line x1="1090" y1="293" x2="1570" y2="293" stroke="${P.rule}" stroke-width="1"/>
    ${R(1080, 388, 500, 56, 5, C.amber, 'fill-opacity="0.38"')}${R(1080, 520, 500, 30, 5, C.sky, 'fill-opacity="0.35"')}${g.svg}
    ${signature(1096, 842, 150)}<line x1="1090" y1="858" x2="1300" y2="858" stroke="${P.ink}" stroke-width="1.5"/>
    <circle cx="1528" cy="838" r="40" fill="${C.sky}" stroke="#FFFFFF" stroke-width="5"/><path d="M1509 838 l13 14 l24 -29" fill="none" stroke="#FFFFFF" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></g>
    ${prop('pen', 1690, 760 + 8 * Math.sin((d.t || 0) * 1.5), 200, { tilt: 10 })}${prop('calendar', 1700, 270 + 8 * Math.sin((d.t || 0) * 1.3 + 1), 170, { tilt: 8 })}${prop('cap', 1020, 210 + 8 * Math.sin((d.t || 0) * 1.4 + 2), 150, { tilt: -10 })}`;
  const chip = d.chip ? `<g transform="translate(-70 0) rotate(3 1010 840)" filter="url(#shadow)">${R(830, 760, 440, 160, 30, '#FFFFFF', 'stroke="#1460C8" stroke-opacity="0.5" stroke-width="2"')}
    ${TF(866, 806, d.chip.label, 22, { w: 600, fill: C.sky, maxW: 380 })}${TF(866, 856, d.chip.title, 46, { w: 700, maxW: 380 })}${TF(866, 896, d.chip.line, 28, { fill: C.soft, maxW: 380 })}</g>` : '';
  // a picture of the idea, in a white photo frame, in place of the paper
  // the picture is square (as the image model makes it), so it is shown whole in a square frame: nothing important is cropped away
  const photo = d.imageUri ? `${prop('cap', 1020, 210 + 8 * Math.sin((d.t || 0) * 1.4 + 2), 150, { tilt: -10 })}${prop('pen', 1700, 860 + 8 * Math.sin((d.t || 0) * 1.5), 170, { tilt: 10 })}<g transform="rotate(-3 1340 540)" filter="url(#shadow)">${R(1030, 230, 620, 620, 28, '#FFFFFF', `stroke="${C.line}" stroke-width="2"`)}<clipPath id="phclip"><rect x="1050" y="250" width="580" height="580" rx="18"/></clipPath><image href="${d.imageUri}" x="1050" y="250" width="580" height="580" preserveAspectRatio="xMidYMid slice" clip-path="url(#phclip)"/></g>` : '';
  // the welcome: the SpotCLM logo, large, and who is speaking
  // (the welcome itself is the video's own opening screen; here Soomy only says who he is)
  const welcome = `${R(96, 270, 8, 44, 4, C.sky)}${T(124, 304, "Hello, I'm Soomy, your instructor", 34, { w: 600, fill: C.soft })}`;
  const learn = (d.learn || []).slice(0, 3);
  // the lesson's agenda: numbered, so the student can follow "first, then, finally"
  const learnSvg = learn.length ? T(100, 744, 'IN THIS LESSON', 24, { w: 700, fill: C.sky, ls: 4 }) + `<line x1="372" y1="736" x2="940" y2="736" stroke="${C.sky}" stroke-opacity="0.25" stroke-width="2"/>`
    + learn.map((t, i) => fx(st.r('l' + (i + 1)),
      `<circle cx="120" cy="${794 + i * 58}" r="19" fill="url(#active)" stroke="${C.sky}" stroke-width="2"/>${T(120, 802 + i * 58, String(i + 1), 21, { w: 800, anchor: 'middle' })}${TF(156, 806 + i * 58, t, 38, { w: 600, maxW: 860 })}`, { dx: -20 })).join('') : '';
  return frame(`${DESK(130, 880)}
  <circle cx="1330" cy="560" r="400" fill="none" stroke="${C.sky}" stroke-opacity="0.22" stroke-width="2" stroke-dasharray="6 14"/>
  <circle cx="1330" cy="560" r="320" fill="none" stroke="${C.sky}" stroke-opacity="0.12" stroke-width="2"/>
  ${fx(st.r('welcome'), welcome, { dy: -16 })}
  ${fx(st.r('title'), TF(96, 470, d.title1, 118, { w: 800, maxW: 940 }) + TF(96, 590, d.title2, 140, { w: 800, fill: C.sky, maxW: 940 }) + (d.subtitle ? TF(100, 668, d.subtitle, learn.length ? 38 : 46, { fill: C.soft, maxW: 900 }) : ''), { dy: 30 })}
  ${learnSvg}
  ${fx(st.r('paper'), d.imageUri ? photo : paper, { dx: 60, dy: 20 })}${fx(st.r('chip'), chip, { dy: 30 })}`, d);
};

// A process as a connected flow: numbered panels joined by arrows, a rail under them that fills as Soomy moves along, and a detail strip for the
// step being explained. Steps already explained get a green tick; steps still to come step back, so the eye stays on the current one.
// The desk every lesson screen sits on: a soft grey-blue mat with a fine grain, seen from above, so content lies on it like real paper.
const DESK = (y = 130, h = 880) => `<rect x="40" y="${y}" width="1840" height="${h}" rx="28" fill="url(#dkMat)"/><rect x="40" y="${y}" width="1840" height="${h}" rx="28" fill="url(#dkGrain)" opacity="0.5"/>`;
// a small paper card: white, a hairline edge and a soft shadow
const card = (x, y, w, h, extra = '') => `<g filter="url(#shadow)">${R(x, y, w, h, 6, '#FFFFFF', `stroke="${P.edge}" stroke-width="1.5" ${extra}`)}</g>`;
// a tab on top of a card, like an index card in a legal binder
const tab = (x, y, w, col, label) => `${R(x, y - 40, w, 52, 10, col)}${T(x + w / 2, y - 6, label, 20, { w: 800, fill: '#FFFFFF', anchor: 'middle', ls: 3 })}`;
// a hand-drawn ink arrow from (x0,y0) to (x1,y1)
const inkArrow = (x0, y0, x1, y1, col = '#1460C8') => { const mx = (x0 + x1) / 2, my = Math.min(y0, y1) - 40, a = Math.atan2(y1 - my, x1 - mx), L = 18;
  return `<path d="M${x0} ${y0} Q ${mx} ${my} ${x1} ${y1}" fill="none" stroke="${col}" stroke-width="4" stroke-linecap="round"/><path d="M${x1} ${y1} l${(-L * Math.cos(a - 0.45)).toFixed(1)} ${(-L * Math.sin(a - 0.45)).toFixed(1)} M${x1} ${y1} l${(-L * Math.cos(a + 0.45)).toFixed(1)} ${(-L * Math.sin(a + 0.45)).toFixed(1)}" fill="none" stroke="${col}" stroke-width="4" stroke-linecap="round"/>`; };

const RECAP = /remember|recap|summary|summing up|key points|takeaway|in short/i;
const steps = (d, st) => {
  const panels = d.panels || [], n = Math.max(1, panels.length), recap = RECAP.test(String(d.title || ''));
  const focusId = st.focus && st.r(st.focus) > 0.2 ? st.focus : null;     // the detail strip waits for its card
  const fi = panels.findIndex(p => p.id === focusId);
  const gap = 40, pw = (1728 - (n - 1) * gap) / n, X = (i) => 96 + i * (pw + gap), CX = (i) => X(i) + pw / 2;
  const word = recap ? 'POINT' : 'STEP';
  const TABC = ['#1460C8', '#047857', '#B45309', '#7C3AED', '#BE123C', '#0E7490'];
  const cards = panels.map((p, i) => {
    const x = X(i), on = i === fi, done = fi >= 0 && i < fi, later = fi >= 0 && i > fi, y = on ? 300 : 318, col = recap ? C.sky : TABC[i % TABC.length];
    const rot = on ? 0 : [-1.6, 1.2, -0.8, 1.5, -1.2][i % 5], cx = x + pw / 2;
    const corner = done ? tick(x + pw - 40, y + 46, 17) : '';
    return fx(st.r(p.id), `<g transform="rotate(${rot} ${cx} ${y + 160})"${later ? ' opacity="0.7"' : ''}>
      ${tab(x + 24, y, Math.min(180, pw - 48), col, `${word} ${i + 1}`)}
      ${card(x, y, pw, 300)}${on ? R(x, y, pw, 300, 6, 'none', `stroke="${col}" stroke-width="3"`) : ''}${R(x, y, pw, 8, 4, col, `fill-opacity="${on ? 1 : 0.55}"`)}
      ${[0, 1, 2, 3].map(k => `<line x1="${x + 24}" y1="${y + 186 + k * 38}" x2="${x + pw - 24}" y2="${y + 186 + k * 38}" stroke="#93C5FD" stroke-opacity="0.35" stroke-width="1.5"/>`).join('')}
      ${prop(ICON_PROP[p.icon] || propFor(p.name, 'checklist'), x + pw - 80, y + 86 + (on ? 4 * Math.sin((d.t || 0) * 2.4) : 0), 110, { t: d.t || 0 })}
      ${corner}${TF(x + 32, y + 112, p.name, p.name.length > 11 ? 42 : 48, { w: 700, maxW: pw - 170 })}
      ${TF(x + 32, y + 178, p.l1 || '', 28, { fill: C.soft, maxW: pw - 64 })}${TF(x + 32, y + 216, p.l2 || '', 28, { fill: C.soft, maxW: pw - 64 })}
      </g>`, { dy: 26 });
  }).join('');
  // a hand-drawn ink arrow over each gap, once the step after it is on screen (a recap is a list, not a sequence, so it has none)
  const arrows = recap ? '' : panels.slice(1).map((p, i) => { const x0 = X(i) + pw - 30, x1 = X(i + 1) + 30;
    return fx(st.r(p.id), inkArrow(x0, 268, x1, 278), { dx: -12, dy: 0 }); }).join('');
  // the rail: a track under the panels, filled up to the step being explained, with a numbered node for each step
  const railY = 680;
  const rail = `<line x1="${CX(0)}" y1="${railY}" x2="${CX(n - 1)}" y2="${railY}" stroke="#0D1F4A" stroke-opacity="0.14" stroke-width="6" stroke-linecap="round"/>`
    + (fi > 0 ? `<line x1="${CX(0)}" y1="${railY}" x2="${CX(fi)}" y2="${railY}" stroke="${C.sky}" stroke-width="6" stroke-linecap="round" filter="url(#glow)"/>` : '');
  const nodes = panels.map((p, i) => {
    const on = i === fi, done = fi >= 0 && i < fi, cx = CX(i);
    const dot = on ? `<circle cx="${cx}" cy="${railY}" r="32" fill="none" stroke="${C.sky}" stroke-opacity="0.35" stroke-width="2"/><circle cx="${cx}" cy="${railY}" r="22" fill="${C.sky}" filter="url(#glow)"/>`
      : done ? `<circle cx="${cx}" cy="${railY}" r="17" fill="${C.sky}"/>` : `<circle cx="${cx}" cy="${railY}" r="17" fill="#FFFFFF" stroke="${C.sky}" stroke-width="3"/>`;
    return fx(st.r(p.id), dot + T(cx, railY + (on ? 8 : 7), String(i + 1), on ? 22 : 19, { w: 800, anchor: 'middle', fill: on || done ? C.onFill : C.sky }), { dy: 0 });
  }).join('');
  const dt = d.details?.[focusId];
  const dcol = recap ? C.sky : TABC[Math.max(0, fi) % TABC.length];
  const detail = dt ? `${card(96, 730, 1728, 256)}${R(96, 730, 10, 256, 4, dcol)}
    <circle cx="176" cy="792" r="30" fill="${dcol}"/>${T(176, 801, pad2(fi + 1), 24, { w: 800, anchor: 'middle', fill: '#FFFFFF' })}
    ${TF(224, 802, dt.label, 26, { w: 700, fill: dcol, maxW: 640 })}${TF(150, 880, dt.h1, 50, { w: 700, maxW: 760 })}${TF(150, 940, dt.h2 || '', 50, { w: 700, maxW: 760 })}
    ${dt.example ? `<g transform="rotate(1.5 1380 860)"><g filter="url(#shadow)"><path d="M950 752 h830 v190 l-30 30 h-800z" fill="#FDE68A"/></g><path d="M1780 942 l-30 30 v-30z" fill="#F5C842"/>`
      + TF(986, 798, dt.example.label, 22, { w: 700, fill: '#92400E', maxW: 760 }) + TF(986, 848, dt.example.l1, 31, { fill: '#3B2A06', maxW: 760 }) + TF(986, 890, dt.example.l2 || '', 31, { fill: '#3B2A06', maxW: 760 })
      + (dt.tip ? bulb(998, 922) + TF(1022, 938, dt.tip, 24, { w: 600, fill: '#92400E', maxW: 730 }) : '') + '</g>' : ''}` : '';
  return frame(`${DESK(130, 880)}
  ${fx(st.r('title'), heading(d.title, { kind: `${panels.length} ${recap ? 'KEY POINTS' : 'STEPS'}` }))}
  ${cards}${arrows}${rail}${nodes}${detail}`, d);
};

// A contract page with a callout per clause: numbered badges that match the clause numbers, and the clause being talked about lit while the others dim.
const anatomy = (d, st) => {
  const blocks = d.blocks || [];
  const pg = contractPage(d, st, { x: 146, y: 168, w: 620 });            // a real contract page; each block is a clause, with a tab on the page edge
  const anyFocus = blocks.some(b => b.id === st.focus);
  const calls = blocks.map((b, i) => {
    const cy = 192 + i * 190, col = COLOR[b.color] || C.sky, a = pg.anchors[b.id] || { x: 786, y: 560 }, mid = a.y, on = st.focus === b.id, dim = anyFocus && !on;
    const no = String(b.no || i + 1), tw = b.chip ? 390 : 670;
    return fx(st.r(b.id), `<g${dim ? ' opacity="0.55"' : ''}${on ? ' filter="url(#shadow)"' : ''}><path d="M${a.x + 10} ${mid} C 900 ${mid}, 900 ${cy + 78}, 1000 ${cy + 78}" fill="none" stroke="${col}" stroke-width="${on ? 4 : 3}" stroke-opacity="0.9"/><circle cx="${a.x + 10}" cy="${mid}" r="7" fill="${col}"/><circle cx="1000" cy="${cy + 78}" r="7" fill="${col}"/>
      ${glass(1010, cy, 814, 156, 30, col, on ? 0.95 : 0.5)}${on ? R(1010, cy, 814, 156, 30, col, 'fill-opacity="0.14"') : ''}
      <circle cx="1070" cy="${cy + 78}" r="30" fill="${col}" fill-opacity="${on ? 1 : 0.2}" stroke="${col}" stroke-width="2"/>${T(1070, cy + 87, no, no.length > 2 ? 19 : 25, { w: 800, anchor: 'middle', fill: on ? C.onFill : C.ink })}
      ${TF(1122, cy + 68, b.title, 44, { w: 700, maxW: tw })}${TF(1122, cy + 110, b.sub, 28, { fill: C.soft, maxW: tw })}
      ${b.chip ? R(1530, cy + 54, 270, 48, 24, col, 'fill-opacity="0.2" stroke-opacity="0.7" stroke-width="2"') + TF(1665, cy + 86, b.chip, 22, { w: 600, anchor: 'middle', maxW: 236 }) : ''}</g>`, { dx: 40, dy: 0 });
  }).join('');
  return frame(`${DESK(130, 880)}${pg.svg}${calls}`, d);
};

/**
 * Puts each timeline marker's label card above or below the track, as the script asks where there is room, and otherwise in the row where it has to
 * move least, so that no two cards overlap. Sets o.row ('above' | 'below') and o.left on each { x, w, m }; returns the list.
 */
export function placeMarkers(ms) {
  const rows = { above: [], below: [] };
  for (const o of [...ms].sort((a, b) => a.x - b.x)) {
    const want = clamp(o.x - o.w / 2, 96, 1824 - o.w);
    const at = (row) => Math.max(want, ...rows[row].map(p => p.left + p.w + 14));      // cards are placed left to right, so only the last one can be in the way
    const pref = o.m.below ? 'below' : 'above', other = pref === 'above' ? 'below' : 'above';
    o.row = at(other) - want < at(pref) - want ? other : pref;
    o.left = Math.min(at(o.row), 1824 - o.w);
    rows[o.row].push(o);
  }
  return ms;
}

// Time along a line: phases as tinted bands, a track with day ticks that fills as Soomy moves forward, each moment as a small label card on a stem
// (placed above or below the track so no two overlap), and the numbers that matter as tiles underneath.
const timeline = (d, st) => {
  const X = (f) => 160 + clamp(Number(f) || 0, 0, 1) * 1600, TY = 540;
  const zones = (d.zones || []).map(z => { const c = COLOR[z.color] || C.sky, x0 = X(z.from), x1 = X(z.to);
    return R(x0 + 3, 350, x1 - x0 - 6, 326, 26, c, 'fill-opacity="0.08"') + R(x0 + 3, TY - 8, x1 - x0 - 6, 16, 8, c, 'fill-opacity="0.32"')
      + TF(x0 + 26, 384, z.label, 23, { w: 700, fill: c, maxW: Math.max(90, x1 - x0 - 52) }); }).join('');
  const ticks = Array.from({ length: 21 }, (_, k) => `<line x1="${X(k / 20)}" y1="${TY + 16}" x2="${X(k / 20)}" y2="${TY + (k % 5 === 0 ? 30 : 23)}" stroke="#0D1F4A" stroke-opacity="${k % 5 === 0 ? 0.35 : 0.2}" stroke-width="2"/>`).join('');
  const ms = (d.markers || []).map(m => {
    const col = COLOR[m.color] || C.sky, lw = textWidth(String(m.label || ''), 26, 700), dw = m.date ? textWidth(String(m.date), 21, 500) : 0;
    return { m, col, x: X(m.x), w: Math.round(Math.min(340, Math.max(lw, dw) + 48 + (m.flag ? 30 : 0))) };
  });
  placeMarkers(ms);
  let fill = 160;
  const marks = ms.map(o => {
    const { m, col, x, w, left } = o, above = o.row === 'above', h = m.date ? 84 : 58, top = above ? TY - 38 - h : TY + 42, r = st.r(m.id);
    fill = Math.max(fill, 160 + (x - 160) * r);
    const tx = left + 24 + (m.flag ? 30 : 0), tw = w - 48 - (m.flag ? 30 : 0);
    // the stem runs straight up (or down) to the card; a card moved aside to make room is reached with a bend
    const edge = above ? top + h : top, ex = clamp(x, left + 22, left + w - 22), knee = above ? edge + 14 : edge - 14, from = above ? TY - 18 : TY + 18;
    const stem = `<path d="M${x} ${from} V${knee} H${ex} V${edge}" fill="none" stroke="${col}" stroke-opacity="0.75" stroke-width="3" stroke-linejoin="round"/>`;
    const box = R(left, top, w, h, 16, m.flag ? col : '#FFFFFF', m.flag ? `fill-opacity="0.12" stroke="${col}" stroke-width="2.5"` : `stroke="${col}" stroke-opacity="0.6" stroke-width="2"`);
    const words = (m.date ? T(tx, top + 32, m.date, 21, { w: 500, fill: C.mute }) : '') + TF(tx, top + (m.date ? 66 : 38), m.label, 26, { w: 700, maxW: tw });
    const lock = m.lock ? `<rect x="${x - 14}" y="${TY - 14}" width="28" height="22" rx="5" fill="#0D1F4A"/><path d="M${x - 8} ${TY - 14} v-7 a8 8 0 0 1 16 0 v7" fill="none" stroke="#0D1F4A" stroke-width="4"/>` : '';
    return fx(r, `${stem}<circle cx="${x}" cy="${TY}" r="24" fill="${col}" fill-opacity="0.18"/><circle cx="${x}" cy="${TY}" r="14" fill="${col}" filter="url(#glow)"/>${lock}${box}${m.flag ? flagIcon(left + 22, top + h / 2 - 10, col) : ''}${words}`, { dy: above ? 12 : -12 });
  }).join('');
  const track = `<line x1="160" y1="${TY}" x2="1760" y2="${TY}" stroke="#0D1F4A" stroke-opacity="0.22" stroke-width="6" stroke-linecap="round"/>`
    + (fill > 166 ? `<line x1="160" y1="${TY}" x2="${fill.toFixed(1)}" y2="${TY}" stroke="${C.sky}" stroke-width="6" stroke-linecap="round" filter="url(#glow)"/>` : '');
  const br = d.bracket ? (() => { const x0 = X(d.bracket.from), x1 = X(d.bracket.to);
    return fx(st.r('bracket'), `<path d="M${x0 + 6} 686 v10 h${x1 - x0 - 12} v-10" fill="none" stroke="${C.amber}" stroke-width="3" stroke-linejoin="round"/>${TF((x0 + x1) / 2, 730, d.bracket.label, 26, { w: 600, fill: C.amber, anchor: 'middle', maxW: Math.max(260, x1 - x0) })}`); })() : '';
  const stats = d.stats || [], n = stats.length || 1, sw = Math.min(560, (1728 - (n - 1) * 24) / n), sx0 = 96 + (1728 - (n * sw + (n - 1) * 24)) / 2;
  const tiles = stats.map((s, i) => {
    const x = sx0 + i * (sw + 24), col = COLOR[s.color] || C.sky, rot = [-1.5, 1.2, -0.8][i % 3];
    // a tear-off desk calendar page: a coloured top band with two binder rings, the big number, its label, and a torn lower edge
    const zz = Array.from({ length: Math.floor(sw / 24) + 1 }, (_, k) => `L${(x + sw - Math.min(sw, k * 24)).toFixed(1)} ${k % 2 ? 990 : 980}`).join(' ');
    return fx(st.r(s.id), `<g transform="rotate(${rot} ${x + sw / 2} 870)"><g filter="url(#shadow)"><path d="M${x} 772 H${x + sw} V980 ${zz} L${x} 980 Z" fill="#FFFFFF"/></g>
      ${R(x, 772, sw, 50, 6, col)}${[0.3, 0.7].map(f => `<circle cx="${x + sw * f}" cy="772" r="11" fill="#E2E8F0" stroke="#94A3B8" stroke-width="3"/>`).join('')}
      ${TF(x + 36, 806, s.label, 24, { w: 700, fill: '#FFFFFF', maxW: sw - 72 })}
      ${TF(x + 36, 920, s.big, n > 3 ? 84 : 100, { w: 800, fill: s.hot ? col : C.ink, maxW: sw - 200 })}${prop(propFor(`${s.label} ${s.big}`, 'calendar'), x + sw - 90, 900, 120, { t: d.t || 0 })}</g>`, { dy: 24 });
  }).join('');
  return frame(`${DESK(130, 880)}${card(96, 330, 1728, 420)}
  ${fx(st.r('title'), heading(d.title, { kind: 'TIMELINE', sub: d.subtitle }))}
  ${zones}${track}${ticks}${marks}${br}${tiles}`, d);
};

// A story is an episode, not a slide: the TV shows Lily at her desk in a real office (window, city, shelves, a lamp), the camera drifts in slowly,
// a "STORY" tag sits in the corner like a broadcast, her name comes in as a lower third, her question appears in a speech bubble, and the
// contract she is reading cuts in as a close-up beside her, its rows lit as Soomy explains them.
const episodeRoom = (tt) => {
  const cloud = (x, y, k) => `<g transform="translate(${x} ${y}) scale(${k})" fill="#FFFFFF" fill-opacity="0.9"><ellipse cx="0" cy="0" rx="60" ry="22"/><ellipse cx="-34" cy="8" rx="34" ry="16"/><ellipse cx="38" cy="8" rx="40" ry="16"/></g>`;
  const towers = [[70, 220, 120], [210, 150, 90], [320, 260, 110], [450, 190, 80], [550, 240, 120], [690, 170, 100]]
    .map(([x, h, w], i) => `<rect x="${x}" y="${470 - h}" width="${w}" height="${h + 10}" fill="${i % 2 ? '#9CC3EC' : '#B7D5F3'}"/>${Array.from({ length: Math.floor(h / 34) }, (_, r) => [0, 1, 2].map(c => `<rect x="${x + 14 + c * (w - 28) / 3}" y="${470 - h + 16 + r * 34}" width="${(w - 28) / 3 - 10}" height="16" fill="#FFFFFF" fill-opacity="0.45"/>`).join('')).join('')}`).join('');
  const drift = (tt * 6) % 900;
  return `
  <rect width="1920" height="1080" fill="url(#epWall)"/>
  <rect x="0" y="0" width="1920" height="16" fill="#0D1F4A" fill-opacity="0.06"/>
  <g transform="translate(980 150)"><rect x="-14" y="-14" width="828" height="528" rx="14" fill="#FFFFFF"/><clipPath id="epWin"><rect width="800" height="500" rx="6"/></clipPath>
    <g clip-path="url(#epWin)"><rect width="800" height="500" fill="url(#epSky)"/>${cloud(120 + drift * 0.6, 90, 1)}${cloud(520 + drift * 0.4 - (drift > 500 ? 900 : 0), 150, 0.7)}${cloud(-200 + drift, 60, 0.8)}${towers}<rect y="470" width="800" height="30" fill="#7FA9D9"/></g>
    <rect x="392" y="0" width="16" height="500" fill="#FFFFFF"/><rect x="0" y="242" width="800" height="14" fill="#FFFFFF"/><path d="M0 0 L240 0 L60 500 L0 500z" fill="#FFFFFF" fill-opacity="0.12"/></g>
  <g transform="translate(180 170)"><rect width="540" height="22" rx="4" fill="#C8A27A"/>${[0, 1, 2, 3, 4, 5, 6].map(i => `<rect x="${24 + i * 46}" y="${-110 + (i % 3) * 10}" width="36" height="${110 - (i % 3) * 10}" rx="4" fill="${['#1460C8', '#F2B134', '#34D399', '#0D1F4A', '#5BC8F5', '#FB7185', '#1246A0'][i]}"/>`).join('')}
    <rect x="380" y="-80" width="120" height="80" rx="6" fill="#FFFFFF" stroke="#DCE4F0" stroke-width="3"/><path d="M398 -20 l26 -30 l20 18 l18 -26 l22 38" fill="none" stroke="#1460C8" stroke-width="5" stroke-linejoin="round"/></g>
  <g transform="translate(180 360)"><rect width="540" height="22" rx="4" fill="#C8A27A"/>${[0, 1, 2, 3].map(i => `<rect x="${30 + i * 70}" y="-96" width="56" height="96" rx="6" fill="${['#1460C8', '#1246A0', '#5BC8F5', '#0D1F4A'][i]}"/><rect x="${44 + i * 70}" y="-70" width="28" height="18" rx="3" fill="#FFFFFF" fill-opacity="0.85"/>`).join('')}
    <circle cx="430" cy="-40" r="40" fill="#FFFFFF" stroke="#DCE4F0" stroke-width="3"/><path d="M430 -40 V-66 M430 -40 l18 10" stroke="#0D1F4A" stroke-width="5" stroke-linecap="round"/></g>
  <g transform="translate(1840 600)"><path d="M-40 0 h80 l-10 90 h-60z" fill="#E8EEF7"/><path d="M0 0 c-10 -60 -60 -90 -90 -100 c40 0 70 30 90 70 c10 -60 40 -100 80 -110 c-30 30 -50 80 -60 140z" fill="#34D399"/><path d="M0 0 c-30 -40 -40 -110 -10 -160 c10 50 20 100 10 160z" fill="#059669"/></g>
  <g transform="translate(860 0)"><line x1="0" y1="0" x2="0" y2="150" stroke="#0D1F4A" stroke-width="4"/><path d="M-60 210 a60 60 0 0 1 120 0z" fill="#0D1F4A"/><ellipse cx="0" cy="212" rx="40" ry="10" fill="#FCD34D"/><path d="M-40 212 L-180 560 L180 560 L40 212z" fill="#FCD34D" fill-opacity="${(0.10 + 0.02 * Math.sin(tt * 2)).toFixed(3)}"/></g>
  <rect x="0" y="790" width="1920" height="290" fill="url(#epFloor)"/>`;
};
const story = (d, st) => {
  const rows = (d.paper?.rows || []).slice(0, 2), tt = st.t || 0, t0 = st.t0 || 0, push = 1 + 0.05 * Math.min(1, Math.max(0, (tt - t0) / 30));
  const sp = st.lilySpeak || 0, la = st.lilyAmp || 0;
  // the camera: a slow push in on Lily and her desk
  const scene = `<g transform="translate(700 620) scale(${push.toFixed(4)}) translate(-700 -620)">${episodeRoom(tt)}
    <g transform="translate(300 318) scale(${(0.62 * (1 + 0.01 * la * sp)).toFixed(4)})">${lilyInner(st.lilyFace || d.lily?.face || 'smile', st.asker?.look)}</g>
    <path d="M120 800 h900 l-30 40 h-840z" fill="#A87C55"/><rect x="120" y="760" width="900" height="44" rx="8" fill="#C8A27A"/><rect x="150" y="804" width="840" height="300" fill="#B48A61"/>
    <g transform="translate(700 622)"><rect x="0" y="0" width="230" height="140" rx="10" fill="#0D1F4A"/><rect x="10" y="10" width="210" height="118" rx="4" fill="#5BC8F5" fill-opacity="0.35"/><path d="M-20 140 h270 l-14 22 h-242z" fill="#94A3B8"/></g>
    ${sheet(300, 700, 300, 70).replace('filter="url(#shadow)"', '')}<rect x="320" y="716" width="140" height="8" rx="4" fill="#0D1F4A" fill-opacity="0.6"/><rect x="320" y="736" width="230" height="6" rx="3" fill="#9FB3D1"/>
    ${prop('pen', 640, 740, 90, { tilt: 40 })}${prop('coins', 1060, 720, 120)}</g>`;
  // her question, in a speech bubble above her, as she asks it
  const fp = fitParagraph(String(d.line || ''), [40, 36, 33, 30], 700, 660, 3), lh = Math.round(fp.size * 1.3), bh = 60 + fp.size + (fp.lines.length - 1) * lh;
  const bubble = fx(st.r('bubble'), `<g filter="url(#shadow)"><rect x="560" y="${190 - bh / 2}" width="740" height="${bh}" rx="36" fill="#FFFFFF"/><path d="M600 ${190 + bh / 2 - 6} l-60 70 l100 -64z" fill="#FFFFFF"/></g>
    ${fp.lines.map((l, i) => T(600, 190 - bh / 2 + 34 + fp.size + i * lh, l, fp.size, { w: 700, fill: C.ink })).join('')}
    ${sp > 0.02 ? `<rect x="560" y="${190 - bh / 2}" width="740" height="${bh}" rx="36" fill="none" stroke="${C.glow}" stroke-width="6" stroke-opacity="${sp.toFixed(2)}"/>` : ''}`, { dy: 16 });
  // the contract, cut in as a close-up on the right: a page with a lit row per point
  let ry = 560;
  const close = rows.map(r => {
    const col = COLOR[r.color] || C.sky, p = fitParagraph(r.text, [30, 28, 26], 400, r.chip ? 450 : 580, 2, SERIF), rlh = Math.round(p.size * 1.35), h = 28 + p.lines.length * rlh;
    const y = ry; ry += h + 22;
    return fx(st.r(r.id), `${R(1190, y, 620, h, 6, col, 'fill-opacity="0.22"')}${R(1190, y, 7, h, 3, col)}${p.lines.map((l, k) => S(1212, y + 12 + p.size + k * rlh, l, p.size)).join('')}
      ${r.chip ? R(1680, y + (h - 38) / 2, 118, 38, 19, col) + T(1739, y + (h - 38) / 2 + 26, r.chip, 19, { w: 700, fill: '#FFFFFF', anchor: 'middle' }) : ''}`, { dx: 24, dy: 0 });
  }).join('');
  const anyRow = rows.some(r => st.r(r.id) > 0.01);
  const cutIn = rows.length ? `<g opacity="${anyRow ? 1 : 0}"><g filter="url(#shadow)">${R(1150, 430, 700, Math.max(260, ry - 430 + 40), 18, '#FFFFFF')}</g>
    ${S(1190, 480, String(d.paper?.heading || 'Service Agreement').toUpperCase(), 26, { w: 600, ls: 2 })}${d.paper?.date ? S(1190, 512, d.paper.date, 20, { i: true, fill: P.soft }) : ''}<line x1="1190" y1="528" x2="1810" y2="528" stroke="${P.rule}" stroke-width="2"/>${close}</g>` : '';
  // broadcast touches: the STORY tag, and Lily's name as a lower third
  const tag = `<g>${R(60, 52, 214, 54, 10, '#0D1F4A', 'fill-opacity="0.88"')}<circle cx="94" cy="79" r="9" fill="#EF4444" fill-opacity="${(0.6 + 0.4 * Math.sin(tt * 4)).toFixed(2)}"/>${T(116, 89, 'STORY', 26, { w: 800, fill: '#FFFFFF', ls: 4 })}</g>`;
  const lt = Math.min(1, Math.max(0, (tt - t0 - 0.6) / 0.5));
  const lower = lt > 0 ? `<g transform="translate(${(-(1 - lt) * 420).toFixed(1)} 0)" opacity="${lt.toFixed(3)}">${R(60, 900, 520, 96, 12, '#FFFFFF', `stroke="${C.line}" stroke-width="2"`)}${R(60, 900, 14, 96, 6, C.sky)}
    ${T(100, 944, st.asker?.name || 'Lily', 36, { w: 800 })}${T(100, 980, st.asker?.role || 'CLM analyst', 24, { w: 500, fill: C.soft })}</g>` : '';
  return `<defs><linearGradient id="epWall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#EEF4FB"/><stop offset="1" stop-color="#DCE8F6"/></linearGradient>
    <linearGradient id="epSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7CC4F2"/><stop offset="1" stop-color="#D9F0FF"/></linearGradient>
    <linearGradient id="epFloor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C9D6E8"/><stop offset="1" stop-color="#AFC0D8"/></linearGradient>
    <radialGradient id="epVig" cx="0.5" cy="0.5" r="0.75"><stop offset="0.6" stop-color="#0D1F4A" stop-opacity="0"/><stop offset="1" stop-color="#0D1F4A" stop-opacity="0.28"/></radialGradient>
    <filter id="shadow" x="-30%" y="-30%" width="160%" height="170%"><feGaussianBlur in="SourceAlpha" stdDeviation="18"/><feOffset dy="14"/><feComponentTransfer><feFuncA type="linear" slope="0.2"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    ${PROP_DEFS}</defs>
    <clipPath id="epClip"><rect width="1920" height="1080"/></clipPath><g clip-path="url(#epClip)">${scene}</g><rect width="1920" height="1080" fill="url(#epVig)"/>${cutIn}${bubble}${tag}${lower}`;
};

// A question scene. The video says only "Quiz time" and waits; the question, the options and the answer are drawn by the player from the lesson's data
// (so they can be edited later without making the video again). Nothing here depends on, or gives away, the answer.
const quiz = (d, st) => {
  const left = 1 - (st.quiz?.think || 0), C0 = 2 * Math.PI * 150;
  const dial = Array.from({ length: 60 }, (_, k) => { const a = (k / 60) * 2 * Math.PI, r0 = k % 5 === 0 ? 176 : 182, r1 = 192;
    return `<line x1="${(960 + r0 * Math.sin(a)).toFixed(1)}" y1="${(470 - r0 * Math.cos(a)).toFixed(1)}" x2="${(960 + r1 * Math.sin(a)).toFixed(1)}" y2="${(470 - r1 * Math.cos(a)).toFixed(1)}" stroke="#0D1F4A" stroke-opacity="${k % 5 === 0 ? 0.4 : 0.18}" stroke-width="3"/>`; }).join('');
  return frame(`${DESK(130, 880)}
  ${fx(st.r('title'), `${R(840, 150, 240, 48, 24, C.amber, 'fill-opacity="0.18" stroke="#F2B134" stroke-opacity="0.8" stroke-width="2"')}${T(960, 182, 'QUICK CHECK', 22, { w: 700, fill: C.amber, anchor: 'middle', ls: 3 })}
    <circle cx="960" cy="470" r="230" fill="${C.sky}" fill-opacity="0.07"/>${dial}
    <circle cx="960" cy="470" r="150" fill="none" stroke="#0D1F4A" stroke-opacity="0.14" stroke-width="14"/>
    <circle cx="960" cy="470" r="150" fill="none" stroke="${C.amber}" stroke-width="14" stroke-linecap="round" stroke-dasharray="${(C0 * Math.max(0.02, left)).toFixed(1)} ${C0.toFixed(1)}" transform="rotate(-90 960 470)" filter="url(#glow)"/>
    ${T(960, 520, '?', 150, { w: 800, fill: C.amber, anchor: 'middle' })}
    ${prop('bulb', 560, 430 + 10 * Math.sin((d.t || 0) * 1.6), 230, { t: d.t || 0, tilt: -8 })}${prop('magnifier', 1370, 400 + 10 * Math.sin((d.t || 0) * 1.4 + 1), 210, { tilt: 8 })}${prop('checklist', 1440, 640 + 8 * Math.sin((d.t || 0) * 1.2 + 2), 150, { tilt: -6 })}
    ${T(960, 800, 'Quiz time', 120, { w: 800, anchor: 'middle' })}
    ${T(960, 884, 'Think about it, then answer on your screen.', 44, { fill: C.soft, anchor: 'middle' })}`, { dy: 20 })}`, d);
};

// A key idea: the term, its plain-words meaning, an example and why it matters. Used whenever Soomy defines something.
// Sized like a slide on a big screen, not a poster: the term is a heading, not a banner, so the meaning and the example carry the screen.
// With a picture, the words take the left column and the picture (square, as the image model makes it) is shown whole on the right with its caption.
const define = (d, st) => {
  const img = d.imageUri, colW = 900, term = String(d.term || ''), big = term.length <= 10 ? 104 : term.length <= 14 ? 88 : 76;
  const chip = R(96, 140, 190, 50, 25, C.amber, 'fill-opacity="0.1" stroke="#B45309" stroke-opacity="0.6" stroke-width="2"') + T(191, 174, 'KEY IDEA', 24, { w: 700, fill: C.amber, anchor: 'middle', ls: 3 });
  const head = TF(96, 196 + big, term, big, { w: 800, fill: C.sky, maxW: colW }) + (d.full ? TF(100, 196 + big + 54, d.full, 36, { w: 600, fill: C.soft, maxW: colW }) : '');
  let y = 196 + big + (d.full ? 92 : 44);
  // the meaning: a quote panel as tall as its words
  const mp = fitParagraph(d.meaning, img ? [40, 36, 33, 30] : [46, 42, 38, 34], 500, colW - 90, 3), mlh = Math.round(mp.size * 1.28);
  const mh = 70 + mp.size + (mp.lines.length - 1) * mlh + 30, my = y;
  const meaning = glass(96, my, colW, mh, 28, C.sky, 0.4) + R(96, my + 26, 6, mh - 52, 3, C.sky)
    + T(136, my + 48, 'IN PLAIN WORDS', 20, { w: 700, fill: C.sky, ls: 3 }) + mp.lines.map((l, i) => T(136, my + 66 + mp.size + i * mlh, l, mp.size, { w: 500 })).join('');
  y += mh + 24;
  const ex = d.example ? [d.example.l1, d.example.l2].filter(Boolean) : [];
  const why = d.why ? fitParagraph(d.why, [32, 30, 28], 500, (img ? colW : 860) - 110, 2) : null;
  // a small card: icon, label, and its lines
  const card = (x, w, label, color, ic, lines, size) => {
    const lh = Math.round(size * 1.3), h = 64 + size + (lines.length - 1) * lh + 28;
    return { h, draw: (yy) => glass(x, yy, w, h, 24, color, 0.35) + R(x, yy + 22, 6, h - 44, 3, color)
      + `<circle cx="${x + 54}" cy="${yy + 40}" r="21" fill="${color}" fill-opacity="0.1" stroke="${color}" stroke-opacity="0.5" stroke-width="2"/>${icon(ic, x + 54, yy + 40, 0.5)}`
      + T(x + 88, yy + 48, label, 20, { w: 700, fill: color, ls: 3 }) + lines.map((l, i) => TF(x + 38, yy + 62 + size + i * lh, l, size, { w: 500, maxW: w - 76 })).join('') };
  };
  let exSvg = '', whySvg = '';
  if (true) {         // stacked under the meaning, in the left column
    const e = ex.length ? card(96, colW, String(d.example.label || 'EXAMPLE').toUpperCase(), C.sky, 'doc', ex, 32) : null;
    if (e) { exSvg = e.draw(y); y += e.h + 20; }
    const w2 = why?.lines.length ? card(96, colW, 'WHY IT MATTERS', C.green, 'target', why.lines, why.size) : null;
    if (w2) { whySvg = w2.draw(y); y += w2.h; }
  } else {            // side by side under the meaning
    const n = (ex.length ? 1 : 0) + (why?.lines.length ? 1 : 0), w = n === 2 ? (1728 - 28) / 2 : 1728;
    const e = ex.length ? card(96, w, String(d.example.label || 'EXAMPLE').toUpperCase(), C.sky, 'doc', ex, 34) : null;
    const w2 = why?.lines.length ? card(n === 2 ? 96 + w + 28 : 96, w, 'WHY IT MATTERS', C.green, 'target', why.lines, why.size) : null;
    const h = Math.max(e?.h || 0, w2?.h || 0);
    if (e) exSvg = e.draw(y); if (w2) whySvg = w2.draw(y);
    y += h;
  }
  // the picture: a white mat, the whole square image, and its caption under it
  const P0 = { x: 1060, y: 150, s: 700 };
  const cap = d.imageAlt ? fitLine(String(d.imageAlt), 24, 500, P0.s, 0.8) : null;
  // no picture: the idea as an illustration, a large object on a lit stage with two smaller ones around it, gently floating
  const tt = d.t || 0, main = propFor(`${term} ${d.meaning || ''}`), near = ['bulb', 'magnifier', 'checklist', 'calendar', 'shield', 'pen'].filter(n => n !== main);
  const side = [near[(term.length) % near.length], near[(term.length + 2) % near.length]];
  const hero = `<g><ellipse cx="1440" cy="560" rx="330" ry="330" fill="#5BC8F5" fill-opacity="0.12"/><ellipse cx="1440" cy="560" rx="250" ry="250" fill="#FFFFFF" fill-opacity="0.7" stroke="#DCE4F0" stroke-width="2"/>
    <circle cx="1440" cy="560" r="300" fill="none" stroke="#1460C8" stroke-opacity="0.18" stroke-width="2" stroke-dasharray="4 14" transform="rotate(${(tt * 8 % 360).toFixed(1)} 1440 560)"/>
    <ellipse cx="1440" cy="800" rx="210" ry="30" fill="#1460C8" fill-opacity="0.08"/>
    ${prop(main, 1440, 540 + 8 * Math.sin(tt * 1.6), 360, { t: tt })}
    ${prop(side[0], 1190, 330 + 10 * Math.sin(tt * 1.3 + 1), 150, { t: tt, tilt: -8 })}${prop(side[1], 1700, 760 + 10 * Math.sin(tt * 1.4 + 2), 150, { t: tt, tilt: 8 })}
    ${[[1230, 760], [1680, 330], [1320, 220]].map(([x, y], i) => `<path transform="translate(${x} ${y}) scale(${(0.8 + 0.3 * Math.sin(tt * 2 + i * 2)).toFixed(3)})" d="M0 -14 L4 -4 L14 0 L4 4 L0 14 L-4 4 L-14 0 L-4 -4Z" fill="${['#F2B134', '#5BC8F5', '#1460C8'][i]}" fill-opacity="0.7"/>`).join('')}</g>`;
  const picture = img ? `<g filter="url(#shadow)">${R(P0.x, P0.y, P0.s + 64, P0.s + (cap ? 110 : 64), 26, '#FFFFFF', `stroke="${C.line}" stroke-width="2"`)}</g>
    <clipPath id="dclip"><rect x="${P0.x + 32}" y="${P0.y + 32}" width="${P0.s}" height="${P0.s}" rx="16"/></clipPath>
    <image href="${img}" x="${P0.x + 32}" y="${P0.y + 32}" width="${P0.s}" height="${P0.s}" preserveAspectRatio="xMidYMid slice" clip-path="url(#dclip)"/>
    ${cap ? T(P0.x + 32, P0.y + P0.s + 80, cap.text, cap.size, { w: 500, fill: C.mute }) : ''}` : '';
  // the words sit in the middle of the screen's height, not crowded at the top
  const dy = Math.max(0, Math.round((990 - y) / 2) - 10);
  return frame(`<g transform="translate(0 ${dy})">
  ${fx(st.r('term'), chip + head, { dy: 24 })}
  ${fx(st.r('meaning'), meaning, { dy: 22 })}
  ${exSvg ? fx(st.r('example'), exSvg, { dy: 22 }) : ''}
  ${whySvg ? fx(st.r('why'), whySvg, { dy: 22 }) : ''}</g>
  ${fx(st.r('term'), img ? picture : hero, { dx: 40 })}`, d);
};

// A key idea on the desk: the screen is a desk seen from above, and the idea is a real page on it. The term is typed in the page's serif and
// underlined by hand in blue marker as Soomy names it; the meaning is the page's body; the example is a yellow sticky note pressed onto the
// page; why it matters is a note in the margin with an arrow; the picture, if there is one, is a photo clipped to the page.
const defineDesk = (d, st) => {
  const tt = d.t || 0, term = String(d.term || ''), img = d.imageUri;
  const PX = 250, PY = 170, PW = 900, PH = 800;                                     // the page
  const desk = `${DESK()}
    ${prop('pen', 1780, 900, 160, { tilt: 50 })}${prop('calendar', 150, 900, 150, { tilt: -10 })}
    <g transform="translate(120 260) rotate(-12)" filter="url(#shadow)">${R(0, 0, 140, 190, 3, '#FFFFFF', `stroke="${P.edge}" stroke-width="1.5"`)}${[0, 1, 2, 3, 4, 5].map(i => R(16, 24 + i * 24, i === 5 ? 60 : 108, 5, 2.5, '#C9D2E0')).join('')}</g>`;
  // the page, tilted a little, with the term, a hand-drawn underline and the meaning
  const tSize = term.length <= 10 ? 96 : term.length <= 14 ? 80 : 66, tf = fitLine(term, tSize, 600, PW - 140, 0.7, SERIF), tw = Math.min(PW - 140, textWidth(tf.text, tf.size, 600, SERIF));
  const ul = st.r('meaning'), ulLen = tw + 30;
  const underline = ul > 0 ? `<path d="M${PX + 64} ${PY + 236} c ${ulLen * 0.25} 10, ${ulLen * 0.6} -8, ${ulLen} 4" fill="none" stroke="#1460C8" stroke-width="9" stroke-linecap="round" stroke-opacity="0.8" stroke-dasharray="${(ulLen * 1.1 * Math.min(1, ul)).toFixed(1)} 4000"/>` : '';
  const mp = fitParagraph(d.meaning, [40, 36, 33], 400, PW - 140, 4, SERIF), mlh = Math.round(mp.size * 1.45);
  const page = `<g transform="rotate(-1.5 ${PX + PW / 2} ${PY + PH / 2})">${sheet(PX, PY, PW, PH)}
    <g transform="translate(${PX + PW - 200} ${PY + 60}) rotate(8)"><rect x="-10" y="-34" width="170" height="52" rx="6" fill="none" stroke="#B45309" stroke-width="4" stroke-opacity="0.75"/>${T(75, 2, 'KEY IDEA', 26, { w: 800, fill: '#B45309', anchor: 'middle', ls: 4, op: 0.85 })}</g>
    ${S(PX + 64, PY + 92, 'Definition', 24, { i: true, fill: P.soft })}
    ${fx(st.r('term'), S(PX + 64, PY + 210, tf.text, tf.size, { w: 600, fill: C.ink }) + (d.full ? S(PX + 64, PY + 270, d.full, 30, { i: true, fill: P.soft }) : ''), { dy: 10 })}
    ${underline}
    ${fx(st.r('meaning'), mp.lines.map((l, i) => S(PX + 64, PY + 340 + i * mlh, l, mp.size)).join(''), { dy: 12 })}
    ${greek(PX + 64, PY + 360 + mp.lines.length * mlh, PW - 140, 3, 20, { op: 0.35 }).svg}
    <line x1="${PX + 40}" y1="${PY + PH - 60}" x2="${PX + PW - 40}" y2="${PY + PH - 60}" stroke="${P.rule}" stroke-width="1.5"/>${S(PX + PW - 64, PY + PH - 28, 'SpotCLM Academy · Glossary', 18, { i: true, fill: P.faint, anchor: 'end' })}</g>`;
  // the example: a sticky note pressed onto the lower part of the page
  const ex = d.example ? [d.example.l1, d.example.l2].filter(Boolean) : [];
  const note = ex.length ? (() => { const x = PX + 420, y = PY + 520, w = 520, lines = ex.flatMap(l => fitParagraph(l, [30, 28], 500, w - 60, 2).lines).slice(0, 4);
    return `<g transform="rotate(3 ${x + w / 2} ${y + 110})"><g filter="url(#shadow)"><path d="M${x} ${y} h${w} v210 l-34 34 h-${w - 34}z" fill="#FDE68A"/></g><path d="M${x + w} ${y + 210} l-34 34 v-34z" fill="#F5C842"/>
      <rect x="${x + w / 2 - 60}" y="${y - 14}" width="120" height="30" fill="#FFFFFF" fill-opacity="0.55" transform="rotate(-3 ${x + w / 2} ${y})"/>
      ${T(x + 30, y + 52, String(d.example.label || 'Example').replace(/^EXAMPLE$/, 'For example'), 24, { w: 700, fill: '#92400E' })}${lines.map((l, i) => T(x + 30, y + 98 + i * 40, l, 30, { w: 500, fill: '#3B2A06' })).join('')}</g>`; })() : '';
  // why it matters: a note in the right margin, in blue ink, with a hand-drawn arrow to the page
  const why = d.why ? fitParagraph(d.why, [34, 31, 28], 600, 520, 4, SERIF) : null;
  const marginX = img ? 1250 : 1250, marginY = img ? 760 : 330;
  const margin = why ? `${why.lines.map((l, i) => S(marginX, marginY + i * Math.round(why.size * 1.35), l, why.size, { w: 600, i: true, fill: '#1460C8' })).join('')}
    ${T(marginX, marginY - 56, 'Why it matters', 24, { w: 800, fill: C.green, ls: 1 })}
    <path d="M${marginX - 20} ${marginY - 10} c -40 0, -70 20, -90 60" fill="none" stroke="#1460C8" stroke-width="4" stroke-linecap="round"/><path d="M${marginX - 118} ${marginY + 38} l8 26 l18 -20z" fill="#1460C8"/>` : '';
  // the picture: a photo with a white border, held on by a paper clip
  const photo = img ? `<g transform="rotate(4 1520 420)"><g filter="url(#shadow)">${R(1260, 180, 520, 520, 6, '#FFFFFF')}</g><clipPath id="dkPh"><rect x="1282" y="202" width="476" height="476"/></clipPath><image href="${img}" x="1282" y="202" width="476" height="476" preserveAspectRatio="xMidYMid slice" clip-path="url(#dkPh)"/>
    <path d="M1320 160 v70 a14 14 0 0 0 28 0 v-60 a8 8 0 0 0 -16 0 v54" fill="none" stroke="#94A3B8" stroke-width="5" stroke-linecap="round"/></g>` : (!why ? `${prop(propFor(`${term} ${d.meaning || ''}`), 1520, 520 + 8 * Math.sin(tt * 1.5), 360, { t: tt })}` : `${prop(propFor(`${term} ${d.meaning || ''}`), 1540, 760 + 8 * Math.sin(tt * 1.5), 240, { t: tt })}`);
  return frame(`${desk}${fx(st.r('term'), photo, { dx: 30 })}${fx(st.r('term'), page, { dy: 18 })}${fx(st.r('example'), note, { dy: -30 })}${fx(st.r('why'), margin, { dx: 20 })}`, d);
};

// The people of the classroom: who they are and how they help.
const AVATAR = {
  soomy: { crop: '380 90 880 880', key: 'rest' },
  indoo: { crop: '40 250 960 960', key: 'indoo', w: 1200, h: 1600 },
};
const cast = (d, st) => {
  const people = (d.people || []).slice(0, 3), n = Math.max(1, people.length), w = (1728 - (n - 1) * 28) / n;
  const tiles = people.map((p, i) => {
    const x = 96 + i * (w + 28), cx = x + w / 2, a = AVATAR[p.id];
    let pic = '';
    if (p.id === 'lily') pic = `<g transform="translate(${cx - 140} 330) scale(0.43)">${lilyInner(st.lilyFace || 'smile', st.asker?.look)}</g>`;
    else if (a && st.sprites?.[a.key]) pic = `<svg x="${cx - 170}" y="322" width="340" height="340" viewBox="${a.crop}" overflow="hidden"><image href="${st.sprites[a.key]}" width="${a.w || 1600}" height="${a.h || 1600}"/></svg>`;
    else pic = `<circle cx="${cx}" cy="470" r="120" fill="${C.sky}" fill-opacity="0.2"/>`;
    const on = st.focus === p.id;
    const role = fitLine(p.role, 24, 600, w - 80, 0.78), rw = Math.min(w - 40, textWidth(role.text, role.size, 600) + 48);
    const rot = [-3, 1.5, -1.5][i % 3], pw2 = Math.min(w - 60, 420), px = cx - pw2 / 2;
    const hp = fitParagraph(p.help, [32, 30, 28], 400, w - 80, 3);
    return fx(st.r(p.id), `<g transform="rotate(${on ? 0 : rot} ${cx} 560)">${card(px, 290, pw2, 470)}
      <rect x="${px + 22}" y="312" width="${pw2 - 44}" height="340" fill="${['#DCEAFB', '#E0F2FE', '#FDF2E9'][i % 3]}"/>
      <svg x="${px + 22}" y="312" width="${pw2 - 44}" height="340" overflow="hidden"><g transform="translate(${-(px + 22)} -312)">${pic}</g></svg>
      ${TF(cx, 712, p.name, 50, { w: 800, anchor: 'middle', maxW: pw2 - 40 })}
      ${R(cx - 60, 274, 120, 34, 4, '#FFFFFF', 'fill-opacity="0.6" transform="rotate(-4 ' + cx + ' 290)"')}</g>
      <g transform="translate(${cx} 800) rotate(${on ? -2 : -4})">${R(-Math.min(w - 40, textWidth(role.text, role.size, 800) + 60) / 2, -26, Math.min(w - 40, textWidth(role.text, role.size, 800) + 60), 48, 6, 'none', `stroke="${on ? C.sky : C.green}" stroke-width="3"`)}${T(0, 8, role.text.toUpperCase(), role.size, { w: 800, fill: on ? C.sky : C.green, anchor: 'middle', ls: 2 })}</g>
      ${hp.lines.map((l, k) => T(cx, 880 + k * Math.round(hp.size * 1.3), l, hp.size, { fill: C.soft, anchor: 'middle' })).join('')}`, { dy: 26 });
  }).join('');
  return frame(`${DESK(130, 880)}
  ${fx(st.r('title'), heading(d.title || 'Meet your classroom', { kind: 'YOUR CLASSROOM' }))}
  ${tiles}`, d);
};

// What the big screen shows when a scene has no card of its own (Soomy talking to the student): the SpotCLM logo, calm and still, and the lesson's title.
const idle = (d, st) => frame(`${lockup(567, 360, 3.0, { dark: false, id: 'lkIdle' })}${T(960, 670, 'Academy', 64, { w: 600, fill: C.sky, anchor: 'middle' })}
  ${st?.title ? `<line x1="860" y1="744" x2="1060" y2="744" stroke="${C.sky}" stroke-opacity="0.4" stroke-width="2"/>${TF(960, 818, st.title, 44, { w: 600, fill: C.soft, anchor: 'middle', maxW: 1400 })}` : ''}`, d);

export const CARDS = { hook, steps, anatomy, timeline, story, quiz, define: defineDesk, cast, idle };
export const IDLE_CARD = { type: 'idle', data: {} };

// The ids of every item a card type can reveal, in the order they would normally appear (the script's cues refer to these).
export function itemIds(card) {
  const d = card.data || {};
  switch (card.type) {
    case 'hook': return ['welcome', 'title', ...(d.learn || []).slice(0, 3).map((_, i) => 'l' + (i + 1)), 'paper', 'chip'];
    case 'define': return ['term', 'meaning', ...(d.example ? ['example'] : []), ...(d.why ? ['why'] : [])];
    case 'cast': return ['title', ...(d.people || []).slice(0, 3).map(p => p.id)];
    case 'steps': return ['title', ...(d.panels || []).map(p => p.id)];
    case 'anatomy': return (d.blocks || []).map(b => b.id);
    case 'timeline': return ['title', ...(d.markers || []).map(m => m.id), 'bracket', ...(d.stats || []).map(s => s.id)];
    case 'story': return ['bubble', ...((d.paper?.rows || []).map(r => r.id))];
    case 'quiz': return [];
    default: return [];
  }
}

/** What the layout can draw, per card type. Anything else in a script would be dropped silently, so it is reported instead. */
const SHAPE = {
  hook: { keys: ['title1', 'title2', 'subtitle', 'learn', 'paper', 'chip'], max: { learn: 3 } },
  define: { keys: ['term', 'full', 'meaning', 'example', 'why'], nested: { example: ['label', 'l1', 'l2'] } },
  steps: { keys: ['title', 'panels', 'details'], max: { panels: 4 }, min: { panels: 2 }, each: { panels: ['id', 'name', 'l1', 'l2', 'icon'] } },
  anatomy: { keys: ['heading', 'date', 'blocks', 'signers', 'parties'], max: { blocks: 4, signers: 2, parties: 2 }, min: { blocks: 2 }, each: { blocks: ['id', 'color', 'title', 'sub', 'chip', 'lines', 'no', 'text', 'redline'] } },
  timeline: { keys: ['title', 'subtitle', 'zones', 'markers', 'bracket', 'stats'], max: { markers: 5, stats: 3, zones: 4 } },
  story: { keys: ['line', 'paper'], nested: { paper: ['heading', 'date', 'rows'] }, rowsMax: 2 },
  cast: { keys: ['title', 'people'], max: { people: 3 } },
};
export function shapeProblems(card) {
  const sh = SHAPE[card?.type], d = card?.data || {}, out = [];
  if (!sh) return out;
  const unknown = Object.keys(d).filter(k => !sh.keys.includes(k) && k !== 'imageUri' && k !== 'imageAlt');
  if (unknown.length) out.push(`the ${card.type} card has fields the screen cannot draw (${unknown.join(', ')}); anything not in the card spec would be dropped, so remove it or split it into another scene`);
  for (const [k, n] of Object.entries(sh.max || {})) if (Array.isArray(d[k]) && d[k].length > n) out.push(`the ${card.type} card shows at most ${n} items in "${k}" but the script has ${d[k].length}; the extra ones would be dropped, so split them into another scene`);
  for (const [k, n] of Object.entries(sh.min || {})) if (!Array.isArray(d[k]) || d[k].length < n) out.push(`the ${card.type} card needs at least ${n} items in "${k}"`);
  for (const [k, keys] of Object.entries(sh.each || {})) for (const it of d[k] || []) { const extra = Object.keys(it || {}).filter(x => !keys.includes(x)); if (extra.length) out.push(`an item in "${k}" has fields the screen cannot draw (${extra.join(', ')})`); }
  for (const [k, keys] of Object.entries(sh.nested || {})) if (d[k] && typeof d[k] === 'object') { const extra = Object.keys(d[k]).filter(x => !keys.includes(x)); if (extra.length) out.push(`"${k}" has fields the screen cannot draw (${extra.join(', ')}); the screen draws only ${keys.join(', ')}`); }
  if (card.type === 'story' && (d.paper?.rows || []).length > sh.rowsMax) out.push(`the story card shows at most ${sh.rowsMax} rows but the script has ${d.paper.rows.length}; the extra ones would be dropped`);
  if (card.type === 'anatomy') {
    for (const b of d.blocks || []) {
      if ((b.lines || []).length > 2) out.push(`the block "${b.title}" has ${b.lines.length} lines but the screen draws 2`);
      if (typeof b.text === 'string' && b.text.length > 140) out.push(`the block "${b.title}" has clause text of ${b.text.length} characters; the page holds at most 140`);
      if (b.redline && (!b.redline.del || !b.redline.ins || b.redline.del.length > 36 || b.redline.ins.length > 36)) out.push(`the block "${b.title}" has a redline that needs "del" and "ins", each at most 36 characters`);
    }
    if ((d.signers || []).some(x => String(x).length > 26)) out.push('a signer name is at most 26 characters');
    if ((d.blocks || []).length > 3 && (d.signers || []).length) out.push('a page with four clauses has no room for a signature block; use at most three clauses, or leave out the signers');
    if ((d.signers || []).length && (d.blocks || []).some(b => b.redline)) out.push('a page with a redline has no room for a signature block; show either the change or the signing, not both on one page');
    if ((d.parties || []).length && (d.parties.length !== 2 || d.parties.some(x => String(x).length > 26))) out.push('"parties" is two names, each at most 26 characters');
  }
  return out;
}

/** Texts that do not fit their box at the smallest allowed size: [{ text, width, maxW }]. Draws the card once, for checking only. */
export function overflowsOfScene(sc) {
  if (!sc?.card || !CARDS[sc.card.type] || sc.card.type === 'idle') return [];
  const st = { r: () => 1, focus: null, t: 1, unit: '', step: 1, total: 1, quiz: { think: 0 }, lilyFace: 'smile', pill: '' };
  try { return collectOverflows(() => renderCard(sc.card, st)); } catch { return []; }
}

export function renderCard(card, st) {
  const fn = CARDS[card.type];
  if (!fn) throw new Error(`Unknown card type "${card.type}"`);
  // frame() takes (inner, meta); cards pass their data object so unit and step can come with it
  const data = { unit: st.unit, step: st.step, total: st.total, pill: st.pill || '', t: st.t || 0, ...(card.data || {}) };
  return fn(data, st);
}
export { esc };

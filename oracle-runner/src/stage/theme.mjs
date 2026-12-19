// The look of everything drawn on the studio's big screen: colours, text and shape helpers, icons, and the common frame (header, brand, progress).
import { lockup } from '../video/brand.mjs';
import { fitLine, textWidth, noteText, layoutOn, noteBox, pauseLayout } from './measure.mjs';
import { PROP_DEFS } from './props.mjs';

// A white screen with dark ink: every text colour here reads on white at WCAG AA or better (accent blue 6.0:1, ink 15:1, secondary 7.5:1).
// "sky" is the accent: SpotCLM's mid blue for text and lines, with the light comet blue (glow) only for soft fills and highlights.
export const C = { sky: '#1460C8', glow: '#5BC8F5', ice: '#E8F2FF', blue: '#1246A0', navy: '#0D1F4A', mute: '#64748B', soft: '#475569', amber: '#B45309', green: '#047857', rose: '#BE123C', paper: '#F4F7FC', line: '#DCE4F0', ink: '#0D1F4A', track: '#0D1F4A', panel: '#FFFFFF', onFill: '#FFFFFF' };
export const COLOR = { amber: C.amber, green: C.green, blue: C.blue, rose: C.rose, sky: C.sky };
export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const T = (x, y, s, size, { w = 400, fill = C.ink, anchor = 'start', op = 1, ls = 0 } = {}) => (layoutOn() ? noteText(x, y, s, size, w, { anchor, ls }) : '') + (
  `<text x="${x}" y="${y}" font-family="Inter" font-size="${size}" font-weight="${w}" fill="${fill}" fill-opacity="${op}" text-anchor="${anchor}" letter-spacing="${ls}">${esc(s)}</text>`);
export const R = (x, y, w, h, rx, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" ${extra}/>`;
// a panel: white, a soft drop shadow and a coloured hairline, so it stands off the light screen
export const glass = (x, y, w, h, rx = 32, stroke = C.line, so = 1) => (noteBox('card', x, y, w, h) + `<g filter="url(#soft)">${R(x, y, w, h, rx, 'url(#glass)', `stroke="${stroke === '#FFFFFF' ? C.line : stroke}" stroke-opacity="${stroke === '#FFFFFF' ? 1 : Math.min(1, so + 0.25)}" stroke-width="2"`)}</g>`);

// A group that fades and slides in. p is progress from 0 to 1.
export const fx = (p, inner, { dy = 22, dx = 0 } = {}) => {
  if (p <= 0.001) return '';
  // it arrives with a small spring: a touch past its place, then settles (opacity comes in a little faster than the movement)
  const e = Math.min(1, p), c = 1.6, back = 1 + (c + 1) * Math.pow(e - 1, 3) + c * Math.pow(e - 1, 2), o = Math.min(1, e * 1.6);
  return `<g opacity="${o.toFixed(3)}" transform="translate(${((1 - back) * dx).toFixed(1)} ${((1 - back) * dy).toFixed(1)})">${inner}</g>`;
};

// Simple line icons, drawn around (cx, cy), about 50 px across.
export const ICONS = {
  gift: (cx, cy) => `<rect x="${cx - 20}" y="${cy - 4}" width="40" height="26" rx="5" fill="none" stroke="${C.sky}" stroke-width="4"/><rect x="${cx - 25}" y="${cy - 16}" width="50" height="13" rx="4" fill="none" stroke="${C.sky}" stroke-width="4"/><path d="M${cx} ${cy - 16} V${cy + 22}" stroke="${C.sky}" stroke-width="4"/>`,
  check: (cx, cy) => `<path d="M${cx - 18} ${cy + 2} l12 14 l26 -30" fill="none" stroke="${C.green}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>`,
  coins: (cx, cy) => `<circle cx="${cx - 11}" cy="${cy - 3}" r="17" fill="none" stroke="${C.amber}" stroke-width="4"/><circle cx="${cx + 11}" cy="${cy + 5}" r="17" fill="none" stroke="${C.amber}" stroke-width="4"/>`,
  target: (cx, cy) => `<circle cx="${cx}" cy="${cy}" r="24" fill="none" stroke="${C.sky}" stroke-width="4"/><circle cx="${cx}" cy="${cy}" r="14" fill="none" stroke="${C.sky}" stroke-width="4"/><circle cx="${cx}" cy="${cy}" r="5" fill="${C.sky}"/>`,
  clock: (cx, cy) => `<circle cx="${cx}" cy="${cy}" r="24" fill="none" stroke="${C.sky}" stroke-width="4"/><path d="M${cx} ${cy - 14} V${cy} l12 8" fill="none" stroke="${C.sky}" stroke-width="4" stroke-linecap="round"/>`,
  lock: (cx, cy) => `<rect x="${cx - 18}" y="${cy - 4}" width="36" height="28" rx="6" fill="none" stroke="${C.rose}" stroke-width="4"/><path d="M${cx - 11} ${cy - 4} v-8 a11 11 0 0 1 22 0 v8" fill="none" stroke="${C.rose}" stroke-width="4"/>`,
  doc: (cx, cy) => `<path d="M${cx - 16} ${cy - 24} h22 l12 12 v34 a4 4 0 0 1 -4 4 h-30 a4 4 0 0 1 -4 -4 v-42 a4 4 0 0 1 4 -4z" fill="none" stroke="${C.sky}" stroke-width="4"/><path d="M${cx - 8} ${cy} h20 M${cx - 8} ${cy + 10} h20" stroke="${C.sky}" stroke-width="4" stroke-linecap="round"/>`,
  people: (cx, cy) => `<circle cx="${cx - 12}" cy="${cy - 8}" r="9" fill="none" stroke="${C.sky}" stroke-width="4"/><circle cx="${cx + 14}" cy="${cy - 6}" r="8" fill="none" stroke="${C.sky}" stroke-width="4"/><path d="M${cx - 28} ${cy + 22} a16 16 0 0 1 32 0 M${cx + 6} ${cy + 22} a14 14 0 0 1 26 0" fill="none" stroke="${C.sky}" stroke-width="4" stroke-linecap="round"/>`,
  money: (cx, cy) => `<rect x="${cx - 26}" y="${cy - 14}" width="52" height="30" rx="6" fill="none" stroke="${C.green}" stroke-width="4"/><circle cx="${cx}" cy="${cy + 1}" r="8" fill="none" stroke="${C.green}" stroke-width="4"/>`,
  calendar: (cx, cy) => `<rect x="${cx - 22}" y="${cy - 18}" width="44" height="40" rx="6" fill="none" stroke="${C.sky}" stroke-width="4"/><path d="M${cx - 22} ${cy - 6} h44 M${cx - 10} ${cy - 24} v10 M${cx + 10} ${cy - 24} v10" stroke="${C.sky}" stroke-width="4" stroke-linecap="round"/>`,
};

// A few more line icons for the screens' small badges.
export const bulb = (cx, cy, col = C.amber) => `<path d="M${cx - 9} ${cy + 8} a14 14 0 1 1 18 0 v6 h-18z" fill="none" stroke="${col}" stroke-width="3.5" stroke-linejoin="round"/><path d="M${cx - 6} ${cy + 20} h12" stroke="${col}" stroke-width="3.5" stroke-linecap="round"/>`;
export const tick = (cx, cy, r = 14, col = C.green, ink = '#FFFFFF') => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${col}"/><path d="M${cx - r * 0.42} ${cy + r * 0.02} l${r * 0.3} ${r * 0.32} l${r * 0.55} ${-r * 0.62}" fill="none" stroke="${ink}" stroke-width="${Math.max(2.5, r * 0.22).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`;
export const flagIcon = (x, y, col) => `<path d="M${x} ${y + 22} v-24" stroke="${col}" stroke-width="3.5" stroke-linecap="round"/><path d="M${x + 1} ${y - 2} h16 l-5 7 l5 7 h-16z" fill="${col}"/>`;

/**
 * A card's heading: the title, a short accent rule under it and, beside the rule, a small label that says what kind of screen this is
 * (for example "PROCESS · 3 STEPS"), so the student knows at a glance how to read what follows.
 */
export function heading(title, { kind = '', sub = '', y = 215, maxW = 1500 } = {}) {
  const f = fitLine(title, 84, 800, maxW, 0.78);
  return T(96, y, f.text, f.size, { w: 800 })
    + R(100, y + 29, 120, 8, 4, 'url(#accent)', 'filter="url(#glow)"')
    + (kind ? T(240, y + 39, kind, 21, { w: 700, fill: C.sky, ls: 3.5 }) : '')
    + (sub ? (() => { const g = fitLine(sub, 34, 400, maxW, 0.78); return T(100, y + 88, g.text, g.size, { fill: C.soft }); })() : '');
}

/**
 * What is behind every card, so the screen feels like a place and not a slide: two slow lights, a large comet ring turning in the corner,
 * soft rolling hills along the bottom and a few small shapes drifting upward. All of it is pale, so the words in front always win.
 */
function scenery(t) {
  const sway = (a, f, ph = 0) => (a * Math.sin(t * f + ph)).toFixed(1);
  const floaters = [[260, 0.0, 9, '#5BC8F5'], [720, 0.35, 6, '#1460C8'], [1180, 0.7, 8, '#F2B134'], [1560, 0.15, 7, '#34D399'], [1820, 0.55, 5, '#5BC8F5']]
    .map(([x, ph, r, col], i) => { const y = 1080 - (((t * 18 + ph * 1080) % 1180)); return `<circle cx="${(x + 20 * Math.sin(t * 0.6 + i)).toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${col}" fill-opacity="0.18"/>`; }).join('');
  return `<circle cx="${(1700 + +sway(40, 0.15)).toFixed(1)}" cy="90" r="340" fill="#5BC8F5" fill-opacity="0.12" filter="url(#blur60)"/>
  <circle cx="${(180 + +sway(50, 0.12, 2)).toFixed(1)}" cy="980" r="300" fill="#1460C8" fill-opacity="0.06" filter="url(#blur60)"/>
  <g transform="translate(1790 960) rotate(${((t * 6) % 360).toFixed(1)})" opacity="0.07"><path transform="scale(1.5) translate(-256 -256)" d="M 256 60 A 196 196 0 1 1 92 149 C 105 158 130 175 145 185 A 140 140 0 1 0 256 90 A 28 28 0 0 1 256 60 Z" fill="#1460C8"/></g>
  <path d="M0 ${(1000 + +sway(6, 0.4)).toFixed(1)} C 360 950, 700 1040, 1060 990 S 1700 950, 1920 990 V1080 H0z" fill="#5BC8F5" fill-opacity="0.08"/>
  <path d="M0 1040 C 420 1000, 820 1070, 1240 1030 S 1760 1010, 1920 1040 V1080 H0z" fill="#1460C8" fill-opacity="0.06"/>
  ${floaters}`;
}

/** The lesson's progress along the bottom: one segment per scene (done, this one, still to come), and the count at the end. */
function progress(step, total) {
  const s = Math.max(1, Math.min(total, step));
  if (!(total > 1) || total > 40) return R(96, 1030, 1728, 6, 3, C.track, 'fill-opacity="0.1"') + R(96, 1030, 1728 * Math.max(0, Math.min(1, step / (total || 1))), 6, 3, C.sky, 'filter="url(#glow)"');
  // the count sits at the left end, where neither character stands in front of the screen
  const x0 = 204, gap = total > 20 ? 6 : 10, w = (1824 - x0 - (total - 1) * gap) / total;
  const segs = Array.from({ length: total }, (_, i) => {
    const x = x0 + i * (w + gap);
    if (i < s - 1) return R(x, 1030, w, 6, 3, C.sky, 'fill-opacity="0.75"');
    if (i === s - 1) return R(x, 1027, w, 12, 6, C.sky);
    return R(x, 1030, w, 6, 3, C.track, 'fill-opacity="0.1"');
  }).join('');
  return segs + T(96, 1041, `${String(s).padStart(2, '0')} / ${String(total).padStart(2, '0')}`, 22, { w: 700, fill: C.soft, ls: 1 });
}

// The common frame of every card: backdrop, dot grid, unit chip, brand mark and the lesson's progress.
export function frame(inner, meta = {}) { return pauseLayout(() => frameOf(inner, meta)); }
function frameOf(inner, { unit = '', step = 1, total = 8, pill = '', t = 0 } = {}) {
  const uw = unit ? Math.round(textWidth(unit, 22, 600)) + 76 : 0;
  return `<defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#F1F5FC"/></linearGradient>
    <pattern id="dots" width="48" height="48" patternUnits="userSpaceOnUse"><circle cx="24" cy="24" r="1.5" fill="#1460C8" fill-opacity="0.07"/></pattern>
    <linearGradient id="glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#FAFCFF"/></linearGradient>
    <linearGradient id="active" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F2F8FF"/><stop offset="1" stop-color="#E0EDFF"/></linearGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5BC8F5"/><stop offset="1" stop-color="#1460C8"/></linearGradient>
    <linearGradient id="beam" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5BC8F5" stop-opacity="0"/><stop offset="0.5" stop-color="#5BC8F5" stop-opacity="0.9"/><stop offset="1" stop-color="#5BC8F5" stop-opacity="0"/></linearGradient>
    <filter id="glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="6" result="b"/><feComponentTransfer in="b" result="b2"><feFuncA type="linear" slope="0.45"/></feComponentTransfer><feMerge><feMergeNode in="b2"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <filter id="blur60" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="60"/></filter>
    <filter id="shadow" x="-30%" y="-30%" width="160%" height="170%"><feGaussianBlur in="SourceAlpha" stdDeviation="18"/><feOffset dy="14"/><feComponentTransfer><feFuncA type="linear" slope="0.16"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <filter id="soft" x="-10%" y="-20%" width="120%" height="150%"><feGaussianBlur in="SourceAlpha" stdDeviation="10"/><feOffset dy="6"/><feComponentTransfer><feFuncA type="linear" slope="0.07"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <linearGradient id="dkMat" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E9EEF5"/><stop offset="1" stop-color="#D8E0EB"/></linearGradient>
    <pattern id="dkGrain" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="0.8" fill="#0D1F4A" fill-opacity="0.05"/></pattern>
    ${PROP_DEFS}
  </defs>
  <rect width="1920" height="1080" fill="url(#bg)"/>
  ${scenery(t)}
  <rect width="1920" height="1080" fill="url(#dots)"/>
  ${unit ? R(96, 54, uw, 46, 23, C.ice, 'stroke="#1460C8" stroke-opacity="0.25" stroke-width="1.5"') + `<circle cx="125" cy="77" r="6" fill="${C.sky}"/>` + T(146, 85, unit, 22, { w: 600, fill: C.soft }) : ''}
  ${lockup(1478, 50, 0.9, { dark: false, id: 'lkTop' })}${T(1722, 92, 'Academy', 26, { w: 600, fill: C.sky })}
  ${pill ? (() => { const f = fitLine(pill, 24, 600, 700, 0.7), w = Math.min(760, Math.round(textWidth(f.text, f.size, 600)) + 56); return `<g>${R(1440 - w, 54, w, 46, 23, C.ice, 'stroke="#1460C8" stroke-opacity="0.3" stroke-width="2"')}${T(1440 - w / 2, 85, f.text, f.size, { w: 600, anchor: 'middle', fill: C.ink })}</g>`; })() : ''}
  ${inner}
  ${progress(step, total)}`;
}

// The look of everything drawn on the studio's big screen: colours, text and shape helpers, icons, and the common frame (header, brand, progress).
import { lockup } from '../video/brand.mjs';
import { fitLine, textWidth } from './measure.mjs';

export const C = { sky: '#5BC8F5', ice: '#C0EAFF', blue: '#2563EB', navy: '#0A255C', mute: '#9FB6DD', soft: '#C9D8F2', amber: '#F2B134', green: '#34D399', rose: '#FB7185', paper: '#E4ECF8', line: '#D5E0F3', ink: '#0A1F4A' };
export const COLOR = { amber: C.amber, green: C.green, blue: C.blue, rose: C.rose, sky: C.sky };
export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const T = (x, y, s, size, { w = 400, fill = '#FFFFFF', anchor = 'start', op = 1, ls = 0 } = {}) =>
  `<text x="${x}" y="${y}" font-family="Inter" font-size="${size}" font-weight="${w}" fill="${fill}" fill-opacity="${op}" text-anchor="${anchor}" letter-spacing="${ls}">${esc(s)}</text>`;
export const R = (x, y, w, h, rx, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" ${extra}/>`;
export const glass = (x, y, w, h, rx = 32, stroke = '#FFFFFF', so = 0.16) => R(x, y, w, h, rx, 'url(#glass)', `stroke="${stroke}" stroke-opacity="${so}" stroke-width="2"`);

// A group that fades and slides in. p is progress from 0 to 1.
export const fx = (p, inner, { dy = 22, dx = 0 } = {}) => {
  if (p <= 0.001) return '';
  const e = Math.min(1, p);
  return `<g opacity="${e.toFixed(3)}" transform="translate(${((1 - e) * dx).toFixed(1)} ${((1 - e) * dy).toFixed(1)})">${inner}</g>`;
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
export const tick = (cx, cy, r = 14, col = C.green, ink = '#06306B') => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${col}"/><path d="M${cx - r * 0.42} ${cy + r * 0.02} l${r * 0.3} ${r * 0.32} l${r * 0.55} ${-r * 0.62}" fill="none" stroke="${ink}" stroke-width="${Math.max(2.5, r * 0.22).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`;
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

/** The lesson's progress along the bottom: one segment per scene (done, this one, still to come), and the count at the end. */
function progress(step, total) {
  const s = Math.max(1, Math.min(total, step));
  if (!(total > 1) || total > 40) return R(96, 1030, 1728, 6, 3, '#FFFFFF', 'fill-opacity="0.12"') + R(96, 1030, 1728 * Math.max(0, Math.min(1, step / (total || 1))), 6, 3, C.sky, 'filter="url(#glow)"');
  // the count sits at the left end, where neither character stands in front of the screen
  const x0 = 204, gap = total > 20 ? 6 : 10, w = (1824 - x0 - (total - 1) * gap) / total;
  const segs = Array.from({ length: total }, (_, i) => {
    const x = x0 + i * (w + gap);
    if (i < s - 1) return R(x, 1030, w, 6, 3, C.sky, 'fill-opacity="0.75"');
    if (i === s - 1) return R(x, 1027, w, 12, 6, C.sky, 'filter="url(#glow)"');
    return R(x, 1030, w, 6, 3, '#FFFFFF', 'fill-opacity="0.14"');
  }).join('');
  return segs + T(96, 1041, `${String(s).padStart(2, '0')} / ${String(total).padStart(2, '0')}`, 22, { w: 700, fill: C.soft, ls: 1 });
}

// The common frame of every card: backdrop, dot grid, unit chip, brand mark and the lesson's progress.
export function frame(inner, { unit = '', step = 1, total = 8, pill = '' } = {}) {
  const uw = unit ? Math.round(textWidth(unit, 22, 600)) + 76 : 0;
  return `<defs>
    <radialGradient id="bg" cx="20%" cy="14%" r="100%"><stop offset="0" stop-color="#2468D8"/><stop offset="0.45" stop-color="#123E9C"/><stop offset="1" stop-color="#081F5C"/></radialGradient>
    <linearGradient id="sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.06"/><stop offset="0.4" stop-color="#FFFFFF" stop-opacity="0"/><stop offset="1" stop-color="#020B26" stop-opacity="0.28"/></linearGradient>
    <pattern id="dots" width="48" height="48" patternUnits="userSpaceOnUse"><circle cx="24" cy="24" r="1.6" fill="#9FD8FF" fill-opacity="0.16"/></pattern>
    <linearGradient id="glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.15"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0.04"/></linearGradient>
    <linearGradient id="active" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3488F0"/><stop offset="1" stop-color="#0E3E9C"/></linearGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5BC8F5"/><stop offset="1" stop-color="#2563EB"/></linearGradient>
    <linearGradient id="beam" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5BC8F5" stop-opacity="0"/><stop offset="0.5" stop-color="#5BC8F5" stop-opacity="0.9"/><stop offset="1" stop-color="#5BC8F5" stop-opacity="0"/></linearGradient>
    <filter id="glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="12" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <filter id="blur60" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="60"/></filter>
    <filter id="shadow" x="-30%" y="-30%" width="160%" height="170%"><feGaussianBlur in="SourceAlpha" stdDeviation="22"/><feOffset dy="26"/><feComponentTransfer><feFuncA type="linear" slope="0.5"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>
  <rect width="1920" height="1080" fill="url(#bg)"/>
  <circle cx="1640" cy="160" r="300" fill="#2F7BE8" fill-opacity="0.28" filter="url(#blur60)"/>
  <circle cx="200" cy="980" r="260" fill="#5BC8F5" fill-opacity="0.16" filter="url(#blur60)"/>
  <rect width="1920" height="1080" fill="url(#dots)"/><rect width="1920" height="1080" fill="url(#sheen)"/>
  <line x1="0" y1="1.5" x2="1920" y2="1.5" stroke="#9FD8FF" stroke-opacity="0.35" stroke-width="3"/>
  ${unit ? R(96, 54, uw, 46, 23, 'url(#glass)', 'stroke="#5BC8F5" stroke-opacity="0.4" stroke-width="1.5"') + `<circle cx="125" cy="77" r="6" fill="${C.sky}" filter="url(#glow)"/>` + T(146, 85, unit, 22, { w: 600, fill: C.soft }) : ''}
  ${lockup(1478, 50, 0.9, { dark: true, id: 'lkTop' })}${T(1722, 92, 'Academy', 26, { w: 600, fill: C.sky })}
  ${pill ? (() => { const f = fitLine(pill, 24, 600, 700, 0.7), w = Math.min(760, Math.round(textWidth(f.text, f.size, 600)) + 56); return `<g>${R(1440 - w, 54, w, 46, 23, 'url(#glass)', 'stroke="#5BC8F5" stroke-opacity="0.45" stroke-width="2"')}${T(1440 - w / 2, 85, f.text, f.size, { w: 600, anchor: 'middle', fill: '#E4EEFF' })}</g>`; })() : ''}
  ${inner}
  ${progress(step, total)}`;
}

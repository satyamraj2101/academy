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

// The common frame of every card: backdrop, light grid, unit chip, brand mark and a progress line.
export function frame(inner, { unit = '', step = 1, total = 8, pill = '' } = {}) {
  const grid = Array.from({ length: 16 }, (_, i) => `<line x1="${i * 128}" y1="0" x2="${i * 128}" y2="1080" stroke="#5BC8F5" stroke-opacity="0.045"/>`).join('') +
    Array.from({ length: 9 }, (_, i) => `<line x1="0" y1="${i * 128}" x2="1920" y2="${i * 128}" stroke="#5BC8F5" stroke-opacity="0.045"/>`).join('');
  return `<defs>
    <radialGradient id="bg" cx="22%" cy="18%" r="95%"><stop offset="0" stop-color="#2169D6"/><stop offset="0.5" stop-color="#123F9E"/><stop offset="1" stop-color="#0A2A70"/></radialGradient>
    <linearGradient id="glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.15"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0.04"/></linearGradient>
    <linearGradient id="active" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2F7BE8"/><stop offset="1" stop-color="#0E3E9C"/></linearGradient>
    <linearGradient id="beam" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5BC8F5" stop-opacity="0"/><stop offset="0.5" stop-color="#5BC8F5" stop-opacity="0.9"/><stop offset="1" stop-color="#5BC8F5" stop-opacity="0"/></linearGradient>
    <filter id="glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="12" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <filter id="blur60" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="60"/></filter>
    <filter id="shadow" x="-30%" y="-30%" width="160%" height="170%"><feGaussianBlur in="SourceAlpha" stdDeviation="22"/><feOffset dy="26"/><feComponentTransfer><feFuncA type="linear" slope="0.5"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>
  <rect width="1920" height="1080" fill="url(#bg)"/>
  <circle cx="1640" cy="160" r="300" fill="#2F7BE8" fill-opacity="0.28" filter="url(#blur60)"/>
  <circle cx="200" cy="980" r="260" fill="#5BC8F5" fill-opacity="0.16" filter="url(#blur60)"/>
  ${grid}
  ${unit ? R(96, 54, 60 + unit.length * 12.5, 46, 23, 'url(#glass)', 'stroke="#5BC8F5" stroke-opacity="0.4" stroke-width="1.5"') + `<circle cx="125" cy="77" r="6" fill="${C.sky}" filter="url(#glow)"/>` + T(146, 85, unit, 22, { w: 600, fill: C.soft }) : ''}
  ${lockup(1478, 50, 0.9, { dark: true, id: 'lkTop' })}${T(1722, 92, 'Academy', 26, { w: 600, fill: C.sky })}
  ${pill ? (() => { const f = fitLine(pill, 24, 600, 700, 0.7), w = Math.min(760, Math.round(textWidth(f.text, f.size, 600)) + 56); return `<g>${R(1440 - w, 54, w, 46, 23, 'url(#glass)', 'stroke="#5BC8F5" stroke-opacity="0.45" stroke-width="2"')}${T(1440 - w / 2, 85, f.text, f.size, { w: 600, anchor: 'middle', fill: '#E4EEFF' })}</g>`; })() : ''}
  ${inner}
  ${R(96, 1030, 1728, 6, 3, '#FFFFFF', 'fill-opacity="0.12"')}${R(96, 1030, 1728 * Math.max(0, Math.min(1, step / total)), 6, 3, C.sky, 'filter="url(#glow)"')}`;
}

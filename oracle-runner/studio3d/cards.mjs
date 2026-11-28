// The look of lesson content on the starship's big screen: glass panels, glowing lines, real documents. It is drawn as SVG, the same way
// the video engine draws everything, so it can later be animated scene by scene. Each card is one 1920x1080 screen.
//   node studio3d/cards.mjs      -> writes studio3d/cards/*.png
import { Resvg } from '@resvg/resvg-js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cometMark, lockup } from '../src/video/brand.mjs';
import { lilyInner } from './lily.mjs';

const fontPath = (w) => decodeURIComponent(new URL(`../assets/fonts/Inter_${w}.ttf`, import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1');
const FONTS = ['400Regular', '600SemiBold', '700Bold', '800ExtraBold'].map(fontPath);
const C = { sky: '#5BC8F5', blue: '#2563EB', navy: '#0A255C', mute: '#9FB6DD', soft: '#C9D8F2', amber: '#F2B134', green: '#34D399', rose: '#FB7185', paper: '#E4ECF8', line: '#D5E0F3' };

const T = (x, y, s, size, { w = 400, fill = '#FFFFFF', anchor = 'start', op = 1, ls = 0 } = {}) =>
  `<text x="${x}" y="${y}" font-family="Inter" font-size="${size}" font-weight="${w}" fill="${fill}" fill-opacity="${op}" text-anchor="${anchor}" letter-spacing="${ls}">${s}</text>`;
const R = (x, y, w, h, rx, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" ${extra}/>`;

function frame(inner, { unit, step, total }) {
  const grid = Array.from({ length: 16 }, (_, i) => `<line x1="${i * 128}" y1="0" x2="${i * 128}" y2="1080" stroke="#5BC8F5" stroke-opacity="0.045"/>`).join('') +
    Array.from({ length: 9 }, (_, i) => `<line x1="0" y1="${i * 128}" x2="1920" y2="${i * 128}" stroke="#5BC8F5" stroke-opacity="0.045"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">
  <defs>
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
  ${R(96, 54, 60 + unit.length * 12.5, 46, 23, 'url(#glass)', 'stroke="#5BC8F5" stroke-opacity="0.4" stroke-width="1.5"')}
  <circle cx="125" cy="77" r="6" fill="${C.sky}" filter="url(#glow)"/>${T(146, 85, unit, 22, { w: 600, fill: C.soft })}
  ${cometMark(1572, 78, 21, { dark: true, id: 'cmTop' })}${T(1606, 87, 'SpotCLM Academy', 25, { w: 700 })}
  ${inner}
  ${R(96, 1030, 1728, 6, 3, '#FFFFFF', 'fill-opacity="0.12"')}${R(96, 1030, 1728 * step / total, 6, 3, C.sky, 'filter="url(#glow)"')}
</svg>`;
}

const glass = (x, y, w, h, rx = 32, stroke = '#FFFFFF', so = 0.16) => R(x, y, w, h, rx, 'url(#glass)', `stroke="${stroke}" stroke-opacity="${so}" stroke-width="2"`);

// 1. Hook: the question, with the thing it is about floating beside it
function hook() {
  const lines = Array.from({ length: 9 }, (_, i) => R(1090, 330 + i * 52, [440, 480, 380, 470, 420, 480, 360, 450, 300][i], 14, 7, C.line)).join('');
  return frame(`
  <circle cx="1330" cy="560" r="400" fill="none" stroke="${C.sky}" stroke-opacity="0.22" stroke-width="2" stroke-dasharray="6 14"/>
  <circle cx="1330" cy="560" r="320" fill="none" stroke="${C.sky}" stroke-opacity="0.12" stroke-width="2"/>
  ${T(96, 440, 'What is a', 148, { w: 800 })}
  ${T(96, 600, 'contract?', 176, { w: 800, fill: C.sky })}
  ${T(100, 700, 'Join Lily on her first day', 54, { w: 400, fill: C.soft })}
  ${R(100, 748, 160, 10, 5, C.blue, 'filter="url(#glow)"')}
  <g transform="rotate(-5 1330 560)" filter="url(#shadow)">
    ${R(1050, 180, 560, 760, 30, C.paper)}
    ${R(1050, 180, 560, 110, 30, C.navy)}${R(1050, 240, 560, 50, 0, C.navy)}
    ${T(1090, 252, 'Service Agreement', 38, { w: 700 })}
    ${R(1076, 436, 508, 92, 12, C.amber, 'fill-opacity="0.38"')}${R(1076, 592, 508, 60, 12, C.sky, 'fill-opacity="0.35"')}
    ${lines}
    <path d="M1096 880 q26 -62 46 -6 t52 -8 t60 2 t52 -10" fill="none" stroke="${C.navy}" stroke-width="5" stroke-linecap="round"/>
    <circle cx="1528" cy="850" r="44" fill="${C.sky}" stroke="#FFFFFF" stroke-width="5"/><path d="M1508 850 l14 15 l26 -30" fill="none" stroke="#FFFFFF" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
  <g transform="translate(-70 0) rotate(3 1010 840)" filter="url(#shadow)">
    ${R(830, 760, 440, 160, 30, '#0A255C', 'stroke="#5BC8F5" stroke-opacity="0.7" stroke-width="2"')}
    ${T(866, 806, 'Everyday contract', 22, { w: 600, fill: C.sky })}
    ${T(866, 856, 'Phone plan', 46, { w: 700 })}${T(866, 896, '12 months · 20 a month', 28, { w: 400, fill: C.soft })}
  </g>`, { unit: 'Unit 1 · What a contract is', step: 1, total: 8 });
}

// 2. The four needs: four glass panels, one lit, with its detail below
function needs() {
  const items = [['Offer', 'One side proposes', 'something specific'], ['Acceptance', 'The other side', 'agrees to it'], ['Consideration', 'Each side gives', 'something in return'], ['Intent', 'Both mean to be', 'bound by the promise']];
  const icon = (i, cx, cy) => [
    `<rect x="${cx - 20}" y="${cy - 4}" width="40" height="26" rx="5" fill="none" stroke="${C.sky}" stroke-width="4"/><rect x="${cx - 25}" y="${cy - 16}" width="50" height="13" rx="4" fill="none" stroke="${C.sky}" stroke-width="4"/><path d="M${cx} ${cy - 16} V${cy + 22}" stroke="${C.sky}" stroke-width="4"/>`,
    `<path d="M${cx - 18} ${cy + 2} l12 14 l26 -30" fill="none" stroke="${C.green}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>`,
    `<circle cx="${cx - 11}" cy="${cy - 3}" r="17" fill="none" stroke="${C.amber}" stroke-width="4"/><circle cx="${cx + 11}" cy="${cy + 5}" r="17" fill="none" stroke="${C.amber}" stroke-width="4"/>`,
    `<circle cx="${cx}" cy="${cy}" r="24" fill="none" stroke="${C.sky}" stroke-width="4"/><circle cx="${cx}" cy="${cy}" r="14" fill="none" stroke="${C.sky}" stroke-width="4"/><circle cx="${cx}" cy="${cy}" r="5" fill="${C.sky}"/>`,
  ][i];
  const panels = items.map((it, i) => {
    const x = 96 + i * 440, on = i === 0, y = on ? 290 : 310;
    return `<g ${on ? 'filter="url(#shadow)"' : ''}>
      ${R(x, y, 408, 330, 34, on ? 'url(#active)' : 'url(#glass)', `stroke="${on ? C.sky : '#FFFFFF'}" stroke-opacity="${on ? 0.95 : 0.16}" stroke-width="${on ? 3 : 2}"`)}
      <circle cx="${x + 78}" cy="${y + 86}" r="46" fill="${C.sky}" fill-opacity="${on ? 0.28 : 0.14}" stroke="${C.sky}" stroke-opacity="0.6" stroke-width="2"/>${icon(i, x + 78, y + 86)}
      ${T(x + 372, y + 62, '0' + (i + 1), 24, { w: 700, fill: on ? '#FFFFFF' : C.mute, anchor: 'end', op: 0.8 })}
      ${T(x + 36, y + 206, it[0], i === 2 ? 42 : 46, { w: 700 })}
      ${T(x + 36, y + 254, it[1], 27, { fill: on ? '#E4EEFF' : C.mute })}${T(x + 36, y + 290, it[2], 27, { fill: on ? '#E4EEFF' : C.mute })}
    </g>`;
  }).join('');
  const nodes = items.map((_, i) => `<circle cx="${300 + i * 440}" cy="690" r="${i === 0 ? 15 : 11}" fill="${i === 0 ? C.sky : '#0A255C'}" stroke="${C.sky}" stroke-width="3" ${i === 0 ? 'filter="url(#glow)"' : ''}/>`).join('');
  return frame(`
  ${T(96, 215, 'Four things every contract needs', 84, { w: 800 })}${R(100, 244, 150, 8, 4, C.blue, 'filter="url(#glow)"')}
  ${panels}
  <line x1="300" y1="690" x2="1620" y2="690" stroke="url(#beam)" stroke-width="4"/>${nodes}
  ${glass(96, 744, 1728, 236, 38, C.sky, 0.3)}
  ${T(150, 806, 'Offer', 26, { w: 700, fill: C.sky })}${T(150, 872, 'One side proposes', 52, { w: 700 })}${T(150, 932, 'something specific.', 52, { w: 700 })}
  ${R(960, 774, 810, 176, 28, '#FFFFFF', 'fill-opacity="0.07" stroke="#5BC8F5" stroke-opacity="0.3" stroke-width="2"')}
  ${T(996, 816, 'Example: a phone plan', 22, { w: 600, fill: C.mute })}
  ${T(996, 868, '“We will keep you connected for 12 months,', 31, { fill: '#E8F0FF' })}${T(996, 910, 'for 20 a month.”', 31, { fill: '#E8F0FF' })}
  ${T(996, 950, 'A clear offer says what, how much and for how long.', 24, { w: 600, fill: C.sky })}
  `, { unit: 'Unit 1 · What a contract is', step: 3, total: 8 });
}

// 3. Anatomy: a real contract page with colour-coded blocks, each tied to what it means
function anatomy() {
  const bar = (x, y, w) => R(x, y, w, 12, 6, C.line);
  const blocks = [
    { y: 316, h: 112, col: C.amber, title: 'Parties', sub: 'Who is making the promise', chip: 'Names and roles', cy: 372 },
    { y: 452, h: 116, col: C.green, title: 'Money', sub: 'The price, and when it is paid', chip: 'Amount, currency, dates', cy: 510 },
    { y: 592, h: 112, col: C.blue, title: 'Term', sub: 'How long it lasts', chip: 'Start, end, renewal', cy: 648 },
    { y: 728, h: 190, col: C.rose, title: 'Signatures', sub: 'Who agreed, and when', chip: 'Signers and dates', cy: 823 },
  ];
  const hl = blocks.map(b => R(124, b.y, 672, b.h, 14, b.col, 'fill-opacity="0.3"') + R(124, b.y, 8, b.h, 4, b.col)).join('');
  const calls = blocks.map((b, i) => {
    const y = 192 + i * 190;
    return `<path d="M804 ${b.cy} C 900 ${b.cy}, 900 ${y + 78}, 1000 ${y + 78}" fill="none" stroke="${b.col}" stroke-width="3" stroke-opacity="0.9"/><circle cx="804" cy="${b.cy}" r="7" fill="${b.col}"/><circle cx="1000" cy="${y + 78}" r="7" fill="${b.col}"/>
    ${glass(1010, y, 814, 156, 30, b.col, 0.55)}${R(1010, y + 28, 8, 100, 4, b.col)}
    ${T(1052, y + 66, b.title, 46, { w: 700 })}${T(1052, y + 110, b.sub, 29, { fill: C.soft })}
    ${R(1500, y + 54, 290, 48, 24, b.col, 'fill-opacity="0.2" stroke-opacity="0.7" stroke-width="2"')}${T(1645, y + 86, b.chip, 22, { w: 600, anchor: 'middle' })}`;
  }).join('');
  return frame(`
  <g filter="url(#shadow)">${R(96, 168, 720, 800, 30, C.paper)}${R(96, 168, 720, 100, 30, C.navy)}${R(96, 228, 720, 40, 0, C.navy)}
    ${T(136, 232, 'Service Agreement', 38, { w: 700 })}${T(780, 232, '1 March 2026', 24, { w: 600, fill: C.ice || '#C0EAFF', anchor: 'end' })}
    ${hl}
    ${T(150, 354, 'Between Harbor Print Ltd (the Supplier)', 25, { w: 600, fill: C.navy })}${T(150, 394, 'and Crumb &amp; Co. (the Customer)', 25, { w: 600, fill: C.navy })}
    ${T(150, 492, 'Price: 2,400 per quarter,', 25, { w: 600, fill: C.navy })}${bar(150, 520, 560)}${bar(150, 544, 400)}
    ${T(150, 632, 'Lasts 12 months and renews every year', 25, { w: 600, fill: C.navy })}${bar(150, 664, 520)}
    ${T(150, 770, 'Signed for the Supplier', 23, { w: 600, fill: C.navy })}${T(150, 862, 'Signed for the Customer', 23, { w: 600, fill: C.navy })}
    <path d="M420 770 q22 -44 40 -4 t46 -6 t52 4" fill="none" stroke="${C.navy}" stroke-width="4.5" stroke-linecap="round"/>
    <path d="M440 868 q26 -52 44 -4 t52 -4 t48 2" fill="none" stroke="${C.navy}" stroke-width="4.5" stroke-linecap="round"/>
    ${bar(150, 262 + 0, 0)}
  </g>
  ${calls}`, { unit: 'Unit 1 · What a contract is', step: 4, total: 8 });
}

// 4. A renewal slipping by: dates, a locked zone, and what it costs
function timeline() {
  const stat = (x, w, big, label, col, hot) => `<g ${hot ? 'filter="url(#shadow)"' : ''}>${glass(x, 760, w, 220, 34, col, hot ? 0.9 : 0.35)}${hot ? R(x, 760, w, 220, 34, col, 'fill-opacity="0.12"') : ''}
    ${T(x + 40, 872, big, 100, { w: 800, fill: hot ? col : '#FFFFFF' })}${T(x + 42, 930, label, 30, { fill: C.soft })}</g>`;
  return frame(`
  ${T(96, 215, 'How a renewal slips by', 84, { w: 800 })}${R(100, 244, 150, 8, 4, C.blue, 'filter="url(#glow)"')}
  ${T(100, 300, 'A 12 month software plan that renews on its own', 34, { fill: C.soft })}
  ${R(1060, 380, 700, 260, 30, C.rose, 'fill-opacity="0.18"')}${T(1410, 612, 'Locked in for another year', 28, { w: 600, fill: C.rose, anchor: 'middle' })}
  ${R(160, 380, 900, 260, 30, C.sky, 'fill-opacity="0.12"')}${T(610, 612, 'The contract is running', 28, { w: 600, fill: C.sky, anchor: 'middle' })}
  <line x1="160" y1="510" x2="1760" y2="510" stroke="#FFFFFF" stroke-opacity="0.25" stroke-width="6" stroke-linecap="round"/>
  <line x1="160" y1="510" x2="1060" y2="510" stroke="${C.sky}" stroke-width="6" stroke-linecap="round" filter="url(#glow)"/>
  <circle cx="160" cy="510" r="16" fill="${C.sky}" filter="url(#glow)"/>${T(160, 458, 'Signed', 26, { w: 700, anchor: 'middle' })}${T(160, 424, '1 March', 24, { fill: C.mute, anchor: 'middle' })}
  <path d="M1060 510 v-96" stroke="${C.amber}" stroke-width="4"/><path d="M1060 414 h88 l-18 24 l18 24 h-88z" fill="${C.amber}"/>${T(1060, 560, 'Last day to say no', 26, { w: 700, fill: C.amber, anchor: 'middle' })}${T(1060, 596, '30 December', 24, { fill: C.mute, anchor: 'middle' })}
  <circle cx="1060" cy="510" r="16" fill="${C.amber}" filter="url(#glow)"/>
  <circle cx="1560" cy="510" r="18" fill="${C.rose}" filter="url(#glow)"/><rect x="1546" y="496" width="28" height="22" rx="5" fill="#FFFFFF"/><path d="M1552 496 v-7 a8 8 0 0 1 16 0 v7" fill="none" stroke="#FFFFFF" stroke-width="4"/>
  ${T(1560, 458, 'Renews', 26, { w: 700, anchor: 'middle' })}${T(1560, 424, '28 February', 24, { fill: C.mute, anchor: 'middle' })}
  <path d="M1066 662 h488" stroke="${C.amber}" stroke-width="3" stroke-dasharray="3 10" stroke-linecap="round"/>${T(1310, 700, '60 days of notice needed', 26, { w: 600, fill: C.amber, anchor: 'middle' })}
  ${stat(96, 540, '12,000', 'Yearly price', '#FFFFFF', false)}${stat(660, 540, '+5%', 'Price rise allowed on renewal', C.amber, false)}${stat(1224, 600, '12,600', 'Paid if nobody acts', C.rose, true)}
  `, { unit: 'Unit 2 · Why contracts need managing', step: 2, total: 8 });
}

mkdirSync(new URL('./cards/', import.meta.url), { recursive: true });
// 5. A story moment: Lily reacts, and the thing she is looking at sits beside her
function lilyStory(face = 'smile') {
  const chip = (x, y, w, label, col) => R(x, y, w, 46, 23, col, 'fill-opacity="0.95"') + T(x + w / 2, y + 31, label, 22, { w: 700, fill: C.navy, anchor: 'middle' });
  return frame(`
  <circle cx="446" cy="560" r="340" fill="${C.sky}" fill-opacity="0.10"/>
  ${glass(96, 150, 700, 820, 40, C.sky, 0.35)}
  <g transform="translate(150 262) scale(0.86)">${lilyInner(face)}</g>
  ${R(150, 880, 330, 56, 28, C.navy, 'stroke="#5BC8F5" stroke-opacity="0.7" stroke-width="2"')}<circle cx="182" cy="908" r="8" fill="${C.green}"/>${T(204, 918, 'Lily · CLM analyst', 26, { w: 600 })}
  <g filter="url(#shadow)"><path d="M862 258 l-78 44 l78 18 z" fill="#FFFFFF"/>${R(850, 170, 974, 210, 40, '#FFFFFF')}</g>
  ${T(900, 262, 'So the price and the dates are', 52, { w: 700, fill: C.navy })}${T(900, 332, 'right here on the page?', 52, { w: 700, fill: C.navy })}
  <g filter="url(#shadow)">${R(850, 430, 974, 540, 30, C.paper)}${R(850, 430, 974, 90, 30, C.navy)}${R(850, 480, 974, 40, 0, C.navy)}
    ${T(890, 490, 'Service Agreement', 34, { w: 700 })}${T(1784, 490, '1 March 2026', 24, { w: 600, fill: '#C0EAFF', anchor: 'end' })}
    ${R(878, 552, 918, 86, 14, C.green, 'fill-opacity="0.35"')}${R(878, 552, 8, 86, 4, C.green)}${T(910, 604, 'Price: 2,400 per quarter, paid within 30 days', 29, { w: 600, fill: C.navy })}
    ${R(878, 666, 700, 12, 6, C.line)}${R(878, 692, 520, 12, 6, C.line)}
    ${R(878, 734, 918, 86, 14, C.blue, 'fill-opacity="0.25"')}${R(878, 734, 8, 86, 4, C.blue)}${T(910, 786, 'Lasts 12 months and renews every year', 29, { w: 600, fill: C.navy })}
    ${R(878, 848, 640, 12, 6, C.line)}${R(878, 874, 460, 12, 6, C.line)}${R(878, 900, 560, 12, 6, C.line)}
    ${chip(1650, 572, 130, 'Money', C.green)}${chip(1650, 754, 130, 'Term', C.sky)}
  </g>`, { unit: 'Unit 1 · What a contract is', step: 4, total: 8 });
}

function signTex() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="3400" height="500" viewBox="0 0 3400 500"><rect width="3400" height="500" fill="#071B4A"/>
  ${lockup(430, 84, 5.2, { dark: true, id: 'lkSign' })}${T(1900, 328, 'Academy', 234, { w: 600, fill: '#7DD3FC' })}</svg>`;
}

function badge() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><defs><radialGradient id="b" cx="35%" cy="30%" r="90%"><stop offset="0" stop-color="#1B5BC4"/><stop offset="1" stop-color="#0A255C"/></radialGradient></defs>
  <rect width="512" height="512" fill="url(#b)"/><circle cx="256" cy="256" r="236" fill="none" stroke="#5BC8F5" stroke-width="6"/><circle cx="256" cy="256" r="214" fill="none" stroke="#5BC8F5" stroke-opacity="0.4" stroke-width="2"/>
  ${cometMark(256, 236, 118, { dark: true, id: 'cmBadge' })}${T(256, 440, 'SPOTCLM', 44, { w: 800, anchor: 'middle', ls: 8 })}</svg>`;
}
function consoleTex() {
  const bars = Array.from({ length: 9 }, (_, i) => R(40 + i * 52, 220 - [60, 110, 80, 150, 100, 170, 90, 130, 70][i], 34, [60, 110, 80, 150, 100, 170, 90, 130, 70][i], 6, i % 3 === 0 ? C.sky : '#2F7BE8')).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="320" viewBox="0 0 512 320"><rect width="512" height="320" fill="#071A44"/>${R(24, 20, 220, 18, 9, C.sky, 'fill-opacity="0.8"')}${R(24, 50, 140, 12, 6, '#FFFFFF', 'fill-opacity="0.35"')}${bars}${R(24, 250, 464, 6, 3, C.sky, 'fill-opacity="0.5"')}${R(24, 272, 300, 6, 3, '#FFFFFF', 'fill-opacity="0.25"')}</svg>`;
}
const cards = { hook, needs, anatomy, timeline, lilystory: () => lilyStory('smile'), badge, console: consoleTex, sign: signTex };
for (const [name, fn] of Object.entries(cards)) {
  const svg = fn();
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: name === 'badge' ? 512 : name === 'console' ? 512 : name === 'sign' ? 3400 : 1920 }, font: { fontFiles: FONTS, loadSystemFonts: false, defaultFontFamily: 'Inter' } }).render().asPng();
  writeFileSync(new URL(`./cards/${name}.png`, import.meta.url), png);
  console.log('wrote', name, (png.length / 1024).toFixed(0) + ' KB');
}

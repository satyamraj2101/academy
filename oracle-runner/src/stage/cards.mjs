// Lesson cards for the big screen, as templates. A script gives each card its data; the engine fills the template and reveals parts on cue.
//   renderCard(card, st) -> SVG content for one 1920x1080 screen
//   st.r(id)   progress 0..1 of an item's appearance (items without their own cue appear with the card)
//   st.focus   id of the item being talked about right now (highlighted)
import { C, COLOR, T, R, glass, fx, ICONS, frame, esc } from './theme.mjs';
import { lilyInner } from './lily.mjs';
import { lockup } from '../video/brand.mjs';

const hook = (d, st) => {
  const lines = Array.from({ length: 9 }, (_, i) => R(1090, 330 + i * 52, [440, 480, 380, 470, 420, 480, 360, 450, 300][i], 14, 7, C.line)).join('');
  const paper = `<g transform="rotate(-5 1330 560)" filter="url(#shadow)">
    ${R(1050, 180, 560, 760, 30, C.paper)}${R(1050, 180, 560, 110, 30, C.navy)}${R(1050, 240, 560, 50, 0, C.navy)}
    ${T(1090, 252, d.paper?.heading || 'Service Agreement', 38, { w: 700 })}
    ${R(1076, 436, 508, 92, 12, C.amber, 'fill-opacity="0.38"')}${R(1076, 592, 508, 60, 12, C.sky, 'fill-opacity="0.35"')}${lines}
    <path d="M1096 880 q26 -62 46 -6 t52 -8 t60 2 t52 -10" fill="none" stroke="${C.navy}" stroke-width="5" stroke-linecap="round"/>
    <circle cx="1528" cy="850" r="44" fill="${C.sky}" stroke="#FFFFFF" stroke-width="5"/><path d="M1508 850 l14 15 l26 -30" fill="none" stroke="#FFFFFF" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  const chip = d.chip ? `<g transform="translate(-70 0) rotate(3 1010 840)" filter="url(#shadow)">${R(830, 760, 440, 160, 30, '#0A255C', 'stroke="#5BC8F5" stroke-opacity="0.7" stroke-width="2"')}
    ${T(866, 806, d.chip.label, 22, { w: 600, fill: C.sky })}${T(866, 856, d.chip.title, 46, { w: 700 })}${T(866, 896, d.chip.line, 28, { fill: C.soft })}</g>` : '';
  // the welcome: the SpotCLM logo, large, and who is speaking
  const welcome = `${lockup(96, 132, 2.1, { dark: true, id: 'lkWel' })}${T(660, 236, 'Academy', 58, { w: 600, fill: C.sky })}${T(100, 318, "Hello, I'm Soomy, your instructor", 34, { fill: C.soft })}`;
  const learn = (d.learn || []).slice(0, 3);
  const learnSvg = learn.length ? T(100, 744, 'IN THIS LESSON', 24, { w: 700, fill: C.sky, ls: 4 }) + learn.map((t, i) => fx(st.r('l' + (i + 1)),
    `<circle cx="120" cy="${796 + i * 58}" r="15" fill="${C.sky}" fill-opacity="0.22" stroke="${C.sky}" stroke-width="2"/><path d="M112 ${797 + i * 58} l6 7 l12 -14" fill="none" stroke="${C.sky}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>${T(152, 806 + i * 58, t, 38, { w: 600 })}`, { dx: -20 })).join('') : '';
  return frame(`
  <circle cx="1330" cy="560" r="400" fill="none" stroke="${C.sky}" stroke-opacity="0.22" stroke-width="2" stroke-dasharray="6 14"/>
  <circle cx="1330" cy="560" r="320" fill="none" stroke="${C.sky}" stroke-opacity="0.12" stroke-width="2"/>
  ${fx(st.r('welcome'), welcome, { dy: -16 })}
  ${fx(st.r('title'), T(96, 470, d.title1, 118, { w: 800 }) + T(96, 590, d.title2, 140, { w: 800, fill: C.sky }) + (learn.length ? '' : T(100, 670, d.subtitle || '', 46, { fill: C.soft })), { dy: 30 })}
  ${learnSvg}
  ${fx(st.r('paper'), paper, { dx: 60, dy: 20 })}${fx(st.r('chip'), chip, { dy: 30 })}`, d);
};

const steps = (d, st) => {
  const panels = d.panels || [];
  const focusId = st.focus && st.r(st.focus) > 0.2 ? st.focus : null;     // the detail strip waits for its card
  const pw = (1728 - (panels.length - 1) * 32) / panels.length;
  const cards = panels.map((p, i) => {
    const x = 96 + i * (pw + 32), on = p.id === focusId, y = on ? 290 : 310;
    return fx(st.r(p.id), `<g ${on ? 'filter="url(#shadow)"' : ''}>
      ${R(x, y, pw, 330, 34, on ? 'url(#active)' : 'url(#glass)', `stroke="${on ? C.sky : '#FFFFFF'}" stroke-opacity="${on ? 0.95 : 0.16}" stroke-width="${on ? 3 : 2}"`)}
      <circle cx="${x + 78}" cy="${y + 86}" r="46" fill="${C.sky}" fill-opacity="${on ? 0.28 : 0.14}" stroke="${C.sky}" stroke-opacity="0.6" stroke-width="2"/>${(ICONS[p.icon] || ICONS.doc)(x + 78, y + 86)}
      ${T(x + pw - 36, y + 62, '0' + (i + 1), 24, { w: 700, fill: on ? '#FFFFFF' : C.mute, anchor: 'end', op: 0.8 })}
      ${T(x + 36, y + 206, p.name, p.name.length > 11 ? 40 : 46, { w: 700 })}
      ${T(x + 36, y + 254, p.l1 || '', 27, { fill: on ? '#E4EEFF' : C.mute })}${T(x + 36, y + 290, p.l2 || '', 27, { fill: on ? '#E4EEFF' : C.mute })}</g>`, { dy: 26 });
  }).join('');
  const ghosts = panels.map((p, i) => `<g opacity="${(1 - st.r(p.id)).toFixed(2)}">${R(96 + i * (pw + 32), 310, pw, 330, 34, '#FFFFFF', 'fill-opacity="0.035" stroke="#FFFFFF" stroke-opacity="0.12" stroke-width="2" stroke-dasharray="10 12"')}${T(96 + i * (pw + 32) + pw - 36, 372, '0' + (i + 1), 24, { w: 700, fill: C.mute, anchor: 'end', op: 0.35 })}</g>`).join('');
  const nodes = panels.map((p, i) => { const on = p.id === focusId; return `<circle cx="${96 + i * (pw + 32) + pw / 2}" cy="690" r="${on ? 15 : 11}" fill="${on ? C.sky : '#0A255C'}" stroke="${C.sky}" stroke-width="3" ${on ? 'filter="url(#glow)"' : ''}/>`; }).join('');
  const dt = d.details?.[focusId];
  const detail = dt ? `${glass(96, 744, 1728, 236, 38, C.sky, 0.3)}
    ${T(150, 806, dt.label, 26, { w: 700, fill: C.sky })}${T(150, 872, dt.h1, 52, { w: 700 })}${T(150, 932, dt.h2 || '', 52, { w: 700 })}
    ${dt.example ? R(960, 774, 810, 196, 28, '#FFFFFF', 'fill-opacity="0.07" stroke="#5BC8F5" stroke-opacity="0.3" stroke-width="2"') + T(996, 816, dt.example.label, 22, { w: 600, fill: C.mute }) + T(996, 868, dt.example.l1, 31, { fill: '#E8F0FF' }) + T(996, 910, dt.example.l2 || '', 31, { fill: '#E8F0FF' }) + (dt.tip ? T(996, 950, dt.tip, 24, { w: 600, fill: C.sky }) : '') : ''}` : '';
  return frame(`
  ${fx(st.r('title'), T(96, 215, d.title, 84, { w: 800 }) + R(100, 244, 150, 8, 4, C.blue, 'filter="url(#glow)"'))}
  ${ghosts}${cards}<line x1="300" y1="690" x2="1620" y2="690" stroke="url(#beam)" stroke-width="4"/>${nodes}${detail}`, d);
};

const anatomy = (d, st) => {
  const blocks = d.blocks || [];
  let y = 316;
  const lay = blocks.map(b => { const h = 36 + 40 * (b.lines?.length || 1) + 16; const o = { ...b, y, h }; y += h + 22; return o; });
  const paper = lay.map(b => fx(st.r(b.id), `${R(124, b.y, 672, b.h, 14, COLOR[b.color] || C.sky, 'fill-opacity="0.3"')}${R(124, b.y, 8, b.h, 4, COLOR[b.color] || C.sky)}` +
    (b.lines || []).map((ln, i) => T(150, b.y + 46 + i * 40, ln, 25, { w: 600, fill: C.navy })).join(''), { dy: 14 })).join('');
  const slots = lay.map((b, i) => `<g opacity="${(1 - st.r(b.id)).toFixed(2)}">${R(124, b.y, 672, b.h, 14, '#CFDBEE', 'fill-opacity="0.55"')}${R(1010, 192 + i * 190, 814, 156, 30, '#FFFFFF', 'fill-opacity="0.03" stroke="#FFFFFF" stroke-opacity="0.12" stroke-width="2" stroke-dasharray="10 12"')}</g>`).join('');
  const calls = lay.map((b, i) => {
    const cy = 192 + i * 190, col = COLOR[b.color] || C.sky, mid = b.y + b.h / 2;
    return fx(st.r(b.id), `<path d="M804 ${mid} C 900 ${mid}, 900 ${cy + 78}, 1000 ${cy + 78}" fill="none" stroke="${col}" stroke-width="3" stroke-opacity="0.9"/><circle cx="804" cy="${mid}" r="7" fill="${col}"/><circle cx="1000" cy="${cy + 78}" r="7" fill="${col}"/>
      ${glass(1010, cy, 814, 156, 30, col, st.focus === b.id ? 0.95 : 0.55)}${R(1010, cy + 28, 8, 100, 4, col)}
      ${T(1052, cy + 66, b.title, 46, { w: 700 })}${T(1052, cy + 110, b.sub, 29, { fill: C.soft })}
      ${b.chip ? R(1500, cy + 54, 290, 48, 24, col, 'fill-opacity="0.2" stroke-opacity="0.7" stroke-width="2"') + T(1645, cy + 86, b.chip, 22, { w: 600, anchor: 'middle' }) : ''}`, { dx: 40, dy: 0 });
  }).join('');
  return frame(`
  <g filter="url(#shadow)">${R(96, 168, 720, 800, 30, C.paper)}${R(96, 168, 720, 100, 30, C.navy)}${R(96, 228, 720, 40, 0, C.navy)}
    ${T(136, 232, d.heading || 'Service Agreement', 38, { w: 700 })}${T(780, 232, d.date || '', 24, { w: 600, fill: C.ice, anchor: 'end' })}${paper}</g>${slots}${calls}`, d);
};

const timeline = (d, st) => {
  const X = (f) => 160 + f * 1600;
  const zones = (d.zones || []).map(z => R(X(z.from), 380, X(z.to) - X(z.from), 260, 30, COLOR[z.color] || C.sky, 'fill-opacity="0.14"') + T((X(z.from) + X(z.to)) / 2, 612, z.label, 28, { w: 600, fill: COLOR[z.color] || C.sky, anchor: 'middle' })).join('');
  const marks = (d.markers || []).map(m => {
    const x = X(m.x), col = COLOR[m.color] || C.sky;
    const flag = m.flag ? `<path d="M${x} 510 v-96" stroke="${col}" stroke-width="4"/><path d="M${x} 414 h88 l-18 24 l18 24 h-88z" fill="${col}"/>` : '';
    const lock = m.lock ? `<rect x="${x - 14}" y="496" width="28" height="22" rx="5" fill="#FFFFFF"/><path d="M${x - 8} 496 v-7 a8 8 0 0 1 16 0 v7" fill="none" stroke="#FFFFFF" stroke-width="4"/>` : '';
    const above = !m.below;
    return fx(st.r(m.id), `${flag}<circle cx="${x}" cy="510" r="16" fill="${col}" filter="url(#glow)"/>${lock}
      ${above ? T(x, 458, m.label, 26, { w: 700, anchor: 'middle', fill: m.flag ? C.amber : '#FFFFFF' }) + T(x, 424, m.date || '', 24, { fill: C.mute, anchor: 'middle' }) : T(x, 560, m.label, 26, { w: 700, fill: col, anchor: 'middle' }) + T(x, 596, m.date || '', 24, { fill: C.mute, anchor: 'middle' })}`, { dy: 12 });
  }).join('');
  const br = d.bracket ? fx(st.r('bracket'), `<path d="M${X(d.bracket.from) + 6} 662 h${X(d.bracket.to) - X(d.bracket.from) - 12}" stroke="${C.amber}" stroke-width="3" stroke-dasharray="3 10" stroke-linecap="round"/>${T((X(d.bracket.from) + X(d.bracket.to)) / 2, 700, d.bracket.label, 26, { w: 600, fill: C.amber, anchor: 'middle' })}`) : '';
  const n = (d.stats || []).length || 1, sw = (1728 - (n - 1) * 24) / n;
  const stats = (d.stats || []).map((s, i) => {
    const x = 96 + i * (sw + 24), col = COLOR[s.color] || '#FFFFFF';
    return fx(st.r(s.id), `<g ${s.hot ? 'filter="url(#shadow)"' : ''}>${glass(x, 760, sw, 220, 34, col, s.hot ? 0.9 : 0.35)}${s.hot ? R(x, 760, sw, 220, 34, col, 'fill-opacity="0.12"') : ''}
      ${T(x + 40, 872, s.big, n > 3 ? 84 : 100, { w: 800, fill: s.hot ? col : '#FFFFFF' })}${T(x + 42, 930, s.label, 30, { fill: C.soft })}</g>`, { dy: 24 });
  }).join('');
  return frame(`
  ${fx(st.r('title'), T(96, 215, d.title, 84, { w: 800 }) + R(100, 244, 150, 8, 4, C.blue, 'filter="url(#glow)"') + (d.subtitle ? T(100, 300, d.subtitle, 34, { fill: C.soft }) : ''))}
  ${zones}<line x1="160" y1="510" x2="1760" y2="510" stroke="#FFFFFF" stroke-opacity="0.25" stroke-width="6" stroke-linecap="round"/>${marks}${br}${stats}`, d);
};

const story = (d, st) => {
  const rows = d.paper?.rows || [];
  const rowSvg = rows.map((r, i) => {
    const y = 552 + i * 182, col = COLOR[r.color] || C.sky;
    return `<g opacity="${(1 - st.r(r.id)).toFixed(2)}">${R(878, y, 918, 86, 14, '#CFDBEE', 'fill-opacity="0.55"')}</g>` + fx(st.r(r.id), `${R(878, y, 918, 86, 14, col, 'fill-opacity="0.3"')}${R(878, y, 8, 86, 4, col)}${T(910, y + 52, r.text, 29, { w: 600, fill: C.navy })}
      ${R(878, y + 114, 700, 12, 6, C.line)}${R(878, y + 140, 520, 12, 6, C.line)}${r.chip ? R(1650, y + 20, 130, 46, 23, col, 'fill-opacity="0.95"') + T(1715, y + 51, r.chip, 22, { w: 700, fill: C.navy, anchor: 'middle' }) : ''}`, { dy: 14 });
  }).join('');
  const sp = st.lilySpeak || 0, la = st.lilyAmp || 0, tt = st.t || 0;
  const bars = sp > 0.02 ? [0, 1, 2].map(i => R(500 + i * 14, 906 - (8 + 22 * la * (0.6 + 0.4 * Math.sin(tt * 14 + i * 1.7))), 8, 8 + 22 * la * (0.6 + 0.4 * Math.sin(tt * 14 + i * 1.7)) + 6, 4, C.sky)).join('') : '';
  const ring = sp > 0.02 ? `<rect x="88" y="142" width="716" height="836" rx="46" fill="none" stroke="${C.sky}" stroke-width="${(4 + 5 * la).toFixed(1)}" stroke-opacity="${(0.35 + 0.65 * sp).toFixed(2)}" filter="url(#glow)"/>` : '';
  const text = String(d.line || ''), n0 = text.length;
  const fs = n0 <= 84 ? 46 : n0 <= 120 ? 38 : 32, cpl = n0 <= 84 ? 31 : n0 <= 120 ? 38 : 45, lh = Math.round(fs * 1.35);   // longer questions use smaller text so none of it is cut
  const bl = []; { let cur = ''; for (const w of text.split(' ')) { if (cur && (cur + ' ' + w).length > cpl) { bl.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; } if (cur) bl.push(cur); }
  const bh = Math.round(fs * 1.6) + (bl.length - 1) * lh + 48;
  const bubbleGlow = sp > 0.02 ? `<rect x="850" y="170" width="974" height="${bh}" rx="40" fill="none" stroke="${C.sky}" stroke-width="7" stroke-opacity="${sp.toFixed(2)}" filter="url(#glow)"/>` : '';
  return frame(`
  <circle cx="446" cy="560" r="340" fill="${C.sky}" fill-opacity="0.10"/>
  ${glass(96, 150, 700, 820, 40, C.sky, 0.35)}
  ${ring}<g transform="translate(446 560) scale(${(1 + 0.012 * la * sp).toFixed(4)}) translate(-446 -560)"><g transform="translate(150 262) scale(0.86)">${lilyInner(st.lilyFace || d.lily?.face || 'smile')}</g></g>
  ${R(150, 880, 330, 56, 28, C.navy, 'stroke="#5BC8F5" stroke-opacity="0.7" stroke-width="2"')}<circle cx="182" cy="908" r="8" fill="${C.green}"/>${T(204, 918, 'Lily · CLM analyst', 26, { w: 600 })}${bars}
  ${fx(st.r('bubble'), `<g filter="url(#shadow)"><path d="M862 258 l-78 44 l78 18 z" fill="#FFFFFF"/>${R(850, 170, 974, bh, 40, '#FFFFFF')}</g>${bl.map((l, i) => T(900, 170 + Math.round(fs * 1.6) + i * lh, l, fs, { w: 700, fill: C.navy })).join('')}${bubbleGlow}`, { dx: -30, dy: 0 })}
  <g filter="url(#shadow)">${R(850, 430, 974, 540, 30, C.paper)}${R(850, 430, 974, 90, 30, C.navy)}${R(850, 480, 974, 40, 0, C.navy)}
    ${T(890, 490, d.paper?.heading || 'Service Agreement', 34, { w: 700 })}${T(1784, 490, d.paper?.date || '', 24, { w: 600, fill: C.ice, anchor: 'end' })}${rowSvg}</g>`, d);
};

const quiz = (d, st) => {
  const q = st.quiz || { think: 0, reveal: 0, answer: -1 };
  const words = String(d.question || '').split(' '), lines = []; let cur = '';
  for (const w of words) { if (cur && (cur + ' ' + w).length > 44) { lines.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; }
  if (cur) lines.push(cur);
  const qh = lines.length * 76, top = 190;
  const rows = (d.options || []).map((o, i) => {
    const y = top + qh + 70 + i * 132, right = q.reveal > 0.01 && i === q.answer, wrong = q.reveal > 0.01 && i !== q.answer;
    const col = right ? C.green : C.sky;
    return fx(st.r('o' + i), `<g opacity="${wrong ? (1 - 0.55 * q.reveal).toFixed(2) : 1}">${R(96, y, 1728, 108, 30, right ? C.green : 'url(#glass)', right ? `fill-opacity="${(0.16 + 0.1 * q.reveal).toFixed(2)}" stroke="${C.green}" stroke-width="3"` : 'stroke="#FFFFFF" stroke-opacity="0.18" stroke-width="2"')}
      <circle cx="170" cy="${y + 54}" r="34" fill="${right ? C.green : C.sky}" fill-opacity="${right ? 1 : 0.2}" stroke="${col}" stroke-width="2"/>${right ? `<path d="M154 ${y + 56} l12 13 l22 -26" fill="none" stroke="${C.navy}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>` : T(170, y + 66, 'ABC'[i], 34, { w: 700, anchor: 'middle' })}
      ${T(240, y + 70, o, o.length > 48 ? 34 : 40, { w: right ? 700 : 600 })}</g>`, { dy: 18 });
  }).join('');
  const barY = top + qh + 70 + 3 * 132 + 8;
  const timer = q.reveal < 0.01 ? R(96, barY, 1728, 8, 4, '#FFFFFF', 'fill-opacity="0.12"') + R(96, barY, 1728 * Math.max(0.02, 1 - q.think), 8, 4, C.amber, 'filter="url(#glow)"') + T(96, barY + 44, 'Take your time and think it through', 26, { fill: C.mute }) : '';
  return frame(`
  ${fx(st.r('title'), R(96, 130, 214, 48, 24, C.amber, 'fill-opacity="0.2" stroke="#F2B134" stroke-opacity="0.8" stroke-width="2"') + T(203, 163, 'Quick check', 25, { w: 700, fill: C.amber, anchor: 'middle' }) + lines.map((l, i) => T(96, top + 62 + i * 76, l, 64, { w: 800 })).join(''))}
  ${rows}${timer}`, d);
};

// A key idea: the term, its plain-words meaning, an example and why it matters. Used whenever Soomy defines something.
const wrap = (text, cpl) => { const out = []; let cur = ''; for (const w of String(text || '').split(' ')) { if (cur && (cur + ' ' + w).length > cpl) { out.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; } if (cur) out.push(cur); return out; };
const define = (d, st) => {
  const big = String(d.term || '').length <= 8 ? 190 : String(d.term || '').length <= 12 ? 140 : 100;
  const mean = wrap(d.meaning, 34).slice(0, 4);
  const box = (y, h, label, color, lines) => glass(1010, y, 814, h, 34, color, 0.4) + R(1010, y + 30, 8, h - 60, 4, color)
    + T(1054, y + 56, label, 24, { w: 700, fill: color, ls: 3 }) + lines.map((l, i) => T(1054, y + 112 + i * 52, l, 40, { w: 500 })).join('');
  const ex = d.example ? [d.example.l1, d.example.l2].filter(Boolean) : [];
  const why = d.why ? wrap(d.why, 36).slice(0, 3) : [];
  return frame(`
  ${fx(st.r('term'), R(96, 140, 190, 50, 25, C.amber, 'fill-opacity="0.2" stroke="#F2B134" stroke-opacity="0.8" stroke-width="2"') + T(191, 174, 'KEY IDEA', 24, { w: 700, fill: C.amber, anchor: 'middle', ls: 3 })
    + T(96, 360, d.term, big, { w: 800, fill: C.sky }) + (d.full ? T(100, 430, d.full, 50, { w: 700 }) : ''), { dy: 24 })}
  ${fx(st.r('meaning'), T(100, 540, 'IN PLAIN WORDS', 24, { w: 700, fill: C.mute, ls: 3 }) + mean.map((l, i) => T(100, 606 + i * 64, l, 52, { w: 500 })).join(''), { dy: 22 })}
  ${ex.length ? fx(st.r('example'), box(150, 330, d.example.label || 'EXAMPLE', C.sky, ex), { dx: 40 }) : ''}
  ${why.length ? fx(st.r('why'), box(ex.length ? 520 : 150, 330, 'WHY IT MATTERS', C.green, why), { dx: 40 }) : ''}`, d);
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
    if (p.id === 'lily') pic = `<g transform="translate(${cx - 124} 300) scale(0.38)">${lilyInner(st.lilyFace || 'smile')}</g>`;
    else if (a && st.sprites?.[a.key]) pic = `<svg x="${cx - 150}" y="290" width="300" height="300" viewBox="${a.crop}" overflow="hidden"><image href="${st.sprites[a.key]}" width="${a.w || 1600}" height="${a.h || 1600}"/></svg>`;
    else pic = `<circle cx="${cx}" cy="440" r="120" fill="${C.sky}" fill-opacity="0.2"/>`;
    const on = st.focus === p.id;
    return fx(st.r(p.id), `${glass(x, 250, w, 700, 36, on ? C.sky : '#FFFFFF', on ? 0.9 : 0.18)}<circle cx="${cx}" cy="440" r="168" fill="${C.sky}" fill-opacity="0.10"/>${pic}
      ${T(cx, 654, p.name, 60, { w: 800, anchor: 'middle' })}${T(cx, 702, p.role, 28, { w: 600, fill: C.sky, anchor: 'middle' })}
      ${wrap(p.help, Math.floor(w / 19)).slice(0, 4).map((l, k) => T(cx, 766 + k * 44, l, 34, { fill: '#E8F0FF', anchor: 'middle' })).join('')}`, { dy: 26 });
  }).join('');
  return frame(`
  ${fx(st.r('title'), T(96, 215, d.title || 'Meet your classroom', 84, { w: 800 }) + R(100, 244, 150, 8, 4, C.blue, 'filter="url(#glow)"'))}
  ${tiles}`, d);
};

export const CARDS = { hook, steps, anatomy, timeline, story, quiz, define, cast };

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
    case 'quiz': return ['title', 'o0', 'o1', 'o2'];
    default: return [];
  }
}

export function renderCard(card, st) {
  const fn = CARDS[card.type];
  if (!fn) throw new Error(`Unknown card type "${card.type}"`);
  // frame() takes (inner, meta); cards pass their data object so unit and step can come with it
  const data = { unit: st.unit, step: st.step, total: st.total, ...(card.data || {}) };
  return fn(data, st);
}
export { esc };

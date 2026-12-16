// Lesson cards for the big screen, as templates. A script gives each card its data; the engine fills the template and reveals parts on cue.
//   renderCard(card, st) -> SVG content for one 1920x1080 screen
//   st.r(id)   progress 0..1 of an item's appearance (items without their own cue appear with the card)
//   st.focus   id of the item being talked about right now (highlighted)
import { C, COLOR, T, R, glass, fx, ICONS, frame, esc } from './theme.mjs';
import { lilyInner } from './lily.mjs';
import { lockup } from '../video/brand.mjs';
import { fitLine, fitParagraph, collectOverflows } from './measure.mjs';
import { S, sheet, greek, signature, contractPage, P, pageH, SERIF } from './paper.mjs';

// text that is made to fit its box: it shrinks a little, and if it still does not fit the overflow is reported (see overflowsOfScene)
const TF = (x, y, s, size, o = {}) => { const f = fitLine(s, size, o.w ?? 400, o.maxW, o.min ?? 0.78); return T(x, y, f.text, f.size, o); };

const hook = (d, st) => {
  // a contract page, tilted a little on the desk: serif title, a rule, faint ordinary wording with two highlighter marks, a signature
  const g = greek(1090, 352, 480, 12, 19, { op: 0.55 });
  const paper = `<g transform="rotate(-5 1330 560)">${sheet(1050, 180, 560, pageH(560))}
    ${S(1330, 262, String(d.paper?.heading || 'Service Agreement').toUpperCase(), 30, { w: 600, anchor: 'middle', ls: 2 })}
    <line x1="1090" y1="288" x2="1570" y2="288" stroke="${P.rule}" stroke-width="2"/><line x1="1090" y1="293" x2="1570" y2="293" stroke="${P.rule}" stroke-width="1"/>
    ${R(1080, 388, 500, 56, 5, C.amber, 'fill-opacity="0.38"')}${R(1080, 520, 500, 30, 5, C.sky, 'fill-opacity="0.35"')}${g.svg}
    ${signature(1096, 842, 150)}<line x1="1090" y1="858" x2="1300" y2="858" stroke="${P.ink}" stroke-width="1.5"/>
    <circle cx="1528" cy="838" r="40" fill="${C.sky}" stroke="#FFFFFF" stroke-width="5"/><path d="M1509 838 l13 14 l24 -29" fill="none" stroke="#FFFFFF" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  const chip = d.chip ? `<g transform="translate(-70 0) rotate(3 1010 840)" filter="url(#shadow)">${R(830, 760, 440, 160, 30, '#0A255C', 'stroke="#5BC8F5" stroke-opacity="0.7" stroke-width="2"')}
    ${TF(866, 806, d.chip.label, 22, { w: 600, fill: C.sky, maxW: 380 })}${TF(866, 856, d.chip.title, 46, { w: 700, maxW: 380 })}${TF(866, 896, d.chip.line, 28, { fill: C.soft, maxW: 380 })}</g>` : '';
  // a picture of the idea, in a white photo frame, in place of the paper
  const photo = d.imageUri ? `<g transform="rotate(-4 1330 560)" filter="url(#shadow)">${R(1050, 180, 580, 730, 30, '#FFFFFF')}<clipPath id="phclip"><rect x="1072" y="202" width="536" height="686" rx="20"/></clipPath><image href="${d.imageUri}" x="1072" y="202" width="536" height="686" preserveAspectRatio="xMidYMid slice" clip-path="url(#phclip)"/></g>` : '';
  // the welcome: the SpotCLM logo, large, and who is speaking
  const welcome = `${lockup(96, 132, 2.1, { dark: true, id: 'lkWel' })}${T(660, 236, 'Academy', 58, { w: 600, fill: C.sky })}${T(100, 318, "Hello, I'm Soomy, your instructor", 34, { fill: C.soft })}`;
  const learn = (d.learn || []).slice(0, 3);
  const learnSvg = learn.length ? T(100, 744, 'IN THIS LESSON', 24, { w: 700, fill: C.sky, ls: 4 }) + learn.map((t, i) => fx(st.r('l' + (i + 1)),
    `<circle cx="120" cy="${796 + i * 58}" r="15" fill="${C.sky}" fill-opacity="0.22" stroke="${C.sky}" stroke-width="2"/><path d="M112 ${797 + i * 58} l6 7 l12 -14" fill="none" stroke="${C.sky}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>${TF(152, 806 + i * 58, t, 38, { w: 600, maxW: 860 })}`, { dx: -20 })).join('') : '';
  return frame(`
  <circle cx="1330" cy="560" r="400" fill="none" stroke="${C.sky}" stroke-opacity="0.22" stroke-width="2" stroke-dasharray="6 14"/>
  <circle cx="1330" cy="560" r="320" fill="none" stroke="${C.sky}" stroke-opacity="0.12" stroke-width="2"/>
  ${fx(st.r('welcome'), welcome, { dy: -16 })}
  ${fx(st.r('title'), TF(96, 470, d.title1, 118, { w: 800, maxW: 940 }) + TF(96, 590, d.title2, 140, { w: 800, fill: C.sky, maxW: 940 }) + (d.subtitle ? TF(100, 668, d.subtitle, learn.length ? 38 : 46, { fill: C.soft, maxW: 900 }) : ''), { dy: 30 })}
  ${learnSvg}
  ${fx(st.r('paper'), d.imageUri ? photo : paper, { dx: 60, dy: 20 })}${fx(st.r('chip'), chip, { dy: 30 })}`, d);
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
      ${TF(x + 36, y + 206, p.name, p.name.length > 11 ? 40 : 46, { w: 700, maxW: pw - 72 })}
      ${TF(x + 36, y + 256, p.l1 || '', 30, { fill: on ? '#E4EEFF' : C.mute, maxW: pw - 72 })}${TF(x + 36, y + 296, p.l2 || '', 30, { fill: on ? '#E4EEFF' : C.mute, maxW: pw - 72 })}</g>`, { dy: 26 });
  }).join('');
  const nodes = panels.map((p, i) => { const on = p.id === focusId; return `<circle cx="${96 + i * (pw + 32) + pw / 2}" cy="690" r="${on ? 15 : 11}" fill="${on ? C.sky : '#0A255C'}" stroke="${C.sky}" stroke-width="3" ${on ? 'filter="url(#glow)"' : ''}/>`; }).join('');
  const dt = d.details?.[focusId];
  const detail = dt ? `${glass(96, 744, 1728, 236, 38, C.sky, 0.3)}
    ${TF(150, 806, dt.label, 26, { w: 700, fill: C.sky, maxW: 780 })}${TF(150, 872, dt.h1, 52, { w: 700, maxW: 780 })}${TF(150, 932, dt.h2 || '', 52, { w: 700, maxW: 780 })}
    ${dt.example ? R(960, 774, 810, 196, 28, '#FFFFFF', 'fill-opacity="0.07" stroke="#5BC8F5" stroke-opacity="0.3" stroke-width="2"') + TF(996, 816, dt.example.label, 22, { w: 600, fill: C.mute, maxW: 740 }) + TF(996, 868, dt.example.l1, 31, { fill: '#E8F0FF', maxW: 740 }) + TF(996, 910, dt.example.l2 || '', 31, { fill: '#E8F0FF', maxW: 740 }) + (dt.tip ? TF(996, 950, dt.tip, 24, { w: 600, fill: C.sky, maxW: 740 }) : '') : ''}` : '';
  return frame(`
  ${fx(st.r('title'), TF(96, 215, d.title, 84, { w: 800, maxW: 1500 }) + R(100, 244, 150, 8, 4, C.blue, 'filter="url(#glow)"'))}
  ${cards}<line x1="300" y1="690" x2="1620" y2="690" stroke="url(#beam)" stroke-width="4"/>${nodes}${detail}`, d);
};

const anatomy = (d, st) => {
  const blocks = d.blocks || [];
  const pg = contractPage(d, st, { x: 146, y: 168, w: 620 });            // a real contract page; each block is a clause, with a tab on the page edge
  const calls = blocks.map((b, i) => {
    const cy = 192 + i * 190, col = COLOR[b.color] || C.sky, a = pg.anchors[b.id] || { x: 786, y: 560 }, mid = a.y;
    return fx(st.r(b.id), `<path d="M${a.x + 10} ${mid} C 900 ${mid}, 900 ${cy + 78}, 1000 ${cy + 78}" fill="none" stroke="${col}" stroke-width="3" stroke-opacity="0.9"/><circle cx="${a.x + 10}" cy="${mid}" r="7" fill="${col}"/><circle cx="1000" cy="${cy + 78}" r="7" fill="${col}"/>
      ${glass(1010, cy, 814, 156, 30, col, st.focus === b.id ? 0.95 : 0.55)}${R(1010, cy + 28, 8, 100, 4, col)}
      ${TF(1052, cy + 66, b.title, 46, { w: 700, maxW: b.chip ? 420 : 740 })}${TF(1052, cy + 110, b.sub, 29, { fill: C.soft, maxW: b.chip ? 420 : 740 })}
      ${b.chip ? R(1500, cy + 54, 290, 48, 24, col, 'fill-opacity="0.2" stroke-opacity="0.7" stroke-width="2"') + TF(1645, cy + 86, b.chip, 22, { w: 600, anchor: 'middle', maxW: 250 }) : ''}`, { dx: 40, dy: 0 });
  }).join('');
  return frame(`${pg.svg}${calls}`, d);
};

const timeline = (d, st) => {
  const X = (f) => 160 + f * 1600;
  const zones = (d.zones || []).map(z => R(X(z.from), 380, X(z.to) - X(z.from), 260, 30, COLOR[z.color] || C.sky, 'fill-opacity="0.14"') + TF((X(z.from) + X(z.to)) / 2, 612, z.label, 28, { w: 600, fill: COLOR[z.color] || C.sky, anchor: 'middle', maxW: Math.max(120, X(z.to) - X(z.from) - 30) })).join('');
  const marks = (d.markers || []).map(m => {
    const x = X(m.x), col = COLOR[m.color] || C.sky;
    const flag = m.flag ? `<path d="M${x} 510 v-96" stroke="${col}" stroke-width="4"/><path d="M${x} 414 h88 l-18 24 l18 24 h-88z" fill="${col}"/>` : '';
    const lock = m.lock ? `<rect x="${x - 14}" y="496" width="28" height="22" rx="5" fill="#FFFFFF"/><path d="M${x - 8} 496 v-7 a8 8 0 0 1 16 0 v7" fill="none" stroke="#FFFFFF" stroke-width="4"/>` : '';
    const above = !m.below;
    return fx(st.r(m.id), `${flag}<circle cx="${x}" cy="510" r="16" fill="${col}" filter="url(#glow)"/>${lock}
      ${above ? TF(x, 458, m.label, 26, { w: 700, anchor: 'middle', fill: m.flag ? C.amber : '#FFFFFF', maxW: 320 }) + TF(x, 424, m.date || '', 24, { fill: C.mute, anchor: 'middle', maxW: 320 }) : TF(x, 560, m.label, 26, { w: 700, fill: col, anchor: 'middle', maxW: 320 }) + TF(x, 596, m.date || '', 24, { fill: C.mute, anchor: 'middle', maxW: 320 })}`, { dy: 12 });
  }).join('');
  const br = d.bracket ? fx(st.r('bracket'), `<path d="M${X(d.bracket.from) + 6} 662 h${X(d.bracket.to) - X(d.bracket.from) - 12}" stroke="${C.amber}" stroke-width="3" stroke-dasharray="3 10" stroke-linecap="round"/>${T((X(d.bracket.from) + X(d.bracket.to)) / 2, 700, d.bracket.label, 26, { w: 600, fill: C.amber, anchor: 'middle' })}`) : '';
  const n = (d.stats || []).length || 1, sw = (1728 - (n - 1) * 24) / n;
  const stats = (d.stats || []).map((s, i) => {
    const x = 96 + i * (sw + 24), col = COLOR[s.color] || '#FFFFFF';
    return fx(st.r(s.id), `<g ${s.hot ? 'filter="url(#shadow)"' : ''}>${glass(x, 760, sw, 220, 34, col, s.hot ? 0.9 : 0.35)}${s.hot ? R(x, 760, sw, 220, 34, col, 'fill-opacity="0.12"') : ''}
      ${TF(x + 40, 872, s.big, n > 3 ? 84 : 100, { w: 800, fill: s.hot ? col : '#FFFFFF', maxW: sw - 80 })}${TF(x + 42, 930, s.label, 30, { fill: C.soft, maxW: sw - 84 })}</g>`, { dy: 24 });
  }).join('');
  return frame(`
  ${fx(st.r('title'), TF(96, 215, d.title, 84, { w: 800, maxW: 1500 }) + R(100, 244, 150, 8, 4, C.blue, 'filter="url(#glow)"') + (d.subtitle ? TF(100, 300, d.subtitle, 34, { fill: C.soft, maxW: 1500 }) : ''))}
  ${zones}<line x1="160" y1="510" x2="1760" y2="510" stroke="#FFFFFF" stroke-opacity="0.25" stroke-width="6" stroke-linecap="round"/>${marks}${br}${stats}`, d);
};

const story = (d, st) => {
  const rows = d.paper?.rows || [];
  // the page rises from the bottom of the area: only its top part is seen, as a document lying on the desk
  let ry = 580;
  const rowSvg = rows.map((r, i) => {
    const col = COLOR[r.color] || C.sky, p = fitParagraph(r.text, [30, 28, 26], 400, r.chip ? 600 : 740, 2, SERIF), lh = Math.round(p.size * 1.4), bh = 26 + p.lines.length * lh + 14;
    const y = ry; ry += bh + 78;
    return fx(st.r(r.id), `${R(934, y - 6, 814, bh + 12, 0, P.page)}${R(938, y, 806, bh, 5, col, 'fill-opacity="0.32"')}${R(938, y, 6, bh, 3, col)}${p.lines.map((l, k) => S(956, y + 12 + p.size + k * lh, l, p.size)).join('')}
      ${r.chip ? R(1604, y + (bh - 40) / 2, 124, 40, 20, col, 'fill-opacity="0.95"') + T(1666, y + (bh - 40) / 2 + 28, r.chip, 20, { w: 700, fill: P.ink, anchor: 'middle' }) : ''}`, { dy: 14 });
  }).join('');
  const sp = st.lilySpeak || 0, la = st.lilyAmp || 0, tt = st.t || 0;
  const bars = sp > 0.02 ? [0, 1, 2].map(i => R(500 + i * 14, 906 - (8 + 22 * la * (0.6 + 0.4 * Math.sin(tt * 14 + i * 1.7))), 8, 8 + 22 * la * (0.6 + 0.4 * Math.sin(tt * 14 + i * 1.7)) + 6, 4, C.sky)).join('') : '';
  const ring = sp > 0.02 ? `<rect x="88" y="142" width="716" height="836" rx="46" fill="none" stroke="${C.sky}" stroke-width="${(4 + 5 * la).toFixed(1)}" stroke-opacity="${(0.35 + 0.65 * sp).toFixed(2)}" filter="url(#glow)"/>` : '';
  const fp = fitParagraph(String(d.line || ''), [46, 42, 38, 34, 30], 700, 874, 3), fs = fp.size, bl = fp.lines, lh = Math.round(fs * 1.35);   // the question is always shown whole: smaller text, never cut
  const bh = Math.round(fs * 1.6) + (bl.length - 1) * lh + 48;
  const bubbleGlow = sp > 0.02 ? `<rect x="850" y="170" width="974" height="${bh}" rx="40" fill="none" stroke="${C.sky}" stroke-width="7" stroke-opacity="${sp.toFixed(2)}" filter="url(#glow)"/>` : '';
  return frame(`
  <circle cx="446" cy="560" r="340" fill="${C.sky}" fill-opacity="0.10"/>
  ${glass(96, 150, 700, 820, 40, C.sky, 0.35)}
  ${ring}<g transform="translate(446 560) scale(${(1 + 0.012 * la * sp).toFixed(4)}) translate(-446 -560)"><g transform="translate(150 262) scale(0.86)">${lilyInner(st.lilyFace || d.lily?.face || 'smile', st.asker?.look)}</g></g>
  ${R(150, 880, 330, 56, 28, C.navy, 'stroke="#5BC8F5" stroke-opacity="0.7" stroke-width="2"')}<circle cx="182" cy="908" r="8" fill="${C.green}"/>${T(204, 918, `${st.asker?.name || 'Lily'} · ${st.asker?.role || 'CLM analyst'}`, 26, { w: 600 })}${bars}
  ${fx(st.r('bubble'), `<g filter="url(#shadow)"><path d="M862 258 l-78 44 l78 18 z" fill="#FFFFFF"/>${R(850, 170, 974, bh, 40, '#FFFFFF')}</g>${bl.map((l, i) => T(900, 170 + Math.round(fs * 1.6) + i * lh, l, fs, { w: 700, fill: C.navy })).join('')}${bubbleGlow}`, { dx: -30, dy: 0 })}
  <clipPath id="stpage"><rect x="850" y="430" width="974" height="540"/></clipPath>
  <g clip-path="url(#stpage)">${sheet(907, 452, 860, pageH(860))}
    ${S(1337, 508, String(d.paper?.heading || 'Service Agreement').toUpperCase(), 28, { w: 600, anchor: 'middle', ls: 2 })}${d.paper?.date ? S(1337, 540, d.paper.date, 21, { anchor: 'middle', i: true, fill: P.soft }) : ''}
    <line x1="947" y1="556" x2="1727" y2="556" stroke="${P.rule}" stroke-width="2"/>${greek(950, 600, 780, 9, 20, { op: 0.42, seed: 1 }).svg}${rowSvg}</g>`, d);
};

// A question scene. The video says only "Quiz time" and waits; the question, the options and the answer are drawn by the player from the lesson's data
// (so they can be edited later without making the video again). Nothing here depends on, or gives away, the answer.
const quiz = (d, st) => {
  const left = 1 - (st.quiz?.think || 0), C0 = 2 * Math.PI * 150;
  return frame(`
  ${fx(st.r('title'), `<circle cx="960" cy="470" r="230" fill="${C.sky}" fill-opacity="0.07"/>
    <circle cx="960" cy="470" r="150" fill="none" stroke="#FFFFFF" stroke-opacity="0.14" stroke-width="14"/>
    <circle cx="960" cy="470" r="150" fill="none" stroke="${C.amber}" stroke-width="14" stroke-linecap="round" stroke-dasharray="${(C0 * Math.max(0.02, left)).toFixed(1)} ${C0.toFixed(1)}" transform="rotate(-90 960 470)" filter="url(#glow)"/>
    ${T(960, 520, '?', 150, { w: 800, fill: C.amber, anchor: 'middle' })}
    ${T(960, 800, 'Quiz time', 120, { w: 800, anchor: 'middle' })}
    ${T(960, 884, 'Think about it, then answer on your screen.', 44, { fill: C.soft, anchor: 'middle' })}`, { dy: 20 })}`, d);
};

// A key idea: the term, its plain-words meaning, an example and why it matters. Used whenever Soomy defines something.
const wrap = (text, cpl) => { const out = []; let cur = ''; for (const w of String(text || '').split(' ')) { if (cur && (cur + ' ' + w).length > cpl) { out.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; } if (cur) out.push(cur); return out; };
const define = (d, st) => {
  const big = String(d.term || '').length <= 8 ? 190 : String(d.term || '').length <= 12 ? 140 : 100;
  const mp = fitParagraph(d.meaning, [52, 48, 44, 40], 500, 870, 4), mean = mp.lines;
  const box = (y, h, label, color, lines) => glass(1010, y, 814, h, 34, color, 0.4) + R(1010, y + 30, 8, h - 60, 4, color)
    + T(1054, y + 56, label, 24, { w: 700, fill: color, ls: 3 }) + lines.map((l, i) => TF(1054, y + 112 + i * 52, l, 40, { w: 500, maxW: 740 })).join('');
  const img = d.imageUri, ex = d.example ? [d.example.l1, d.example.l2].filter(Boolean) : [];
  const why = d.why ? fitParagraph(d.why, [40, 36, 32], 500, 740, img ? 2 : 3).lines : [];
  const picture = img ? `${R(1010, 150, 814, 330, 34, '#FFFFFF', 'fill-opacity="0.06"')}<clipPath id="dclip"><rect x="1012" y="152" width="810" height="326" rx="32"/></clipPath><image href="${img}" x="1012" y="152" width="810" height="326" preserveAspectRatio="xMidYMid slice" clip-path="url(#dclip)"/>${R(1010, 150, 814, 330, 34, 'none', 'stroke="#5BC8F5" stroke-opacity="0.5" stroke-width="2"')}` : '';
  return frame(`
  ${fx(st.r('term'), R(96, 140, 190, 50, 25, C.amber, 'fill-opacity="0.2" stroke="#F2B134" stroke-opacity="0.8" stroke-width="2"') + T(191, 174, 'KEY IDEA', 24, { w: 700, fill: C.amber, anchor: 'middle', ls: 3 })
    + TF(96, 360, d.term, big, { w: 800, fill: C.sky, maxW: 880 }) + (d.full ? TF(100, 430, d.full, 50, { w: 700, maxW: 880 }) : ''), { dy: 24 })}
  ${fx(st.r('meaning'), T(100, 540, 'IN PLAIN WORDS', 24, { w: 700, fill: C.mute, ls: 3 }) + mean.map((l, i) => T(100, 606 + i * Math.round(mp.size * 1.23), l, mp.size, { w: 500 })).join(''), { dy: 22 })}
  ${img ? fx(st.r('term'), picture, { dx: 40 }) : ''}
  ${ex.length ? fx(st.r('example'), box(img ? 500 : 150, img ? 222 : 330, d.example.label || 'EXAMPLE', C.sky, ex), { dx: 40 }) : ''}
  ${why.length ? fx(st.r('why'), box(img ? 744 : (ex.length ? 520 : 150), img ? 222 : 330, 'WHY IT MATTERS', C.green, why), { dx: 40 }) : ''}`, d);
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
    if (p.id === 'lily') pic = `<g transform="translate(${cx - 124} 300) scale(0.38)">${lilyInner(st.lilyFace || 'smile', st.asker?.look)}</g>`;
    else if (a && st.sprites?.[a.key]) pic = `<svg x="${cx - 150}" y="290" width="300" height="300" viewBox="${a.crop}" overflow="hidden"><image href="${st.sprites[a.key]}" width="${a.w || 1600}" height="${a.h || 1600}"/></svg>`;
    else pic = `<circle cx="${cx}" cy="440" r="120" fill="${C.sky}" fill-opacity="0.2"/>`;
    const on = st.focus === p.id;
    return fx(st.r(p.id), `${glass(x, 250, w, 700, 36, on ? C.sky : '#FFFFFF', on ? 0.9 : 0.18)}<circle cx="${cx}" cy="440" r="168" fill="${C.sky}" fill-opacity="0.10"/>${pic}
      ${TF(cx, 654, p.name, 60, { w: 800, anchor: 'middle', maxW: w - 40 })}${TF(cx, 702, p.role, 28, { w: 600, fill: C.sky, anchor: 'middle', maxW: w - 40 })}
      ${(() => { const hp = fitParagraph(p.help, [34, 31, 28], 400, w - 60, 4); return hp.lines.map((l, k) => T(cx, 766 + k * Math.round(hp.size * 1.3), l, hp.size, { fill: '#E8F0FF', anchor: 'middle' })).join(''); })()}`, { dy: 26 });
  }).join('');
  return frame(`
  ${fx(st.r('title'), TF(96, 215, d.title || 'Meet your classroom', 84, { w: 800, maxW: 1500 }) + R(100, 244, 150, 8, 4, C.blue, 'filter="url(#glow)"'))}
  ${tiles}`, d);
};

// What the big screen shows when a scene has no card of its own (Soomy talking to the student): the SpotCLM logo, calm and still.
const idle = (d, st) => frame(`${lockup(567, 380, 3.0, { dark: true, id: 'lkIdle' })}${T(960, 690, 'Academy', 64, { w: 600, fill: C.sky, anchor: 'middle' })}`, d);

export const CARDS = { hook, steps, anatomy, timeline, story, quiz, define, cast, idle };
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
  const unknown = Object.keys(d).filter(k => !sh.keys.includes(k) && k !== 'imageUri');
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
  const data = { unit: st.unit, step: st.step, total: st.total, pill: st.pill || '', ...(card.data || {}) };
  return fn(data, st);
}
export { esc };

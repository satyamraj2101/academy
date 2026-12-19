// The classroom, drawn in vector: a warm, lived-in learning studio high above a city at dusk. The back wall is glass, with towers and their lit
// windows against a deep blue to amber sky. Inside, the lights are on: a warm ceiling with downlights, a walnut wall holding the TV with a blue
// glow behind it, a polished oak floor that reflects the screen, a cosy reading corner (sofa, rug, arc lamp, books) on the left and a glass
// board on the right that shows the lesson's outline (boardSvg, drawn per frame). There are no rows of desks or chairs.
// roomSvg({ lit }) draws it with the lights on (lit 1) or dimmed for the lesson (lit 0): the stage shows the lit room in the wide shot and
// fades to the dimmed one as the camera moves in, like a cinema, so the white lesson screen is the brightest thing in view.
// It uses the same 2560 x 1440 picture space and the same TV position as the old room (assets/studio/manifest.json), so the camera, the TV and the
// characters line up without any other change.
import { readFileSync } from 'node:fs';
import { lockup } from '../video/brand.mjs';
import { textWidth, wrapPx } from './measure.mjs';
import { esc } from './theme.mjs';

const W = 2560, H = 1440;
export const SCREEN = { x0: 782.8, y0: 388.6, x1: 1777.2, y1: 947.3 };       // the TV's picture area, as in the manifest
const FLOOR = 1060, CEIL = 120;
const S = SCREEN, CX = (S.x0 + S.x1) / 2;

const rect = (x, y, w, h, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${extra}/>`;
// a fixed pseudo-random sequence, so the city is the same in every frame and every video
const seq = () => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };

function city(rnd) {
  const out = [];
  // far towers: pale, small, many
  for (let x = -20; x < W; x += 50 + rnd() * 60) { const w = 40 + rnd() * 70, h = 120 + rnd() * 260; out.push(rect(x.toFixed(0), (FLOOR - 80 - h).toFixed(0), w.toFixed(0), (h + 80).toFixed(0), '#2A3A66', 'fill-opacity="0.55"')); }
  // near towers with lit windows
  for (let x = -40; x < W; x += 140 + rnd() * 120) {
    const w = 110 + rnd() * 120, h = 300 + rnd() * 480, top = FLOOR - h;
    out.push(rect(x.toFixed(0), top.toFixed(0), w.toFixed(0), h.toFixed(0), '#141F3F'));
    if (rnd() > 0.5) out.push(rect((x + w / 2 - 2).toFixed(0), (top - 60).toFixed(0), 4, 60, '#141F3F'), `<circle cx="${(x + w / 2).toFixed(0)}" cy="${(top - 62).toFixed(0)}" r="5" fill="#FF6B6B"/>`);
    for (let wy = top + 24; wy < FLOOR - 30; wy += 30) for (let wx = x + 14; wx < x + w - 20; wx += 24) {
      const r = rnd(); if (r > 0.42) out.push(rect(wx.toFixed(0), wy.toFixed(0), 12, 14, r > 0.9 ? '#FFE3A3' : r > 0.7 ? '#FFD27A' : '#8FB4E8', `fill-opacity="${(0.35 + rnd() * 0.5).toFixed(2)}"`));
    }
  }
  // street-level glow and a few bokeh lights
  out.push(`<rect x="0" y="${FLOOR - 120}" width="${W}" height="120" fill="url(#rmHaze)"/>`);
  for (let i = 0; i < 26; i++) out.push(`<circle cx="${(rnd() * W).toFixed(0)}" cy="${(FLOOR - 40 - rnd() * 90).toFixed(0)}" r="${(6 + rnd() * 16).toFixed(1)}" fill="${rnd() > 0.5 ? '#FFC870' : '#9CC9FF'}" fill-opacity="0.35" filter="url(#rmBlur8)"/>`);
  return out.join('');
}

// the glass wall: thin mullions, a faint reflection band
function glass() {
  const ms = Array.from({ length: 9 }, (_, i) => rect(i * (W / 8) - 5, CEIL, 10, FLOOR - CEIL, '#0A1128')).join('');
  return `${ms}${rect(0, CEIL + 380, W, 8, '#0A1128', 'fill-opacity="0.8"')}
    <path d="M300 ${CEIL} L620 ${CEIL} L260 ${FLOOR} L-60 ${FLOOR}z" fill="#FFFFFF" fill-opacity="0.035"/><path d="M1900 ${CEIL} L2080 ${CEIL} L1820 ${FLOOR} L1640 ${FLOOR}z" fill="#FFFFFF" fill-opacity="0.03"/>`;
}

// the ceiling: warm white with a row of recessed downlights and a soft cove of light along the glass
function ceiling(lit) {
  const downs = [-1100, -660, -220, 220, 660, 1100].map(dx => { const x = CX + dx;
    return `<ellipse cx="${x}" cy="${CEIL - 26}" rx="34" ry="9" fill="${lit ? '#FFF6DE' : '#5A6076'}"/>${lit ? `<ellipse cx="${x}" cy="${CEIL - 10}" rx="160" ry="40" fill="#FFE9B8" fill-opacity="0.35" filter="url(#rmGlow)"/>` : ''}`; }).join('');
  return `${rect(0, 0, W, CEIL, lit ? 'url(#rmCeilLit)' : 'url(#rmCeil)')}${downs}${rect(0, CEIL - 6, W, 8, lit ? '#D9CBB6' : '#0A1128')}${lit ? rect(0, CEIL + 2, W, 30, 'url(#rmCove)') : ''}`;
}

// the city's lights reflected in the polished floor: soft vertical streaks under the brightest windows
function floorLights() {
  const r = seq(); let out = '';
  for (let i = 0; i < 40; i++) { const x = r() * W; if (x > S.x0 - 200 && x < S.x1 + 200) continue;
    out += `<rect x="${x.toFixed(0)}" y="${FLOOR + 6}" width="${(6 + r() * 10).toFixed(0)}" height="${(60 + r() * 160).toFixed(0)}" fill="${r() > 0.5 ? '#FFD27A' : '#8FB4E8'}" fill-opacity="${(0.12 + r() * 0.18).toFixed(2)}" filter="url(#rmBlur8)"/>`; }
  return out;
}

// the polished oak floor: warm planks, the city and the screen reflected in it, and pools of light under the downlights
function floor(lit) {
  const seams = Array.from({ length: 19 }, (_, i) => { const x = (i - 9) * 260; return `<line x1="${CX + x * 0.55}" y1="${FLOOR}" x2="${CX + x * 1.9}" y2="${H}" stroke="#3B2414" stroke-opacity="0.18" stroke-width="2.5"/>`; }).join('');
  const pools = lit ? [-1100, -660, -220, 220, 660, 1100].map(dx => `<ellipse cx="${CX + dx * 1.25}" cy="${FLOOR + 170}" rx="210" ry="50" fill="#FFE2A8" fill-opacity="0.22" filter="url(#rmGlow)"/>`).join('') : '';
  return `${rect(0, FLOOR, W, H - FLOOR, 'url(#rmFloor)')}${seams}${pools}
    <rect x="0" y="${FLOOR}" width="${W}" height="220" fill="url(#rmCityRefl)"/>${floorLights()}
    <rect x="${S.x0 - 30}" y="${FLOOR + 4}" width="${S.x1 - S.x0 + 60}" height="360" fill="url(#rmTvRefl)" filter="url(#rmBlur8)"/>
    <ellipse cx="${CX}" cy="${FLOOR + 40}" rx="${(S.x1 - S.x0) * 0.62}" ry="70" fill="#5BC8F5" fill-opacity="0.2" filter="url(#rmGlow)"/>`;
}

// the wall the TV hangs on: walnut slats, a warm wash of light from above, a blue glow around the screen, the logo above and a low console under it
function panel(lit) {
  const x0 = S.x0 - 190, x1 = S.x1 + 190, y0 = CEIL + 2;
  const slats = Array.from({ length: Math.ceil((x1 - x0) / 28) }, (_, i) => rect(x0 + i * 28, y0, 18, FLOOR - y0, lit ? '#5C3F2A' : '#1C2440')).join('');
  return `<rect x="${x0 - 40}" y="${y0}" width="${x1 - x0 + 80}" height="${FLOOR - y0}" fill="#000" fill-opacity="0.3" filter="url(#rmGlow)"/>
    ${rect(x0, y0, x1 - x0, FLOOR - y0, lit ? '#4A3222' : '#10172E')}${slats}${rect(x0, y0, x1 - x0, FLOOR - y0, lit ? 'url(#rmWash)' : 'url(#rmPanelLight)')}
    <rect x="${S.x0 - 60}" y="${S.y0 - 50}" width="${S.x1 - S.x0 + 120}" height="${S.y1 - S.y0 + 100}" rx="40" fill="#5BC8F5" fill-opacity="${lit ? 0.35 : 0.55}" filter="url(#rmGlow)"/>
    <g transform="translate(${CX - 131 * 0.9 - 50} ${S.y0 - 160})">${lockup(0, 0, 0.9, { id: lit ? 'rmLogoL' : 'rmLogoD', dark: true })}<text x="${262 * 0.9 + 12}" y="40" font-family="Inter" font-size="28" font-weight="600" fill="#FFFFFF" fill-opacity="0.92">Academy</text></g>
    <rect x="${S.x0 + 60}" y="${FLOOR - 64}" width="${S.x1 - S.x0 - 120}" height="64" rx="8" fill="${lit ? '#2E2A28' : '#0B1022'}"/><rect x="${S.x0 + 60}" y="${FLOOR - 66}" width="${S.x1 - S.x0 - 120}" height="4" fill="${lit ? '#C9A27A' : '#5BC8F5'}" fill-opacity="0.8"/>`;
}

// the reading corner on the left: a soft sofa with cushions on a round rug, a side table with books and a mug, and an arc lamp over it
function lounge(lit) {
  const x = 250, y = FLOOR + 150;
  return `<ellipse cx="${x + 40}" cy="${y + 120}" rx="420" ry="90" fill="${lit ? '#E9E1D3' : '#3A3F52'}"/><ellipse cx="${x + 40}" cy="${y + 120}" rx="390" ry="78" fill="none" stroke="${lit ? '#CDBFA8' : '#2B3042'}" stroke-width="4"/>
    <g transform="translate(${x - 220} ${y - 160})">
      <ellipse cx="260" cy="250" rx="300" ry="26" fill="#000" fill-opacity="0.25"/>
      <rect x="0" y="40" width="520" height="150" rx="40" fill="${lit ? '#D8CCB8' : '#4A4E5E'}"/>
      <rect x="20" y="110" width="480" height="110" rx="30" fill="${lit ? '#E8DECD' : '#565B6C'}"/>
      <rect x="-20" y="90" width="70" height="140" rx="30" fill="${lit ? '#CFC2AC' : '#444858'}"/><rect x="470" y="90" width="70" height="140" rx="30" fill="${lit ? '#CFC2AC' : '#444858'}"/>
      <rect x="70" y="70" width="120" height="90" rx="22" fill="#1460C8" transform="rotate(-8 130 115)"/><rect x="330" y="70" width="120" height="90" rx="22" fill="#E3A34B" transform="rotate(7 390 115)"/>
      <rect x="40" y="226" width="14" height="30" fill="#3B2414"/><rect x="466" y="226" width="14" height="30" fill="#3B2414"/></g>
    <g transform="translate(${x + 380} ${y - 40})"><ellipse cx="0" cy="96" rx="90" ry="14" fill="#000" fill-opacity="0.25"/><rect x="-6" y="10" width="12" height="86" fill="#3A3F4B"/><ellipse cx="0" cy="10" rx="80" ry="16" fill="${lit ? '#C79A6B' : '#4A4038'}"/>
      <rect x="-50" y="-18" width="80" height="14" rx="2" fill="#1460C8"/><rect x="-46" y="-30" width="74" height="12" rx="2" fill="#E9E2D6"/><rect x="-40" y="-42" width="66" height="12" rx="2" fill="#0D1F4A"/>
      <rect x="30" y="-26" width="28" height="30" rx="5" fill="#FFFFFF"/><path d="M58 -20 a8 8 0 0 1 0 16" fill="none" stroke="#FFFFFF" stroke-width="4"/></g>
    <g><path d="M${x - 200} ${y + 90} C ${x - 200} ${y - 650}, ${x + 180} ${y - 760}, ${x + 260} ${y - 560}" fill="none" stroke="#2B2F3A" stroke-width="10"/><ellipse cx="${x - 200}" cy="${y + 92}" rx="50" ry="10" fill="#2B2F3A"/>
      <path d="M${x + 196} ${y - 580} a70 50 0 0 1 130 30 z" fill="#2B2F3A"/><ellipse cx="${x + 262}" cy="${y - 556}" rx="56" ry="12" fill="${lit ? '#FFF1C9' : '#6B6256'}"/>
      ${lit ? `<path d="M${x + 210} ${y - 554} L${x + 60} ${y + 60} L${x + 470} ${y + 60} L${x + 314} ${y - 554}z" fill="#FFE2A8" fill-opacity="0.12"/><ellipse cx="${x + 262}" cy="${y - 520}" rx="260" ry="190" fill="#FFC870" fill-opacity="0.3" filter="url(#rmGlow)"/>` : ''}</g>`;
}

function plant(lit) {
  const x = 2480, y = FLOOR + 60, leaf = lit ? '#2F855A' : '#16352A', leaf2 = lit ? '#38A169' : '#1B3F31';
  return `<ellipse cx="${x}" cy="${y + 4}" rx="110" ry="18" fill="#000" fill-opacity="0.3"/><path d="M${x - 70} ${y} h140 l-16 -170 h-108z" fill="${lit ? '#EDE6DA' : '#1A2036'}"/><rect x="${x - 74}" y="${y - 176}" width="148" height="12" rx="4" fill="${lit ? '#DDD3C3' : '#262D47'}"/>
    <path d="M${x} ${y - 170} c-40 -180 -180 -260 -290 -280 c140 30 230 110 270 210 c10 -170 100 -300 220 -330 c-80 90 -140 240 -150 400z" fill="${leaf}"/><path d="M${x} ${y - 170} c-60 -130 -90 -340 -20 -490 c40 150 60 310 20 490z" fill="${leaf2}"/>`;
}

export function roomSvg({ lit = 1 } = {}) {
  const on = lit >= 0.5;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>
    <linearGradient id="rmSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1A2A5C"/><stop offset="0.45" stop-color="#3B4F8C"/><stop offset="0.72" stop-color="#8A6AA8"/><stop offset="0.88" stop-color="#F09A68"/><stop offset="1" stop-color="#FAD08A"/></linearGradient>
    <linearGradient id="rmCeil" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#070B18"/><stop offset="1" stop-color="#111A33"/></linearGradient>
    <linearGradient id="rmCeilLit" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F7F1E7"/><stop offset="1" stop-color="#E6DCCB"/></linearGradient>
    <linearGradient id="rmCove" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFE9B8" stop-opacity="0.55"/><stop offset="1" stop-color="#FFE9B8" stop-opacity="0"/></linearGradient>
    <linearGradient id="rmFloor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${on ? '#A8774B' : '#2A2230'}"/><stop offset="1" stop-color="${on ? '#7A5232' : '#120E18'}"/></linearGradient>
    <linearGradient id="rmHaze" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F7C27A" stop-opacity="0"/><stop offset="1" stop-color="#F7C27A" stop-opacity="0.35"/></linearGradient>
    <linearGradient id="rmCityRefl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F7C27A" stop-opacity="0.3"/><stop offset="1" stop-color="#F7C27A" stop-opacity="0"/></linearGradient>
    <linearGradient id="rmTvRefl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#CFE6FF" stop-opacity="0.5"/><stop offset="0.5" stop-color="#5BC8F5" stop-opacity="0.12"/><stop offset="1" stop-color="#5BC8F5" stop-opacity="0"/></linearGradient>
    <linearGradient id="rmPanelLight" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.35"/><stop offset="0.7" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#5BC8F5" stop-opacity="0.18"/></linearGradient>
    <linearGradient id="rmWash" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFE2A8" stop-opacity="0.35"/><stop offset="0.45" stop-color="#FFE2A8" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.2"/></linearGradient>
    <filter id="rmGlow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="40"/></filter>
    <filter id="rmBlur8" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="8"/></filter>
    </defs>
    ${rect(0, 0, W, FLOOR, 'url(#rmSky)')}
    <circle cx="420" cy="${FLOOR - 180}" r="90" fill="#FFD9A0" fill-opacity="0.5" filter="url(#rmGlow)"/>
    ${city(seq())}
    ${glass()}
    ${on ? rect(0, CEIL, W, FLOOR - CEIL, '#FFE9C4', 'fill-opacity="0.10"') : ''}
    ${ceiling(on)}
    ${floor(on)}
    ${panel(on)}
    ${plant(on)}
    ${lounge(on)}
    ${on ? '' : rect(0, 0, W, H, '#050A1A', 'fill-opacity="0.25"')}
  </svg>`;
}

// pieces of the room as their own pictures, for the 3D studio (studio3d/studio.py puts them on surfaces): the city, the empty board and the sign
export function roomTextureSvg(name) {
  // the city at the blue hour, in the brand's blues (navy at the top to a pale sky blue at the horizon)
  const defs = `<defs><linearGradient id="rmSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0A255C"/><stop offset="0.5" stop-color="#1A4A9A"/><stop offset="0.82" stop-color="#3F86D6"/><stop offset="1" stop-color="#9FDCF7"/></linearGradient>
    <linearGradient id="rmHaze" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9FDCF7" stop-opacity="0"/><stop offset="1" stop-color="#9FDCF7" stop-opacity="0.35"/></linearGradient>
    <filter id="rmGlow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="40"/></filter></defs>`;
  if (name === 'city') return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${FLOOR}" viewBox="0 0 ${W} ${FLOOR}">${defs}${rect(0, 0, W, FLOOR, 'url(#rmSky)')}${city(seq())}</svg>`;
  // The sign: the company logo exactly as spotclm.com shows it (assets/brand/spotclm-logo-light.svg: navy "Spot", blue "CLM", the comet) on a lit white
  // panel, then a thin rule and "Academy" in navy on the logo's baseline at its cap height. The logo file is 262 x 64; its ink runs x 5 to 216 and its
  // capitals from y 14 to the baseline at 47 (33 tall). Inter's capitals are 0.73 of the font size.
  if (name === 'sign') {
    const k = 2, base = 106, cap = 33 * k, lx = 60, lw = 211 * k, gap = 40, fs = cap / 0.73;
    const logo = readFileSync(new URL('../../assets/brand/spotclm-logo-light.svg', import.meta.url), 'utf8')
      .replace(/<c2pa:[\s\S]*?<\/c2pa:[^>]*>/g, '').replace(/<svg[^>]*>/, `<svg x="${lx - 5 * k}" y="${base - 47 * k}" width="${262 * k}" height="${64 * k}" viewBox="0 0 262 64">`);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="1040" height="170" viewBox="0 0 1040 170">
      <rect width="1040" height="170" rx="22" fill="#FFFFFF"/>${logo}
      <rect x="${lx + lw + gap}" y="${base - cap - 6}" width="3" height="${cap + 18}" rx="1.5" fill="#BFD2EA"/>
      <text x="${lx + lw + 2 * gap + 3}" y="${base}" font-family="Inter" font-size="${fs.toFixed(1)}" font-weight="500" fill="#0A255C">Academy</text></svg>`;
  }
  // the glass board: empty, the stage writes the lesson's outline on it (boardSvg)
  if (name === 'board') return `<svg xmlns="http://www.w3.org/2000/svg" width="470" height="600" viewBox="0 0 470 600"><rect width="470" height="600" rx="10" fill="#F7FAFD"/><rect x="2" y="2" width="466" height="596" rx="9" fill="none" stroke="#C9D6EA" stroke-width="4"/></svg>`;
  throw new Error(`no room texture ${name}`);
}

// The board beside the TV in the 3D studio, drawn fresh for each frame (470 x 600): the lesson's title and its parts, with the part Soomy is on now
// highlighted, the ones already covered ticked and the rest waiting. Long lessons show a window of parts around the current one.
export function boardSvg(tl, t) {
  // a part's name on the board: its chapter title, or (when the script gave the scene none and the title is just its id) a name from its card
  const KIND = { story: 'A real example', quiz: 'Quick check', recap: 'Recap', anatomy: 'Inside the document', define: 'Key term', timeline: 'Timeline', steps: 'Step by step' };
  const name = (c, i) => { if (c.title && c.title !== c.id) return c.title; const card = tl.scenes?.[i]?.card, d = card?.data || {};
    return card?.type === 'define' && d.term ? `Key term: ${d.term}` : d.heading || d.title || KIND[card?.type] || c.title; };
  const ch = (tl.chapters || []).map((c, i) => ({ ...c, title: name(c, i) }));
  let cur = 0;
  ch.forEach((c, i) => { if (t >= c.start) cur = i; });
  const fit = (txt, size, weight, maxW) => { let s = String(txt || ''); if (textWidth(s, size, weight) <= maxW) return s; while (s && textWidth(s + '…', size, weight) > maxW) s = s.slice(0, -1); return s.trimEnd() + '…'; };
  const title = wrapPx(tl.title || '', 30, 700, 400, 2).lines.slice(0, 2);
  let out = `<text x="34" y="62" font-family="Inter" font-size="17" font-weight="700" letter-spacing="2.5" fill="#1460C8">TODAY'S LESSON</text>`;
  title.forEach((l, i) => { out += `<text x="34" y="${104 + i * 38}" font-family="Inter" font-size="30" font-weight="700" fill="#0A255C">${esc(i === 1 && wrapPx(tl.title, 30, 700, 400, 9).lines.length > 2 ? fit(l + ' …', 30, 700, 400) : l)}</text>`; });
  const top = 104 + title.length * 38 + 6;
  out += `<rect x="34" y="${top}" width="402" height="2" fill="#DCE4F0"/>`;
  const rows = 7, rh = Math.min(56, (590 - top - 24) / rows);
  const first = Math.max(0, Math.min(cur - 2, ch.length - rows));
  ch.slice(first, first + rows).forEach((c, k) => {
    const i = first + k, y = top + 22 + k * rh, cy = y + rh / 2 - 4, now = i === cur, done = i < cur;
    if (now) out += `<rect x="22" y="${(cy - rh / 2 + 4).toFixed(1)}" width="426" height="${(rh - 8).toFixed(1)}" rx="${((rh - 8) / 2).toFixed(1)}" fill="#1460C8"/>`;
    out += done ? `<circle cx="52" cy="${cy.toFixed(1)}" r="13" fill="#047857"/><path d="M46.5 ${(cy).toFixed(1)} l4 4 l7 -8" fill="none" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`
      : `<circle cx="52" cy="${cy.toFixed(1)}" r="13" fill="${now ? '#FFFFFF' : 'none'}" stroke="${now ? '#FFFFFF' : '#9FB3D1'}" stroke-width="2.5"/><text x="52" y="${(cy + 6).toFixed(1)}" font-family="Inter" font-size="16" font-weight="700" text-anchor="middle" fill="${now ? '#1460C8' : '#64748B'}">${i + 1}</text>`;
    out += `<text x="80" y="${(cy + 8).toFixed(1)}" font-family="Inter" font-size="22" font-weight="${now ? 700 : 500}" fill="${now ? '#FFFFFF' : done ? '#64748B' : '#0D1F4A'}">${esc(fit(c.title, 22, now ? 700 : 500, 350))}</text>`;
  });
  return out;
}

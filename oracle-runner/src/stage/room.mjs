// The classroom, drawn in vector: a premium glass studio high above a city at dusk. The whole back wall is glass, with towers and their lit windows
// against a deep blue to amber sky; light strips in the ceiling run toward the TV; the TV hangs on a dark slatted panel with a blue glow behind it; a
// polished dark floor reflects the screen and the city. The TV is the brightest thing in the room, so the white lesson screens stand out like a
// cinema screen. A warm arc lamp and a tall plant frame the shot. There are no desks or chairs.
// It uses the same 2560 x 1440 picture space and the same TV position as the old room (assets/studio/manifest.json), so the camera, the TV and the
// characters line up without any other change.
//   roomSvg() -> the whole room as one SVG (drawn once per video, then reused for every frame)
import { lockup } from '../video/brand.mjs';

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

// the ceiling: dark, with light strips running toward the TV
function ceiling() {
  const strips = [-1500, -900, -420, 0, 420, 900, 1500].map(dx => {
    const x0 = CX + dx * 1.3, x1 = CX + dx * 0.55;
    return `<path d="M${x0 - 6} 0 L${x0 + 6} 0 L${x1 + 3} ${CEIL} L${x1 - 3} ${CEIL}z" fill="#E8F3FF" fill-opacity="0.9"/><path d="M${x0 - 40} 0 L${x0 + 40} 0 L${x1 + 16} ${CEIL} L${x1 - 16} ${CEIL}z" fill="#BFE3FF" fill-opacity="0.12"/>`;
  }).join('');
  return `${rect(0, 0, W, CEIL, 'url(#rmCeil)')}${strips}${rect(0, CEIL - 4, W, 6, '#0A1128')}`;
}

// the city's lights reflected in the polished floor: soft vertical streaks under the brightest windows
function floorLights() {
  const r = seq(); let out = '';
  for (let i = 0; i < 40; i++) { const x = r() * W; if (x > S.x0 - 200 && x < S.x1 + 200) continue;
    out += `<rect x="${x.toFixed(0)}" y="${FLOOR + 6}" width="${(6 + r() * 10).toFixed(0)}" height="${(60 + r() * 160).toFixed(0)}" fill="${r() > 0.5 ? '#FFD27A' : '#8FB4E8'}" fill-opacity="${(0.12 + r() * 0.18).toFixed(2)}" filter="url(#rmBlur8)"/>`; }
  return out;
}

// the polished floor: dark, with perspective seams, the city and the screen reflected in it
function floor() {
  const seams = Array.from({ length: 19 }, (_, i) => { const x = (i - 9) * 260; return `<line x1="${CX + x * 0.55}" y1="${FLOOR}" x2="${CX + x * 1.9}" y2="${H}" stroke="#FFFFFF" stroke-opacity="0.04" stroke-width="2"/>`; }).join('');
  return `${rect(0, FLOOR, W, H - FLOOR, 'url(#rmFloor)')}${seams}
    <rect x="0" y="${FLOOR}" width="${W}" height="220" fill="url(#rmCityRefl)"/>${floorLights()}
    <rect x="${S.x0 - 30}" y="${FLOOR + 4}" width="${S.x1 - S.x0 + 60}" height="360" fill="url(#rmTvRefl)" filter="url(#rmBlur8)"/>
    <ellipse cx="${CX}" cy="${FLOOR + 40}" rx="${(S.x1 - S.x0) * 0.62}" ry="70" fill="#5BC8F5" fill-opacity="0.18" filter="url(#rmGlow)"/>
    ${rect(0, FLOOR, W, 3, '#5BC8F5', 'fill-opacity="0.25"')}`;
}

// the panel the TV hangs on: dark vertical slats, lit from below, with a blue glow around the screen and the logo above it
function panel() {
  const x0 = S.x0 - 190, x1 = S.x1 + 190, y0 = S.y0 - 230;
  const slats = Array.from({ length: Math.ceil((x1 - x0) / 28) }, (_, i) => rect(x0 + i * 28, y0, 20, FLOOR - y0, '#1C2440')).join('');
  return `<rect x="${x0 - 40}" y="${y0 - 30}" width="${x1 - x0 + 80}" height="${FLOOR - y0 + 30}" fill="#000" fill-opacity="0.35" filter="url(#rmGlow)"/>
    ${rect(x0, y0, x1 - x0, FLOOR - y0, '#10172E')}${slats}${rect(x0, y0, x1 - x0, FLOOR - y0, 'url(#rmPanelLight)')}
    ${rect(x0, y0, 4, FLOOR - y0, '#5BC8F5', 'fill-opacity="0.5"')}${rect(x1 - 4, y0, 4, FLOOR - y0, '#5BC8F5', 'fill-opacity="0.5"')}
    <rect x="${S.x0 - 60}" y="${S.y0 - 50}" width="${S.x1 - S.x0 + 120}" height="${S.y1 - S.y0 + 100}" rx="40" fill="#5BC8F5" fill-opacity="0.55" filter="url(#rmGlow)"/>
    <g transform="translate(${CX - 131 * 0.9 - 50} ${y0 + 70})">${lockup(0, 0, 0.9, { id: 'rmLogo', dark: true })}<text x="${262 * 0.9 + 12}" y="40" font-family="Inter" font-size="28" font-weight="600" fill="#FFFFFF" fill-opacity="0.9">Academy</text></g>
    <rect x="${S.x0 + 120}" y="${FLOOR - 40}" width="${S.x1 - S.x0 - 240}" height="40" rx="6" fill="#0B1022"/><rect x="${S.x0 + 120}" y="${FLOOR - 42}" width="${S.x1 - S.x0 - 240}" height="3" fill="#5BC8F5" fill-opacity="0.7"/>`;
}

// a warm arc floor lamp on the left and a tall plant on the right, both rim-lit by the city
function lamp() {
  const bx = 130, by = FLOOR + 40;
  return `<ellipse cx="${bx}" cy="${by + 6}" rx="80" ry="14" fill="#000" fill-opacity="0.4"/><ellipse cx="${bx}" cy="${by}" rx="60" ry="12" fill="#2B2F3A"/>
    <path d="M${bx} ${by} C ${bx} ${by - 700}, ${bx + 300} ${by - 820}, ${bx + 380} ${by - 600}" fill="none" stroke="#2B2F3A" stroke-width="10"/>
    <path d="M${bx + 320} ${by - 620} a70 50 0 0 1 130 30 z" fill="#2B2F3A"/><ellipse cx="${bx + 388}" cy="${by - 598}" rx="56" ry="12" fill="#FFE6B0"/>
    <path d="M${bx + 336} ${by - 596} L${bx + 220} ${by} L${bx + 580} ${by} L${bx + 440} ${by - 596}z" fill="#FFD58A" fill-opacity="0.07"/>
    <ellipse cx="${bx + 390}" cy="${by - 560}" rx="260" ry="180" fill="#FFC870" fill-opacity="0.22" filter="url(#rmGlow)"/>
    <ellipse cx="${bx + 400}" cy="${by - 10}" rx="220" ry="40" fill="#FFC870" fill-opacity="0.14" filter="url(#rmGlow)"/>`;
}
function plant() {
  const x = 2240, y = FLOOR + 40;
  return `<ellipse cx="${x}" cy="${y + 4}" rx="120" ry="18" fill="#000" fill-opacity="0.45"/><path d="M${x - 80} ${y} h160 l-18 -190 h-124z" fill="#1A2036"/><rect x="${x - 84}" y="${y - 196}" width="168" height="12" rx="4" fill="#262D47"/>
    <g fill="#16352A"><path d="M${x} ${y - 190} c-40 -200 -200 -290 -320 -310 c150 30 250 120 300 230 c10 -190 110 -330 240 -370 c-90 100 -150 260 -170 450z"/><path d="M${x} ${y - 190} c-70 -140 -100 -380 -20 -540 c40 160 60 340 20 540z"/></g>
    <g fill="none" stroke="#5BC8F5" stroke-opacity="0.45" stroke-width="3"><path d="M${x} ${y - 190} c-70 -140 -100 -380 -20 -540"/><path d="M${x + 20} ${y - 190} c10 -190 110 -330 240 -370"/></g>`;
}

export function roomSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>
    <linearGradient id="rmSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0B1430"/><stop offset="0.45" stop-color="#1E2F63"/><stop offset="0.72" stop-color="#5B4A8A"/><stop offset="0.88" stop-color="#E58A5C"/><stop offset="1" stop-color="#F7C27A"/></linearGradient>
    <linearGradient id="rmCeil" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#070B18"/><stop offset="1" stop-color="#111A33"/></linearGradient>
    <linearGradient id="rmFloor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#121A33"/><stop offset="1" stop-color="#060912"/></linearGradient>
    <linearGradient id="rmHaze" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F7C27A" stop-opacity="0"/><stop offset="1" stop-color="#F7C27A" stop-opacity="0.35"/></linearGradient>
    <linearGradient id="rmCityRefl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F7C27A" stop-opacity="0.3"/><stop offset="1" stop-color="#F7C27A" stop-opacity="0"/></linearGradient>
    <linearGradient id="rmTvRefl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#CFE6FF" stop-opacity="0.5"/><stop offset="0.5" stop-color="#5BC8F5" stop-opacity="0.12"/><stop offset="1" stop-color="#5BC8F5" stop-opacity="0"/></linearGradient>
    <linearGradient id="rmPanelLight" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.35"/><stop offset="0.7" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#5BC8F5" stop-opacity="0.18"/></linearGradient>
    <filter id="rmGlow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="40"/></filter>
    <filter id="rmBlur8" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="8"/></filter>
    </defs>
    ${rect(0, 0, W, FLOOR, 'url(#rmSky)')}
    <circle cx="420" cy="${FLOOR - 180}" r="90" fill="#FFD9A0" fill-opacity="0.5" filter="url(#rmGlow)"/>
    ${city(seq())}
    ${glass()}
    ${ceiling()}
    ${floor()}
    ${lamp()}
    ${panel()}
    ${plant()}
  </svg>`;
}

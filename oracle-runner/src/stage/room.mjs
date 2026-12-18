// The classroom, drawn in vector to match the white learning screens. It is a calm, premium learning studio rather than a school room: a warm oak
// feature wall holds the TV with a soft backlight, a tall window shows the city in late-afternoon light, a lit shelf niche holds books, plants and
// a framed contract, linear lights hang from the ceiling, and a round rug sits on a light wood floor. There are no rows of desks or chairs; two big
// plants frame the shot and soft out-of-focus leaves in the corners give it depth.
// It uses the same 2560 x 1440 picture space and the same TV position as the old room (assets/studio/manifest.json), so the camera, the TV and the
// characters line up without any other change.
//   roomSvg() -> the whole room as one SVG (drawn once per video, then reused for every frame)
import { lockup } from '../video/brand.mjs';
import { prop, PROP_DEFS } from './props.mjs';

const W = 2560, H = 1440;
export const SCREEN = { x0: 782.8, y0: 388.6, x1: 1777.2, y1: 947.3 };       // the TV's picture area, as in the manifest
const FLOOR = 1040;
const S = SCREEN, CX = (S.x0 + S.x1) / 2;

const rect = (x, y, w, h, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${extra}/>`;

// the oak feature wall behind the TV: vertical slats, a warm wash of light from above, and a soft blue backlight around the screen
function featureWall() {
  const x0 = S.x0 - 260, x1 = S.x1 + 260, y0 = 130;
  const slats = Array.from({ length: Math.ceil((x1 - x0) / 34) }, (_, i) => rect(x0 + i * 34 + 26, y0, 8, FLOOR - y0, '#7A5232', 'fill-opacity="0.22"')).join('');
  return `${rect(x0, y0, x1 - x0, FLOOR - y0, 'url(#rmOak)')}${slats}
    ${rect(x0, y0, x1 - x0, FLOOR - y0, 'url(#rmWash)')}
    ${rect(x0 - 14, y0, 14, FLOOR - y0, '#5E3F26', 'fill-opacity="0.35"')}${rect(x1, y0, 14, FLOOR - y0, '#5E3F26', 'fill-opacity="0.35"')}
    <rect x="${S.x0 - 70}" y="${S.y0 - 60}" width="${S.x1 - S.x0 + 140}" height="${S.y1 - S.y0 + 120}" rx="40" fill="#8FD3FF" fill-opacity="0.55" filter="url(#rmGlow)"/>
    <rect x="${CX - 260}" y="${S.y0 - 178}" width="520" height="84" rx="42" fill="#3B2414" fill-opacity="0.28" filter="url(#rmSoftGlow)"/>
    <g transform="translate(${CX - 131 * 0.95 - 52} ${S.y0 - 150})">${lockup(0, 0, 0.95, { id: 'rmLogo', dark: true })}<text x="${262 * 0.95 + 12}" y="42" font-family="Inter" font-size="30" font-weight="600" fill="#FFFFFF" fill-opacity="0.92">Academy</text></g>`;
}

// the long window on the left: a city in warm late-afternoon light, a thin frame, and a sheer curtain gathered at the edge
function windowWall() {
  const x = 70, y = 150, w = 470, h = 800;
  const towers = [[0, 300, 90], [96, 230, 70], [172, 360, 84], [262, 260, 62], [330, 330, 96], [430, 210, 50]]
    .map(([tx, th, tw], i) => rect(x + tx, y + h - th, tw, th, i % 2 ? '#9EB8D8' : '#B7CBE4') + Array.from({ length: Math.floor(th / 38) }, (_, r) => rect(x + 12 + tx, y + h - th + 16 + r * 38, tw - 24, 12, '#FFE7B0', `fill-opacity="${0.25 + ((i + r) % 3) * 0.15}"`)).join('')).join('');
  return `<clipPath id="rmWin"><rect x="${x}" y="${y}" width="${w}" height="${h}"/></clipPath>
    <g clip-path="url(#rmWin)">${rect(x, y, w, h, 'url(#rmSky)')}<circle cx="${x + 360}" cy="${y + 260}" r="70" fill="#FFF1C9" fill-opacity="0.9" filter="url(#rmSun)"/>
      <g fill="#FFFFFF" fill-opacity="0.8"><ellipse cx="${x + 120}" cy="${y + 140}" rx="80" ry="18"/><ellipse cx="${x + 300}" cy="${y + 90}" rx="50" ry="12"/></g>${towers}</g>
    ${rect(x - 10, y - 10, w + 20, 10, '#E9EEF4')}${rect(x - 10, y + h, w + 20, 16, '#E9EEF4')}${rect(x - 10, y, 10, h, '#E9EEF4')}${rect(x + w, y, 10, h, '#E9EEF4')}${rect(x + w / 2 - 4, y, 8, h, '#E9EEF4')}${rect(x, y + h * 0.62, w, 8, '#E9EEF4')}
    <path d="M${x + w - 10} ${y - 10} c 40 220 30 520 70 ${h + 26} h 70 c -20 -300 -40 -600 -60 -${h + 26}z" fill="#FFFFFF" fill-opacity="0.9"/>
    <path d="M${x + w + 20} ${y} c 10 260 6 520 30 ${h}" fill="none" stroke="#E2E8F0" stroke-width="4"/>
    <path d="M${x} ${y + h} L${x + 520} ${FLOOR + 400} L${x + 1260} ${FLOOR + 400} L${x + w} ${y + h}z" fill="#FFE9B8" fill-opacity="0.22"/>`;
}

// the lit shelf niche on the right: a soft-white recess with warm strip lights under each shelf
function niche() {
  const x = 2010, y = 180, w = 440, h = 760;
  const shelf = (sy) => `${rect(x, sy, w, 16, '#E8DCCB')}<rect x="${x + 10}" y="${sy + 16}" width="${w - 20}" height="40" fill="#FFE2A8" fill-opacity="0.35" filter="url(#rmSoftGlow)"/>`;
  const books = (bx, by, cols) => cols.map((c, i) => `<rect x="${bx + i * 30}" y="${by - 120 + (i % 3) * 10}" width="26" height="${120 - (i % 3) * 10}" rx="3" fill="${c}"/>`).join('');
  return `<g filter="url(#rmSoft)">${rect(x - 20, y - 20, w + 40, h + 40, '#F3F0EA', 'rx="10"')}</g>${rect(x, y, w, h, '#EAE4DA')}
    ${shelf(y + 230)}${shelf(y + 480)}${shelf(y + 730)}
    ${books(x + 40, y + 230, ['#1460C8', '#0D1F4A', '#C8A06A', '#5BC8F5', '#E9E2D6'])}${prop('cap', x + 340, y + 180, 120)}
    <g transform="translate(${x + 60} ${y + 300}) rotate(-4)" filter="url(#rmSoft)">${rect(0, 0, 150, 176, '#2B2B2B', 'rx="4"')}${rect(10, 10, 130, 156, '#FFFFFF')}${[0, 1, 2, 3, 4, 5].map(i => rect(26, 32 + i * 18, i === 5 ? 50 : 98, 5, '#CBD5E1', 'rx="2.5"')).join('')}<path d="M30 150 c10 -12 20 6 30 -4 s16 -6 26 2" fill="none" stroke="#1460C8" stroke-width="3"/></g>
    ${prop('bulb', x + 330, y + 410, 110)}
    <g transform="translate(${x + 300} ${y + 730})"><path d="M-46 0 h92 l-12 -86 h-68z" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="3"/><path d="M0 -86 c-14 -70 -70 -100 -110 -110 c50 0 86 34 110 80 c12 -70 50 -110 96 -124 c-36 36 -60 92 -70 154z" fill="#2F855A"/><path d="M0 -86 c-30 -50 -40 -130 -10 -190 c14 60 24 120 10 190z" fill="#38A169"/></g>
    ${books(x + 40, y + 730, ['#0D1F4A', '#E9E2D6', '#1460C8', '#C8A06A'])}`;
}

function linearLight(cx, w) {
  return `<line x1="${cx - w / 2 + 40}" y1="0" x2="${cx - w / 2 + 40}" y2="80" stroke="#334155" stroke-width="3"/><line x1="${cx + w / 2 - 40}" y1="0" x2="${cx + w / 2 - 40}" y2="80" stroke="#334155" stroke-width="3"/>
    <rect x="${cx - w / 2}" y="80" width="${w}" height="18" rx="9" fill="#1E293B"/><rect x="${cx - w / 2 + 12}" y="96" width="${w - 24}" height="5" rx="2.5" fill="#FFF3D1"/>
    <ellipse cx="${cx}" cy="140" rx="${w * 0.8}" ry="80" fill="#FFF3D1" fill-opacity="0.35" filter="url(#rmGlow)"/>`;
}

function bigPlant(x, s = 1, flip = false) {
  return `<g transform="translate(${x} ${FLOOR + 30}) scale(${flip ? -s : s} ${s})"><ellipse cx="0" cy="8" rx="110" ry="18" fill="#0D1F4A" fill-opacity="0.12"/>
    <path d="M-70 0 h140 l-14 -170 h-112z" fill="#F5F1EA" stroke="#E2DACB" stroke-width="4"/><rect x="-74" y="-178" width="148" height="16" rx="6" fill="#E9E1D3"/>
    <path d="M0 -180 c-30 -160 -160 -230 -250 -250 c110 20 190 90 230 180 c10 -150 90 -260 190 -290 c-70 80 -120 200 -140 360z" fill="#2F855A"/>
    <path d="M0 -180 c-60 -110 -80 -300 -20 -430 c30 130 50 270 20 430z" fill="#38A169"/><path d="M0 -180 c50 -80 160 -130 230 -130 c-80 30 -150 90 -200 160z" fill="#48BB78"/>
    <path d="M0 -180 c-90 -40 -200 -40 -260 -10 c90 -10 170 0 240 30z" fill="#276749"/></g>`;
}

// a low round coffee table on the rug with a notebook, a cup and a small plant: lived-in, not a school desk
function table(x, y) {
  return `<ellipse cx="${x}" cy="${y + 96}" rx="230" ry="30" fill="#0D1F4A" fill-opacity="0.12"/>
    <rect x="${x - 12}" y="${y + 20}" width="24" height="76" fill="#3A3F4B"/><ellipse cx="${x}" cy="${y + 94}" rx="90" ry="14" fill="#3A3F4B"/>
    <ellipse cx="${x}" cy="${y + 24}" rx="220" ry="40" fill="#B48558"/><ellipse cx="${x}" cy="${y + 14}" rx="220" ry="40" fill="#D2A878"/>
    <g transform="translate(${x - 120} ${y - 12}) rotate(-8)"><rect width="140" height="40" rx="4" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="2"/><rect y="40" width="140" height="8" rx="2" fill="#1460C8"/></g>
    <g transform="translate(${x + 60} ${y - 30})"><rect x="-22" y="-10" width="44" height="46" rx="8" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="2"/><path d="M22 2 a12 12 0 0 1 0 22" fill="none" stroke="#E2E8F0" stroke-width="5"/><ellipse cx="0" cy="-10" rx="22" ry="6" fill="#6B4226"/></g>
    <g transform="translate(${x + 150} ${y - 4})"><path d="M-20 0 h40 l-6 -40 h-28z" fill="#F5F1EA" stroke="#E2DACB" stroke-width="2"/><path d="M0 -40 c-10 -40 -40 -56 -60 -60 c30 6 48 24 60 46 c4 -36 24 -60 50 -66 c-18 20 -30 48 -34 80z" fill="#38A169"/></g>`;
}

export function roomSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>
    <linearGradient id="rmWall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FAF8F4"/><stop offset="1" stop-color="#EEE9E1"/></linearGradient>
    <linearGradient id="rmOak" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C79A6B"/><stop offset="1" stop-color="#A8774B"/></linearGradient>
    <linearGradient id="rmWash" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF4DD" stop-opacity="0.45"/><stop offset="0.5" stop-color="#FFF4DD" stop-opacity="0"/><stop offset="1" stop-color="#3B2414" stop-opacity="0.18"/></linearGradient>
    <linearGradient id="rmFloor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E4D2B8"/><stop offset="1" stop-color="#CDB391"/></linearGradient>
    <linearGradient id="rmSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8CC8F0"/><stop offset="0.7" stop-color="#F6DDB8"/><stop offset="1" stop-color="#F3C99A"/></linearGradient>
    <radialGradient id="rmRug" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#F3EEE6"/><stop offset="0.85" stop-color="#E7DFD2"/><stop offset="1" stop-color="#D9CFBF"/></radialGradient>
    <linearGradient id="rmConsole" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2A2F3A"/><stop offset="1" stop-color="#1A1E26"/></linearGradient>
    <filter id="rmGlow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="40"/></filter>
    <filter id="rmSoftGlow" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="10"/></filter>
    <filter id="rmSun" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="22"/></filter>
    <filter id="rmBokeh" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="18"/></filter>
    <filter id="rmSoft" x="-10%" y="-10%" width="120%" height="130%"><feGaussianBlur in="SourceAlpha" stdDeviation="14"/><feOffset dy="10"/><feComponentTransfer><feFuncA type="linear" slope="0.14"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    ${PROP_DEFS}</defs>
    ${rect(0, 0, W, FLOOR, 'url(#rmWall)')}
    ${rect(0, 0, W, 70, '#FFFFFF')}${rect(0, 70, W, 4, '#E7E1D7')}
    ${windowWall()}
    ${featureWall()}
    ${niche()}
    ${linearLight(CX, 900)}
    ${rect(0, FLOOR, W, H - FLOOR, 'url(#rmFloor)')}
    ${Array.from({ length: 22 }, (_, i) => `<line x1="${i * 130 - 150}" y1="${FLOOR}" x2="${(i * 130 - 150 - CX) * 2.2 + CX}" y2="${H}" stroke="#B89A74" stroke-opacity="0.28" stroke-width="2.5"/>`).join('')}
    ${rect(0, FLOOR, W, 8, '#C9B08E')}
    <ellipse cx="${CX}" cy="${FLOOR + 210}" rx="900" ry="150" fill="url(#rmRug)"/><ellipse cx="${CX}" cy="${FLOOR + 210}" rx="860" ry="132" fill="none" stroke="#CFC2AE" stroke-width="3"/>
    <ellipse cx="${CX}" cy="${FLOOR + 18}" rx="${(S.x1 - S.x0) / 2 + 40}" ry="14" fill="#0D1F4A" fill-opacity="0.18" filter="url(#rmSoftGlow)"/>
    <g filter="url(#rmSoft)"><rect x="${S.x0 + 40}" y="${FLOOR - 70}" width="${S.x1 - S.x0 - 80}" height="78" rx="10" fill="url(#rmConsole)"/></g>
    ${[0, 1, 2].map(i => rect(S.x0 + 70 + i * ((S.x1 - S.x0 - 140) / 3), FLOOR - 58, (S.x1 - S.x0 - 140) / 3 - 16, 52, '#2F3542', 'rx="6"')).join('')}
    ${rect(S.x0 + 40, FLOOR - 72, S.x1 - S.x0 - 80, 4, '#8FD3FF', 'fill-opacity="0.6"')}
    ${bigPlant(300, 1.0)}${bigPlant(2000, 0.9, true)}${table(CX + 760, FLOOR + 250)}
    <g filter="url(#rmBokeh)" opacity="0.9"><path d="M-40 1440 c40 -200 160 -320 320 -360 c-90 90 -150 220 -170 360z" fill="#276749"/><path d="M0 1440 c90 -140 240 -200 380 -190 c-130 50 -230 120 -290 190z" fill="#2F855A"/>
      <path d="M2600 1440 c-40 -220 -170 -340 -330 -380 c90 100 150 240 170 380z" fill="#276749"/><path d="M2560 1440 c-100 -130 -250 -180 -380 -160 c130 50 230 110 290 160z" fill="#38A169"/></g>
  </svg>`;
}

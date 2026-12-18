// The classroom, drawn in vector to match the white learning screens: a bright, calm room with daylight from a big window, a soft blue accent
// wall with the TV on it, pendant lamps, shelves of binders and plants, a light oak floor, and rows of student desks seen from the back.
// It replaces the old dark starship picture. It uses the same 2560 x 1440 picture space and the same TV position as the old room
// (assets/studio/manifest.json), so the camera, the TV and the characters line up without any other change.
//   roomSvg() -> the whole room as one SVG (drawn once per video, then reused for every frame)
import { lockup } from '../video/brand.mjs';
import { prop, PROP_DEFS } from './props.mjs';

const W = 2560, H = 1440;
export const SCREEN = { x0: 782.8, y0: 388.6, x1: 1777.2, y1: 947.3 };       // the TV's picture area, as in the manifest
const FLOOR = 1000;

const rect = (x, y, w, h, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${extra}/>`;

function windowWall() {
  const x = 90, y = 250, w = 470, h = 640;
  const towers = [[0, 260, 90], [100, 190, 70], [180, 300, 80], [270, 220, 60], [340, 280, 90]]
    .map(([tx, th, tw], i) => rect(x + 20 + tx, y + h - th, tw, th, i % 2 ? '#A9CBEE' : '#C2DBF4') + Array.from({ length: Math.floor(th / 40) }, (_, r) => rect(x + 32 + tx, y + h - th + 16 + r * 40, tw - 24, 14, '#FFFFFF', 'fill-opacity="0.5"')).join('')).join('');
  return `<g filter="url(#rmSoft)">${rect(x - 22, y - 22, w + 44, h + 44, '#FFFFFF', 'rx="10"')}</g>
    <clipPath id="rmWin"><rect x="${x}" y="${y}" width="${w}" height="${h}"/></clipPath>
    <g clip-path="url(#rmWin)">${rect(x, y, w, h, 'url(#rmSky)')}
      <g fill="#FFFFFF" fill-opacity="0.95"><ellipse cx="${x + 140}" cy="${y + 120}" rx="70" ry="24"/><ellipse cx="${x + 100}" cy="${y + 130}" rx="40" ry="18"/><ellipse cx="${x + 360}" cy="${y + 210}" rx="56" ry="18"/></g>
      ${towers}${rect(x, y + h - 20, w, 20, '#8DB3DE')}</g>
    ${rect(x + w / 2 - 7, y, 14, h, '#FFFFFF')}${rect(x, y + h * 0.45, w, 12, '#FFFFFF')}
    <path d="M${x - 40} ${y - 50} h120 c-20 200 -10 420 40 ${h + 90} h-160z" fill="#FFFFFF" fill-opacity="0.85"/><path d="M${x + w + 40} ${y - 50} h-110 c20 200 10 420 -30 ${h + 90} h140z" fill="#FFFFFF" fill-opacity="0.85"/>
    <rect x="${x - 60}" y="${y - 62}" width="${w + 120}" height="14" rx="7" fill="#C9D6EA"/>
    <path d="M${x} ${y + h} L${x + 380} ${FLOOR + 300} L${x + 900} ${FLOOR + 300} L${x + w} ${y + h}z" fill="#FFF7E0" fill-opacity="0.35"/>`;
}

function shelf() {
  const x = 1930, w = 500;
  const row = (y, items) => `${rect(x, y, w, 18, '#C9A27A', 'rx="4"')}${items}`;
  const binders = (y) => [0, 1, 2, 3, 4, 5].map(i => `<rect x="${x + 24 + i * 50}" y="${y - 128 + (i % 2) * 8}" width="40" height="${128 - (i % 2) * 8}" rx="5" fill="${['#1460C8', '#0D1F4A', '#5BC8F5', '#1246A0', '#F2B134', '#34D399'][i]}"/><rect x="${x + 32 + i * 50}" y="${y - 96}" width="24" height="16" rx="3" fill="#FFFFFF" fill-opacity="0.85"/>`).join('');
  return `${row(420, binders(420) + prop('cap', x + 410, 370, 120))}
    ${row(640, prop('contract', x + 90, 560, 150, { tilt: -6 }) + prop('calendar', x + 250, 570, 120) + prop('bulb', x + 400, 560, 140))}
    ${row(860, binders(860) + `<g transform="translate(${x + 420} 860)"><path d="M-40 0 h80 l-10 -70 h-60z" fill="#FFFFFF" stroke="#DCE4F0" stroke-width="3"/><path d="M0 -70 c-10 -60 -60 -90 -90 -100 c40 0 70 30 90 70 c10 -60 40 -100 80 -110 c-30 30 -50 80 -60 140z" fill="#34D399"/><path d="M0 -70 c-30 -40 -40 -110 -10 -160 c10 50 20 100 10 160z" fill="#059669"/></g>`)}`;
}

function plant(x, s = 1) {
  return `<g transform="translate(${x} ${FLOOR}) scale(${s})"><ellipse cx="0" cy="6" rx="90" ry="14" fill="#0D1F4A" fill-opacity="0.08"/><path d="M-60 0 h120 l-16 -150 h-88z" fill="#FFFFFF" stroke="#DCE4F0" stroke-width="4"/>
    <path d="M0 -150 c-20 -120 -120 -170 -180 -190 c80 10 140 60 180 130 c20 -120 80 -190 160 -210 c-60 60 -100 150 -120 270z" fill="#34D399"/>
    <path d="M0 -150 c-50 -80 -70 -220 -20 -320 c20 100 40 200 20 320z" fill="#059669"/><path d="M0 -150 c40 -60 120 -90 170 -90 c-60 20 -110 60 -150 110z" fill="#10B981"/></g>`;
}

function lamp(x) {
  return `<line x1="${x}" y1="0" x2="${x}" y2="150" stroke="#0D1F4A" stroke-width="4"/><path d="M${x - 70} 210 a70 70 0 0 1 140 0z" fill="#0D1F4A"/><ellipse cx="${x}" cy="212" rx="48" ry="10" fill="#FDE68A"/>
    <ellipse cx="${x}" cy="230" rx="260" ry="90" fill="#FFF3C4" fill-opacity="0.35" filter="url(#rmGlow)"/>`;
}

function desks() {
  // rows of student desks seen from the back of the room, each with a closed laptop or an open notebook
  const one = (x, y, k, i) => `<g transform="translate(${x} ${y}) scale(${k})"><ellipse cx="0" cy="150" rx="190" ry="20" fill="#0D1F4A" fill-opacity="0.08"/>
    <rect x="-170" y="0" width="340" height="26" rx="8" fill="#E7D3B5"/><rect x="-160" y="26" width="16" height="120" fill="#B9A38A"/><rect x="144" y="26" width="16" height="120" fill="#B9A38A"/>
    ${i % 2 ? `<rect x="-80" y="-14" width="160" height="14" rx="4" fill="#94A3B8"/><rect x="-74" y="-16" width="148" height="4" rx="2" fill="#CBD5E1"/>` : `<rect x="-70" y="-10" width="120" height="10" rx="2" fill="#FFFFFF" stroke="#DCE4F0" stroke-width="2"/><rect x="60" y="-8" width="56" height="8" rx="4" fill="#1460C8"/>`}
    <path d="M-90 60 h180 a20 20 0 0 1 20 20 v80 h-220 v-80 a20 20 0 0 1 20 -20z" fill="${['#1460C8', '#5BC8F5', '#0D1F4A', '#34D399'][i % 4]}"/><rect x="-80" y="160" width="12" height="70" fill="#64748B"/><rect x="68" y="160" width="12" height="70" fill="#64748B"/></g>`;
  return [one(560, 1150, 1, 0), one(1060, 1150, 1, 1), one(1500, 1150, 1, 2), one(2000, 1150, 1, 3), one(320, 1290, 1.25, 1), one(900, 1290, 1.25, 2), one(1660, 1290, 1.25, 0), one(2240, 1290, 1.25, 1)].join('');
}

export function roomSvg() {
  const S = SCREEN;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>
    <linearGradient id="rmWall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F7FAFE"/><stop offset="1" stop-color="#E5ECF6"/></linearGradient>
    <linearGradient id="rmAccent" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#DCEAFB"/><stop offset="1" stop-color="#C9DCF4"/></linearGradient>
    <linearGradient id="rmFloor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E8D6BC"/><stop offset="1" stop-color="#D9C2A2"/></linearGradient>
    <linearGradient id="rmSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7CC4F2"/><stop offset="1" stop-color="#DDF1FF"/></linearGradient>
    <radialGradient id="rmRug" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#1460C8" stop-opacity="0.22"/><stop offset="1" stop-color="#1460C8" stop-opacity="0.10"/></radialGradient>
    <filter id="rmGlow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="40"/></filter>
    <filter id="rmSoft" x="-10%" y="-10%" width="120%" height="130%"><feGaussianBlur in="SourceAlpha" stdDeviation="14"/><feOffset dy="10"/><feComponentTransfer><feFuncA type="linear" slope="0.12"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    ${PROP_DEFS}</defs>
    ${rect(0, 0, W, FLOOR, 'url(#rmWall)')}
    ${rect(0, 0, W, 60, '#FFFFFF')}${rect(0, 60, W, 6, '#DCE4F0')}
    ${rect(0, FLOOR - 150, W, 150, '#EDF2F9')}${rect(0, FLOOR - 150, W, 4, '#D5DFEC')}
    <g filter="url(#rmSoft)"><rect x="${S.x0 - 120}" y="${S.y0 - 150}" width="${S.x1 - S.x0 + 240}" height="${FLOOR - S.y0 + 150}" rx="20" fill="url(#rmAccent)"/></g>
    ${Array.from({ length: 14 }, (_, i) => rect(S.x0 - 100 + i * ((S.x1 - S.x0 + 200) / 13), S.y0 - 130, 3, FLOOR - S.y0 + 120, '#FFFFFF', 'fill-opacity="0.35"')).join('')}
    <g transform="translate(${(S.x0 + S.x1) / 2 - 131 * 1.05 - 60} ${S.y0 - 118})">${lockup(0, 0, 1.05, { id: 'rmLogo' })}<text x="${262 * 1.05 + 14}" y="46" font-family="Inter" font-size="34" font-weight="600" fill="#1460C8">Academy</text></g>
    ${lamp(640)}${lamp(1920)}
    ${windowWall()}
    ${shelf()}
    ${rect(0, FLOOR, W, H - FLOOR, 'url(#rmFloor)')}
    ${Array.from({ length: 16 }, (_, i) => `<line x1="${i * 170 - 200}" y1="${FLOOR}" x2="${i * 250 - 700}" y2="${H}" stroke="#C9AE8A" stroke-opacity="0.35" stroke-width="3"/>`).join('')}
    ${rect(0, FLOOR, W, 10, '#CDB596')}
    <ellipse cx="${(S.x0 + S.x1) / 2}" cy="${FLOOR + 70}" rx="760" ry="70" fill="url(#rmRug)"/>
    <g filter="url(#rmSoft)"><rect x="${S.x0 + 60}" y="${S.y1 + 34}" width="${S.x1 - S.x0 - 120}" height="20" rx="8" fill="#FFFFFF"/></g>
    ${plant(2480, 0.9)}${plant(1870, 0.7)}
    ${desks()}
  </svg>`;
}

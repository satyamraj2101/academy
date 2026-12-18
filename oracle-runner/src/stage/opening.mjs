// The opening screen of every lesson video: a white screen, the SpotCLM logo drawn in at the centre, and a welcome to the student.
// No characters and no room: just the brand, so every video starts the same calm way. It lasts OPENING seconds and then fades into the classroom.
//   openingSvg(t, { title }) -> SVG content for one 1920x1080 frame at time t (0..OPENING)
import { cometParts, GLYPHS } from '../video/brand.mjs';
import { esc } from './theme.mjs';
import { prop, PROP_DEFS } from './props.mjs';

export const OPENING = 5.2;          // seconds on screen before the classroom fades in
export const OPENING_FADE = 0.5;     // the cross-fade into the classroom, at the end of the opening

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const seg = (t, a, b) => clamp((t - a) / (b - a));
const easeOut = (x) => 1 - Math.pow(1 - x, 3);
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const backOut = (x) => { const c = 1.9; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };

const word = (x, y, s, size, fill, { w = 800, ls = -1.4, op = 1, anchor = 'start' } = {}) =>
  `<text x="${x}" y="${y}" font-family="Inter" font-size="${size}" font-weight="${w}" letter-spacing="${ls}" fill="${fill}" fill-opacity="${op.toFixed(3)}" text-anchor="${anchor}">${esc(s)}</text>`;

// The things a student will meet in the course, floating round the logo: [prop, x, y, size, tilt]
const ORBIT = [['contract', 330, 330, 320, -8], ['calendar', 1600, 300, 270, 8], ['shield', 300, 800, 250, -6], ['coins', 1640, 800, 280, 6],
  ['pen', 700, 170, 190, 12], ['checklist', 1250, 160, 190, -8], ['magnifier', 620, 960, 190, -10], ['bulb', 1320, 960, 190, 8]];

/**
 * One frame of the opening. The logo is the official lockup (262 x 64 units), drawn at scale K and centred on its letters:
 *   0.10-1.30 s  the course's objects glide in from the edges with a small spring, then float
 *   0.30-1.30 s  the comet ring sweeps round in the middle of the screen, large, turning a little as it lands
 *   1.15-1.60 s  its core pops in, and a soft ripple runs out from it
 *   1.50-2.10 s  the ring settles into its place in the word, and "Sp" and "tCLM" slide out from behind it
 *   2.30-3.00 s  a sheen of light runs across the logo; "Welcome to SpotCLM Academy" rises in under it
 *   2.80-3.50 s  the lesson's title, if there is one; little sparkles twinkle round the logo
 */
export function openingSvg(t, { title = '' } = {}) {
  const K = 3.3, GX = 115.8, x0 = 960 - GX * K, y0 = 330;
  const fx = x0 + 79.76 * K, fy = y0 + 32.76 * K, fr = 16.66 * K;
  const cx = 960, cy = 440, cr = fr * 2.6;
  const m = easeInOut(seg(t, 1.5, 2.1));
  const rx = cx + (fx - cx) * m, ry = cy + (fy - cy) * m, rr = cr + (fr - cr) * m;
  const sweep = easeInOut(seg(t, 0.3, 1.3)), core = backOut(seg(t, 1.15, 1.6)), spin = (1 - easeOut(seg(t, 0.3, 1.45))) * -70;
  const ring = cometParts(0, 0, rr, { sweep, core: clamp(core, 0, 1.25), id: 'opRing' });
  const rp = seg(t, 1.2, 2.2), ripple = rp > 0 && rp < 1 ? `<circle cx="${cx}" cy="${cy}" r="${(cr * (1 + 1.8 * easeOut(rp))).toFixed(1)}" fill="none" stroke="#5BC8F5" stroke-width="${(5 * (1 - rp) + 1).toFixed(1)}" stroke-opacity="${(0.5 * (1 - rp)).toFixed(3)}"/>` : '';
  const wp = easeOut(seg(t, 1.7, 2.3));
  const left = wp > 0 ? `<g transform="translate(${((1 - wp) * 40).toFixed(1)} 0)" opacity="${wp.toFixed(3)}"><path d="${GLYPHS.sp}" fill="#0D1F4A"/></g>` : '';
  const right = wp > 0 ? `<g transform="translate(${(-(1 - wp) * 40).toFixed(1)} 0)" opacity="${wp.toFixed(3)}"><path d="${GLYPHS.t}" fill="#0D1F4A"/><path d="${GLYPHS.clm}" fill="#1246A0"/></g>` : '';
  // the sheen: a soft white band sliding across the letters, clipped to them
  const sh = seg(t, 2.3, 3.0), sheen = sh > 0 && sh < 1 ? `<clipPath id="opClip"><path d="${GLYPHS.sp}"/><path d="${GLYPHS.t}"/><path d="${GLYPHS.clm}"/></clipPath>
    <g clip-path="url(#opClip)"><rect x="${(-60 + 330 * easeInOut(sh)).toFixed(1)}" y="-10" width="34" height="90" fill="url(#opSheen)" transform="skewX(-20)"/></g>` : '';
  const logo = `<g transform="translate(${x0.toFixed(1)} ${y0}) scale(${K})">${left}${right}${sheen}</g>
    ${ripple}<g transform="translate(${rx.toFixed(1)} ${ry.toFixed(1)}) rotate(${spin.toFixed(2)})">${ring}</g>`;
  // the course's objects, gliding in and floating; the farther ones a little paler
  const props = ORBIT.map(([name, x, y, size, tilt], i) => {
    const p = seg(t, 0.1 + i * 0.07, 0.95 + i * 0.07);
    if (p <= 0) return '';
    const b = backOut(p), dx = x - 960, dy = y - 540, k = 0.55 + 0.45 * b;
    const px = x + dx * 0.7 * (1 - b) + 10 * Math.sin(t * 0.9 + i), py = y + dy * 0.7 * (1 - b) + 12 * Math.sin(t * 1.3 + i * 1.7);
    return prop(name, px, py, size * k, { t, tilt: tilt + 4 * Math.sin(t * 0.8 + i), op: Math.min(1, p * 2) * (size < 200 ? 0.9 : 1) });
  }).join('');
  // sparkles round the logo once it has formed
  const sp = seg(t, 2.2, 5);
  const sparkles = sp > 0 ? [[640, 300, 0], [1290, 290, 1.3], [700, 560, 2.1], [1250, 540, 0.7], [960, 230, 1.7]].map(([x, y, ph]) => {
    const tw = Math.max(0, Math.sin(t * 3 + ph)), k = 0.4 + 0.8 * tw;
    return `<path transform="translate(${x} ${y}) scale(${k.toFixed(3)})" d="M0 -16 L4 -4 L16 0 L4 4 L0 16 L-4 4 L-16 0 L-4 -4Z" fill="${ph > 1 ? '#5BC8F5' : '#F2B134'}" fill-opacity="${(0.9 * tw * Math.min(1, sp * 4)).toFixed(3)}"/>`;
  }).join('') : '';
  // the welcome and the lesson's title
  const w1 = easeOut(seg(t, 2.3, 3.0)), w2 = easeOut(seg(t, 2.8, 3.5)), ln = easeOut(seg(t, 2.2, 2.9));
  const welcome = w1 > 0 ? `<g transform="translate(0 ${((1 - w1) * 26).toFixed(1)})">${word(960, 680, 'Welcome to SpotCLM Academy', 64, '#0D1F4A', { anchor: 'middle', ls: -0.8, op: w1 })}</g>` : '';
  const rule = ln > 0 ? `<rect x="${(960 - 90 * ln).toFixed(1)}" y="590" width="${(180 * ln).toFixed(1)}" height="6" rx="3" fill="url(#opAccent)"/>` : '';
  const sub = title && w2 > 0 ? `<g transform="translate(0 ${((1 - w2) * 20).toFixed(1)})">${word(960, 756, `Today: ${title}`, 38, '#475569', { w: 500, ls: 0, anchor: 'middle', op: w2 })}</g>` : '';
  // the screen: white, with two very soft comet-blue lights drifting slowly
  const d = t * 14;
  return `<defs>
      <linearGradient id="opBg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#F3F7FD"/></linearGradient>
      <linearGradient id="opAccent" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5BC8F5"/><stop offset="1" stop-color="#1460C8"/></linearGradient>
      <filter id="opBlur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="90"/></filter>
      <linearGradient id="opSheen" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0"/><stop offset="0.5" stop-color="#FFFFFF" stop-opacity="0.85"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>
      <radialGradient id="opSpot" cx="0.5" cy="0.45" r="0.5"><stop offset="0" stop-color="#FFFFFF"/><stop offset="0.6" stop-color="#FFFFFF" stop-opacity="0.6"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></radialGradient>
      ${PROP_DEFS}
    </defs>
    <rect width="1920" height="1080" fill="url(#opBg)"/>
    <circle cx="${(360 + d).toFixed(1)}" cy="240" r="340" fill="#5BC8F5" fill-opacity="0.12" filter="url(#opBlur)"/>
    <circle cx="${(1580 - d).toFixed(1)}" cy="860" r="380" fill="#1460C8" fill-opacity="0.08" filter="url(#opBlur)"/>
    ${props}<ellipse cx="960" cy="520" rx="760" ry="380" fill="url(#opSpot)"/>${logo}${sparkles}${rule}${welcome}${sub}`;
}

/** A soft chime for the moment the logo's core lands: three rising bell notes, quiet, mixed into the room's sound. */
export function openingChime(master, rate, at = 1.18) {
  for (const [f, dt, a] of [[784, 0, 0.09], [1047, 0.11, 0.08], [1568, 0.22, 0.06]]) {
    const o = Math.round((at + dt) * rate), n = Math.round(1.6 * rate);
    for (let i = 0; i < n && o + i < master.length; i++) {
      const x = i / rate, env = Math.min(1, x / 0.008) * Math.exp(-x * 3.2);
      master[o + i] += a * env * (Math.sin(2 * Math.PI * f * x) + 0.25 * Math.sin(2 * Math.PI * f * 2 * x));
    }
  }
}

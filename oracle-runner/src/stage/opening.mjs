// The opening screen of every lesson video: a white screen, the SpotCLM logo drawn in at the centre, and a welcome to the student.
// No characters and no room: just the brand, so every video starts the same calm way. It lasts OPENING seconds and then fades into the classroom.
//   openingSvg(t, { title }) -> SVG content for one 1920x1080 frame at time t (0..OPENING)
import { cometParts, GLYPHS } from '../video/brand.mjs';
import { esc } from './theme.mjs';

export const OPENING = 4.4;          // seconds on screen before the classroom fades in
export const OPENING_FADE = 0.5;     // the cross-fade into the classroom, at the end of the opening

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const seg = (t, a, b) => clamp((t - a) / (b - a));
const easeOut = (x) => 1 - Math.pow(1 - x, 3);
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const backOut = (x) => { const c = 1.9; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };

const word = (x, y, s, size, fill, { w = 800, ls = -1.4, op = 1, anchor = 'start' } = {}) =>
  `<text x="${x}" y="${y}" font-family="Inter" font-size="${size}" font-weight="${w}" letter-spacing="${ls}" fill="${fill}" fill-opacity="${op.toFixed(3)}" text-anchor="${anchor}">${esc(s)}</text>`;

/**
 * One frame of the opening. The logo is the official lockup (262 x 64 units), drawn at scale K and centred on its letters:
 *   0.15-1.10 s  the comet ring sweeps round in the middle of the screen, large, turning a little as it lands
 *   0.95-1.40 s  its core pops in, and a soft ripple runs out from it
 *   1.25-1.85 s  the ring settles into its place in the word, and "Sp" and "tCLM" slide out from behind it
 *   2.00-2.70 s  "Welcome to SpotCLM Academy" rises in under the logo
 *   2.50-3.20 s  the lesson's title, if there is one
 */
export function openingSvg(t, { title = '' } = {}) {
  const K = 3.3, GX = 115.8, x0 = 960 - GX * K, y0 = 330;                   // the letters run from about 5 to 226 units: centre them, not the box
  const fx = x0 + 79.76 * K, fy = y0 + 32.76 * K, fr = 16.66 * K;           // where the ring sits in the lockup
  const cx = 960, cy = 440, cr = fr * 2.6;                                  // where it is drawn first
  const m = easeInOut(seg(t, 1.25, 1.85));
  const rx = cx + (fx - cx) * m, ry = cy + (fy - cy) * m, rr = cr + (fr - cr) * m;
  const sweep = easeInOut(seg(t, 0.15, 1.1)), core = backOut(seg(t, 0.95, 1.4)), spin = (1 - easeOut(seg(t, 0.15, 1.3))) * -70;
  const ring = cometParts(0, 0, rr, { sweep, core: clamp(core, 0, 1.25), id: 'opRing' });
  const rp = seg(t, 1.0, 2.0), ripple = rp > 0 && rp < 1 ? `<circle cx="${cx}" cy="${cy}" r="${(cr * (1 + 1.8 * easeOut(rp))).toFixed(1)}" fill="none" stroke="#5BC8F5" stroke-width="${(5 * (1 - rp) + 1).toFixed(1)}" stroke-opacity="${(0.5 * (1 - rp)).toFixed(3)}"/>` : '';
  const wp = easeOut(seg(t, 1.45, 2.05));
  const left = wp > 0 ? `<g transform="translate(${((1 - wp) * 40).toFixed(1)} 0)" opacity="${wp.toFixed(3)}"><path d="${GLYPHS.sp}" fill="#0D1F4A"/></g>` : '';
  const right = wp > 0 ? `<g transform="translate(${(-(1 - wp) * 40).toFixed(1)} 0)" opacity="${wp.toFixed(3)}"><path d="${GLYPHS.t}" fill="#0D1F4A"/><path d="${GLYPHS.clm}" fill="#1246A0"/></g>` : '';
  const logo = `<g transform="translate(${x0.toFixed(1)} ${y0}) scale(${K})">${left}${right}</g>
    ${ripple}<g transform="translate(${rx.toFixed(1)} ${ry.toFixed(1)}) rotate(${spin.toFixed(2)})">${ring}</g>`;
  // the welcome and the lesson's title
  const w1 = easeOut(seg(t, 2.0, 2.7)), w2 = easeOut(seg(t, 2.5, 3.2)), ln = easeOut(seg(t, 1.9, 2.6));
  const welcome = w1 > 0 ? `<g transform="translate(0 ${((1 - w1) * 26).toFixed(1)})">${word(960, 680, 'Welcome to SpotCLM Academy', 64, '#0D1F4A', { anchor: 'middle', ls: -0.8, op: w1 })}</g>` : '';
  const rule = ln > 0 ? `<rect x="${(960 - 90 * ln).toFixed(1)}" y="590" width="${(180 * ln).toFixed(1)}" height="6" rx="3" fill="url(#opAccent)"/>` : '';
  const sub = title && w2 > 0 ? `<g transform="translate(0 ${((1 - w2) * 20).toFixed(1)})">${word(960, 756, `Today: ${title}`, 38, '#475569', { w: 500, ls: 0, anchor: 'middle', op: w2 })}</g>` : '';
  // the screen: white, with two very soft comet-blue lights drifting slowly
  const d = t * 14;
  return `<defs>
      <linearGradient id="opBg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#F3F7FD"/></linearGradient>
      <linearGradient id="opAccent" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5BC8F5"/><stop offset="1" stop-color="#1460C8"/></linearGradient>
      <filter id="opBlur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="90"/></filter>
    </defs>
    <rect width="1920" height="1080" fill="url(#opBg)"/>
    <circle cx="${(360 + d).toFixed(1)}" cy="240" r="340" fill="#5BC8F5" fill-opacity="0.12" filter="url(#opBlur)"/>
    <circle cx="${(1580 - d).toFixed(1)}" cy="860" r="380" fill="#1460C8" fill-opacity="0.08" filter="url(#opBlur)"/>
    ${logo}${rule}${welcome}${sub}`;
}

/** A soft chime for the moment the logo's core lands: three rising bell notes, quiet, mixed into the room's sound. */
export function openingChime(master, rate, at = 0.98) {
  for (const [f, dt, a] of [[784, 0, 0.09], [1047, 0.11, 0.08], [1568, 0.22, 0.06]]) {
    const o = Math.round((at + dt) * rate), n = Math.round(1.6 * rate);
    for (let i = 0; i < n && o + i < master.length; i++) {
      const x = i / rate, env = Math.min(1, x / 0.008) * Math.exp(-x * 3.2);
      master[o + i] += a * env * (Math.sin(2 * Math.PI * f * x) + 0.25 * Math.sin(2 * Math.PI * f * 2 * x));
    }
  }
}

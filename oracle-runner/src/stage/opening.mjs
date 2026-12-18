// The opening screen of every lesson video: a white screen, the SpotCLM logo drawn in at the centre, and a welcome to the student.
// No characters and no room: just the brand, so every video starts the same calm way. It lasts OPENING seconds and then fades into the classroom.
//   openingSvg(t, { title }) -> SVG content for one 1920x1080 frame at time t (0..OPENING)
import { cometParts, GLYPHS } from '../video/brand.mjs';
import { esc } from './theme.mjs';

export const OPENING = 5.2;          // seconds on screen before the classroom fades in
export const OPENING_FADE = 0.5;     // the cross-fade into the classroom, at the end of the opening

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const seg = (t, a, b) => clamp((t - a) / (b - a));
const easeOut = (x) => 1 - Math.pow(1 - x, 3);
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const backOut = (x) => { const c = 1.9; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };

const word = (x, y, s, size, fill, { w = 800, ls = -1.4, op = 1, anchor = 'start' } = {}) =>
  `<text x="${x}" y="${y}" font-family="Inter" font-size="${size}" font-weight="${w}" letter-spacing="${ls}" fill="${fill}" fill-opacity="${op.toFixed(3)}" text-anchor="${anchor}">${esc(s)}</text>`;

/**
 * One frame of the opening: calm and spacious, one thing at a time, on white.
 *   0.00-1.20 s  a soft blue light rises behind the centre, and three thin orbit lines draw themselves round it
 *   0.30-1.30 s  the comet ring sweeps round in the middle, large, with a faint glow
 *   1.15-1.60 s  its core pops in, and one ripple runs out
 *   1.50-2.10 s  the ring settles into its place in the word; the letters are uncovered from the ring outward
 *   2.30-3.00 s  a sheen of light crosses the logo; "Welcome to SpotCLM Academy" comes in, its letters drawing together
 *   2.80-3.50 s  the lesson's title, in a quiet pill
 */
export function openingSvg(t, { title = '' } = {}) {
  const K = 3.3, GX = 115.8, x0 = 960 - GX * K, y0 = 340;
  const fx = x0 + 79.76 * K, fy = y0 + 32.76 * K, fr = 16.66 * K;
  const cx = 960, cy = 450, cr = fr * 2.6;
  const m = easeInOut(seg(t, 1.5, 2.1));
  const rx = cx + (fx - cx) * m, ry = cy + (fy - cy) * m, rr = cr + (fr - cr) * m;
  const sweep = easeInOut(seg(t, 0.3, 1.3)), core = backOut(seg(t, 1.15, 1.6)), spin = (1 - easeOut(seg(t, 0.3, 1.45))) * -70;
  const ring = cometParts(0, 0, rr, { sweep, core: clamp(core, 0, 1.25), id: 'opRing' });
  const glow = easeOut(seg(t, 0.2, 1.4)) * (1 - 0.5 * m);
  const rp = seg(t, 1.2, 2.3), ripple = rp > 0 && rp < 1 ? `<circle cx="${cx}" cy="${cy}" r="${(cr * (1 + 1.6 * easeOut(rp))).toFixed(1)}" fill="none" stroke="#5BC8F5" stroke-width="${(3 * (1 - rp) + 1).toFixed(1)}" stroke-opacity="${(0.45 * (1 - rp)).toFixed(3)}"/>` : '';
  // the letters are uncovered from the ring outward (a mask that widens both ways), not slid in
  const wp = easeInOut(seg(t, 1.7, 2.4)), ringU = 79.76;
  const mask = `<mask id="opReveal"><rect x="${(ringU - 140 * wp).toFixed(1)}" y="-20" width="${(280 * wp).toFixed(1)}" height="110" fill="#FFFFFF"/></mask>`;
  const words = wp > 0 ? `<g mask="url(#opReveal)"><path d="${GLYPHS.sp}" fill="#0D1F4A"/><path d="${GLYPHS.t}" fill="#0D1F4A"/><path d="${GLYPHS.clm}" fill="#1246A0"/></g>` : '';
  const sh = seg(t, 2.4, 3.1), sheen = sh > 0 && sh < 1 ? `<clipPath id="opClip"><path d="${GLYPHS.sp}"/><path d="${GLYPHS.t}"/><path d="${GLYPHS.clm}"/></clipPath>
    <g clip-path="url(#opClip)"><rect x="${(-60 + 330 * easeInOut(sh)).toFixed(1)}" y="-10" width="34" height="90" fill="url(#opSheen)" transform="skewX(-20)"/></g>` : '';
  const logo = `<g transform="translate(${x0.toFixed(1)} ${y0}) scale(${K})"><defs>${mask}</defs>${words}${sheen}</g>
    ${ripple}<g transform="translate(${rx.toFixed(1)} ${ry.toFixed(1)}) rotate(${spin.toFixed(2)})">${ring}</g>`;
  // three thin orbit lines round the centre, drawn in one after another and turning very slowly
  const orbits = [[300, 0.0, 0.16], [420, 0.15, 0.11], [560, 0.3, 0.07]].map(([r, d, op], i) => {
    const p = easeInOut(seg(t, 0.05 + d, 1.25 + d)), c = 2 * Math.PI * r;
    return p > 0 ? `<circle cx="960" cy="470" r="${r}" fill="none" stroke="#1460C8" stroke-opacity="${op}" stroke-width="1.5" stroke-dasharray="${(c * p).toFixed(1)} ${c.toFixed(1)}" transform="rotate(${(-90 + (i % 2 ? -1 : 1) * t * 4).toFixed(2)} 960 470)"/>
      ${p >= 1 ? `<circle cx="${(960 + r * Math.cos(t * (0.35 - i * 0.08) + i * 2)).toFixed(1)}" cy="${(470 + r * Math.sin(t * (0.35 - i * 0.08) + i * 2)).toFixed(1)}" r="${5 - i}" fill="${['#5BC8F5', '#1460C8', '#F2B134'][i]}" fill-opacity="0.8"/>` : ''}` : '';
  }).join('');
  // the welcome and the lesson's title
  const w1 = easeOut(seg(t, 2.3, 3.0)), w2 = easeOut(seg(t, 2.8, 3.5)), ln = easeOut(seg(t, 2.2, 2.9));
  const welcome = w1 > 0 ? word(960, 700, 'Welcome to SpotCLM Academy', 60, '#0D1F4A', { w: 700, anchor: 'middle', ls: +(14 * (1 - w1) - 0.5).toFixed(2), op: w1 }) : '';
  const rule = ln > 0 ? `<rect x="${(960 - 90 * ln).toFixed(1)}" y="610" width="${(180 * ln).toFixed(1)}" height="6" rx="3" fill="url(#opAccent)"/>` : '';
  const tl = `Today: ${title}`, tw = Math.min(1300, tl.length * 19 + 80);
  const sub = title && w2 > 0 ? `<g transform="translate(0 ${((1 - w2) * 16).toFixed(1)})" opacity="${w2.toFixed(3)}"><rect x="${960 - tw / 2}" y="752" width="${tw}" height="64" rx="32" fill="#EEF5FF" stroke="#1460C8" stroke-opacity="0.2" stroke-width="1.5"/>${word(960, 795, tl, 32, '#1246A0', { w: 600, ls: 0, anchor: 'middle' })}</g>` : '';
  // the screen: white, with two very soft comet-blue lights drifting slowly
  const d = t * 14;
  return `<defs>
      <linearGradient id="opBg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#F3F7FD"/></linearGradient>
      <linearGradient id="opAccent" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5BC8F5"/><stop offset="1" stop-color="#1460C8"/></linearGradient>
      <filter id="opBlur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="90"/></filter>
      <linearGradient id="opSheen" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0"/><stop offset="0.5" stop-color="#FFFFFF" stop-opacity="0.85"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>
      <radialGradient id="opSpot" cx="0.5" cy="0.45" r="0.5"><stop offset="0" stop-color="#FFFFFF"/><stop offset="0.6" stop-color="#FFFFFF" stop-opacity="0.6"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="1920" height="1080" fill="url(#opBg)"/>
    <circle cx="${(360 + d).toFixed(1)}" cy="240" r="340" fill="#5BC8F5" fill-opacity="0.12" filter="url(#opBlur)"/>
    <circle cx="${(1580 - d).toFixed(1)}" cy="860" r="380" fill="#1460C8" fill-opacity="0.08" filter="url(#opBlur)"/>
    <circle cx="960" cy="460" r="430" fill="#5BC8F5" fill-opacity="${(0.16 * glow).toFixed(3)}" filter="url(#opBlur)"/>${orbits}${logo}${rule}${welcome}${sub}`;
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

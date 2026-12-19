// A picture inside a photo frame, framed the way a person would: the subject (the person, the document, the robot) is found in the picture,
// centred in the frame and scaled to fill about 70 percent of it, and never cut at the edge. Pictures that are a whole scene edge to edge are
// shown whole. What is left around a small subject is the picture's own background colour, so the frame never shows a gap.
import { Resvg } from '@resvg/resvg-js';
import { notePhoto } from './measure.mjs';

const N = 96;                                            // the picture is looked at this small: enough to find the subject, cheap to do
const cache = new Map();
const keyOf = (uri) => `${uri.length}|${uri.slice(30, 90)}|${uri.slice(-120)}`;

/**
 * Where the subject is in a picture drawn into a square (as the cards draw it: 'slice' fills the square, 'meet' shows it whole).
 * Returns { x, y, w, h } as fractions of the square, and bg, the background colour (null for a picture with a transparent background).
 */
export function subjectOf(uri, mode = 'slice') {
  const k = keyOf(uri) + mode;
  if (cache.has(k)) return cache.get(k);
  let out = { x: 0, y: 0, w: 1, h: 1, bg: null };
  try {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${N}" height="${N}"><image href="${uri}" width="${N}" height="${N}" preserveAspectRatio="xMidYMid ${mode}"/></svg>`;
    const px = new Resvg(svg).render().pixels;
    const at = (x, y) => { const i = (y * N + x) * 4; return [px[i], px[i + 1], px[i + 2], px[i + 3]]; };
    // the background: the most common colour along the border (transparent when the border is)
    const border = [];
    for (let i = 0; i < N; i++) border.push(at(i, 0), at(i, N - 1), at(0, i), at(N - 1, i));
    const clear = border.filter(p => p[3] < 40).length > border.length * 0.6;
    let bg = null;
    if (!clear) { const med = (j) => border.map(p => p[j]).sort((a, b) => a - b)[border.length >> 1]; bg = [med(0), med(1), med(2)]; }
    const xs = [], ys = [];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const p = at(x, y);
      const on = clear ? p[3] > 128 : p[3] > 60 && Math.abs(p[0] - bg[0]) + Math.abs(p[1] - bg[1]) + Math.abs(p[2] - bg[2]) > 54;
      if (on) { xs.push(x); ys.push(y); }
    }
    if (xs.length > N * N * 0.004) {
      // the subject's box, leaving out stray specks (the outermost half percent on each side)
      const q = (a, f) => { const s = [...a].sort((m, n) => m - n); return s[Math.min(s.length - 1, Math.max(0, Math.floor(f * (s.length - 1))))]; };
      const x0 = q(xs, 0.005), x1 = q(xs, 0.995) + 1, y0 = q(ys, 0.005), y1 = q(ys, 0.995) + 1;
      out = { x: x0 / N, y: y0 / N, w: (x1 - x0) / N, h: (y1 - y0) / N, bg: bg ? `rgb(${bg.join(',')})` : null };
    } else out.bg = bg ? `rgb(${bg.join(',')})` : null;
  } catch { /* a picture that cannot be read is shown as it is */ }
  cache.set(k, out);
  return out;
}

/** How a picture is placed in a square window of side `s` at (x, y): the picture's side and its top-left corner. */
export function placeSubject(sub, x, y, s, target = 0.7) {
  const big = Math.max(sub.w, sub.h, 0.05);
  // scaled so the subject fills `target` of the window, but a picture that already fills it is not blown up past the window, and the subject
  // always keeps a small margin (0.92 of the window at most), so a face or a hand at the picture's edge is never cut
  const hi = Math.min(3 * s, (0.92 * s) / big), lo = Math.min(s, hi);
  const side = Math.max(lo, Math.min(hi, (target * s) / big));
  const cx = sub.x + sub.w / 2, cy = sub.y + sub.h / 2;
  const ix = x + s / 2 - cx * side, iy = y + s / 2 - cy * side;
  return { side, ix, iy, subject: { x: ix + sub.x * side, y: iy + sub.y * side, w: sub.w * side, h: sub.h * side } };
}

/** The picture drawn in its window (clipped to it), with the subject framed. id names the clip path. */
export function framedPhoto(uri, id, x, y, s, { mode = 'slice', target = 0.7, rx = 0, fill } = {}) {
  const sub = subjectOf(uri, mode), p = placeSubject(sub, x, y, s, target);
  notePhoto({ x, y, w: s, h: s }, p.subject, { id });
  const back = fill || sub.bg || '#EEF4FB';
  // a cut-out character (transparent background) is drawn without its soft floor shadow, which would float in the photo
  const solid = sub.bg ? '' : ` filter="url(#${id}Solid)"`;
  return `${sub.bg ? '' : `<filter id="${id}Solid"><feComponentTransfer><feFuncA type="linear" slope="1.8" intercept="-0.8"/></feComponentTransfer></filter>`}<clipPath id="${id}"><rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${rx}"/></clipPath><g clip-path="url(#${id})"><rect x="${x}" y="${y}" width="${s}" height="${s}" fill="${back}"/>`
    + `<image href="${uri}" x="${p.ix.toFixed(1)}" y="${p.iy.toFixed(1)}" width="${p.side.toFixed(1)}" height="${p.side.toFixed(1)}" preserveAspectRatio="xMidYMid ${mode}"${solid}/></g>`;
}

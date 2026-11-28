// Puts a lesson clip together from the studio's pieces, frame by frame:
//   the room (rendered once in 3D), the lesson card (drawn as SVG), and Soomy and Indoo (rendered once as see-through sprites).
// The camera "zoom" is a plain 2D move over the room picture, ending exactly on the big screen, so the card is as sharp as it was drawn.
//   node studio3d/compose.mjs <outDir>      (reads studio3d/out/*.png and studio3d/cards/*.png)
import { Resvg } from '@resvg/resvg-js';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const here = (p) => decodeURIComponent(new URL(p, import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1');
const OUT = process.argv[2] || here('./clip/');
const FPS = 24, W = 1920, H = 1080;
const uri = (file) => `data:image/png;base64,${readFileSync(file).toString('base64')}`;
const FONTS = ['400Regular', '600SemiBold', '700Bold', '800ExtraBold'].map(w => here(`../assets/fonts/Inter_${w}.ttf`));

const plateW = uri(here('./out/plate_with.png')), plateE = uri(here('./out/plate_empty.png'));
const q = JSON.parse(readFileSync(here('./out/plate_with.json'), 'utf8')).screen; // tl, tr, br, bl in plate pixels
const PW = 2560;
const x0 = Math.min(q[0][0], q[3][0]), x1 = Math.max(q[1][0], q[2][0]), y0 = Math.min(q[0][1], q[1][1]), y1 = Math.max(q[2][1], q[3][1]);
const qw = x1 - x0, qh = y1 - y0;
const cards = { hook: uri(here('./cards/hook.png')), needs: uri(here('./cards/needs.png')), lily: uri(here('./cards/lilystory.png')) };
const sprites = { point: uri(here('./out/sprite_soomy_point.png')), rest: uri(here('./out/sprite_soomy_rest.png')), indoo: uri(here('./out/sprite_indoo.png')) };

// where the card sits in the teaching layout: a big window on the right, Soomy on the left
const WIN = { x: 420, y: 56, w: 1400 };
const m0 = W / PW, m1 = WIN.w / qw;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const seg = (t, a, b) => clamp((t - a) / (b - a));

// the shot timeline, in seconds
const T = { wideEnd: 1.8, zoomEnd: 4.0, cardSwap: 5.6, bubbleIn: 6.4, poseSwap: 7.0, end: 8.8 };

function frame(t) {
  const u = ease(seg(t, T.wideEnd, T.zoomEnd));              // 0 = whole room, 1 = teaching layout
  const push = 1 + 0.045 * seg(t, 0, T.wideEnd);              // a slow push-in while we look at the room
  const m = (m0 * push) * Math.pow(m1 / (m0 * push), u);       // zoom grows smoothly (exponential)
  const wgt = (m - m0) / (m1 - m0);
  const tx0 = (W - PW * m0 * push) / 2, ty0 = (H - 1440 * m0 * push) / 2;
  const tx1 = WIN.x - x0 * m1, ty1 = WIN.y - y0 * m1;
  const tx = tx0 + (tx1 - tx0) * clamp(wgt), ty = ty0 + (ty1 - ty0) * clamp(wgt);
  const swapPlate = ease(seg(u, 0.1, 0.7));                    // the room loses its characters as the camera moves in
  const dim = 0.34 * seg(u, 0.3, 1);
  const blur = 14 * seg(u, 0.4, 1);
  const sAlpha = ease(seg(u, 0.55, 1));                        // the presenters step in
  const cardFirst = t < T.cardSwap ? 1 : 1 - ease(seg(t, T.cardSwap, T.cardSwap + 0.5));
  const cardSecond = 1 - cardFirst;
  const cardImg = (name, op) => (op > 0.001 ? `<image href="${cards[name]}" x="${x0 - 1.5}" y="${y0 - 1.5}" width="${qw + 3}" height="${qh + 3}" opacity="${op.toFixed(3)}"/>` : '');
  const bob = Math.sin(t * 2.2) * 6;                           // a gentle idle sway so the presenters feel alive
  const soomyPose = t < T.poseSwap ? 1 : 1 - ease(seg(t, T.poseSwap, T.poseSwap + 0.35));
  const bub = ease(seg(t, T.bubbleIn, T.bubbleIn + 0.35));
  const bubble = bub > 0.001 ? `<g opacity="${bub.toFixed(3)}" transform="translate(0 ${(1 - bub) * 18})">
      <g filter="url(#sh)"><rect x="900" y="880" width="540" height="130" rx="34" fill="#E6F6FF" stroke="#7CD0F7" stroke-width="3"/><path d="M1436 960 l62 28 l-70 -8 z" fill="#E6F6FF" stroke="#7CD0F7" stroke-width="3"/><rect x="1422" y="950" width="24" height="26" fill="#E6F6FF"/></g>
      <rect x="924" y="860" width="132" height="34" rx="17" fill="#0284C7"/><text x="990" y="884" font-family="Inter" font-size="22" font-weight="700" fill="#FFFFFF" text-anchor="middle">Indoo AI</text>
      <text x="934" y="954" font-family="Inter" font-size="32" font-weight="600" fill="#0A1F4A">Only four? That sounds simple!</text></g>` : '';
  const sprite = (key, x, y, w, h, op) => (op > 0.001 ? `<image href="${sprites[key]}" x="${x}" y="${y}" width="${w}" height="${h}" opacity="${op.toFixed(3)}"/>` : '');
  const slide = (1 - sAlpha) * 120;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <filter id="bg" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="${blur.toFixed(2)}"/></filter>
    <filter id="sh" x="-30%" y="-30%" width="160%" height="170%"><feGaussianBlur in="SourceAlpha" stdDeviation="14"/><feOffset dy="12"/><feComponentTransfer><feFuncA type="linear" slope="0.45"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>
  <rect width="${W}" height="${H}" fill="#050F2B"/>
  <g transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${m.toFixed(5)})">
    <g filter="url(#bg)"><image href="${plateW}" x="0" y="0" width="${PW}" height="1440" opacity="${(1 - swapPlate).toFixed(3)}"/><image href="${plateE}" x="0" y="0" width="${PW}" height="1440" opacity="${swapPlate.toFixed(3)}"/></g>
  </g>
  <rect width="${W}" height="${H}" fill="#050F2B" opacity="${dim.toFixed(3)}"/>
  <g transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${m.toFixed(5)})">${cardImg('hook', cardFirst)}${cardImg('needs', cardSecond)}</g>
  <g transform="translate(${(-slide).toFixed(1)} ${bob.toFixed(1)})">${sprite('point', -150, 260, 820, 820, sAlpha * soomyPose)}${sprite('rest', -150, 260, 820, 820, sAlpha * (1 - soomyPose))}</g>
  <g transform="translate(0 ${(bob * 0.6).toFixed(1)})">${sprite('indoo', 1470, 780, 400, 533, sAlpha)}</g>
  ${bubble}
</svg>`;
}

mkdirSync(OUT, { recursive: true });
const frames = Math.round(T.end * FPS);
for (let i = 0; i < frames; i++) {
  const svg = frame(i / FPS);
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: W }, font: { fontFiles: FONTS, loadSystemFonts: false, defaultFontFamily: 'Inter' } }).render().asPng();
  writeFileSync(`${OUT}/f${String(i).padStart(4, '0')}.png`, png);
  if (i % 24 === 0) console.log('frame', i, '/', frames);
}
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', String(FPS), '-i', `${OUT}/f%04d.png`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', `${OUT}/clip.mp4`]);
console.log('wrote', `${OUT}/clip.mp4`, frames, 'frames');

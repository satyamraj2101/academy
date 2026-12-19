// The stage: draws any frame of a lesson video from the timeline.
//   - the 3D room (rendered once) with the big screen, and the camera move between the whole room and the close teaching layout
//   - the lesson card, as vector graphics placed exactly on the screen, with items appearing at the words that trigger them
//   - Soomy (pose pictures, a face that moves with his voice), Indoo (with her bubble) beside the card
import { Resvg } from '@resvg/resvg-js';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderCard, IDLE_CARD } from './cards.mjs';
import { cameraAt } from './timeline.mjs';
import { esc } from './theme.mjs';
import { openingSvg, OPENING_FADE } from './opening.mjs';
import { roomSvg, boardSvg, roomTextureSvg } from './room.mjs';

// the bright vector classroom (room.mjs) instead of the old dark starship picture; STAGE_ROOM=classic brings the old one back
const VROOM = process.env.STAGE_ROOM !== 'classic';
import { FONT_FILES } from './measure.mjs';

const DIR = fileURLToPath(new URL('../../assets/studio/', import.meta.url));
const FONT_DIR = fileURLToPath(new URL('../../assets/fonts/', import.meta.url));
const FONTS = FONT_FILES;
export const W = 1920, H = 1080;
const WIN = { x: 340, y: 50, w: 1560 };               // where the lesson card sits in the teaching layout
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const seg = (t, a, b) => clamp((t - a) / (b - a));
const uri = (buf) => `data:image/png;base64,${buf.toString('base64')}`;
const png = (svg, width = W) => new Resvg(svg, { fitTo: { mode: 'width', value: width }, font: { fontFiles: FONTS, loadSystemFonts: false, defaultFontFamily: 'Inter' } }).render().asPng();

export class Stage {
  constructor(timeline) {
    this.tl = timeline;
    const man = JSON.parse(readFileSync(join(DIR, 'manifest.json'), 'utf8'));
    this.man = man;
    const q = man.plate.screen;
    this.q = { x0: Math.min(q[0][0], q[3][0]), x1: Math.max(q[1][0], q[2][0]), y0: Math.min(q[0][1], q[1][1]), y1: Math.max(q[2][1], q[3][1]) };
    this.qw = this.q.x1 - this.q.x0; this.qh = this.q.y1 - this.q.y0;
    this.m0 = W / man.plate.w; this.m1 = WIN.w / this.qw;
    this.tx1 = WIN.x - this.q.x0 * this.m1; this.ty1 = WIN.y - this.q.y0 * this.m1;
    const f = (n) => readFileSync(join(DIR, n));
    // the room with its lights on (the wide shot) and dimmed for the lesson (the camera fades from one to the other as it moves in)
    // The 3D studio (rendered by studio3d/studio.py) when its pictures are there, else the same room drawn in vector.
    if (VROOM && existsSync(join(DIR, 'room_lit.png')) && existsSync(join(DIR, 'room_dim.png'))) {
      this.plateW = uri(f('room_lit.png')); this.plateE = uri(f('room_dim.png'));
      // the board beside the TV, in room-picture pixels [x0, y0, x1, y1] (studio3d/studio.py writes it): the stage writes the lesson's outline on it
      const rj = existsSync(join(DIR, 'room.json')) ? JSON.parse(readFileSync(join(DIR, 'room.json'), 'utf8')) : {};
      this.board = rj.board || null;
      // the sign above the TV: the company logo laid on the sign's white face in its exact colours (a 3D render would shift them)
      this.sign = rj.sign || null;
      this.signImg = this.sign ? uri(png(roomTextureSvg('sign'), 2080)) : null;
    }
    else if (VROOM) { this.plateW = uri(png(roomSvg({ lit: 1 }), man.plate.w)); this.plateE = uri(png(roomSvg({ lit: 0 }), man.plate.w)); }
    else { this.plateW = uri(f('plate_with.png')); this.plateE = uri(f('plate_empty.png')); }
    this.sprites = { point: uri(f('sprite_soomy_point.png')), rest: uri(f('sprite_soomy_rest.png')), wave: uri(f('sprite_soomy_wave.png')), indoo: uri(f('sprite_indoo.png')) };
    // the room, softly out of focus: made once, then the teaching background is just this picture moved and darkened
    const PH = man.plate.h;
    this.plateBlur = uri(png(`<svg xmlns="http://www.w3.org/2000/svg" width="${man.plate.w}" height="${PH}"><defs><filter id="b" x="-2%" y="-2%" width="104%" height="104%"><feGaussianBlur stdDeviation="${VROOM ? 4 : 10}"/></filter></defs><image href="${this.plateE}" width="${man.plate.w}" height="${PH}" filter="url(#b)"/></svg>`, man.plate.w));
    this.teachBg = uri(png(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#050F2B"/><g transform="translate(${this.tx1} ${this.ty1}) scale(${this.m1})"><image href="${this.plateBlur}" width="${man.plate.w}" height="${PH}"/></g><rect width="${W}" height="${H}" fill="#050F2B" opacity="${VROOM ? 0.06 : 0.34}"/></svg>`));
    const fc = man.soomyFace;
    const pj = JSON.parse(readFileSync(join(DIR, 'plate_with.json'), 'utf8')), pf = pj.soomyFace;   // Soomy's face in the room picture, to animate it too
    this.plateFaceM = VROOM ? null : pf ? [(pf[1][0] - pf[0][0]) / 560, (pf[1][1] - pf[0][1]) / 560, (pf[3][0] - pf[0][0]) / 320, (pf[3][1] - pf[0][1]) / 320, pf[0][0], pf[0][1]] : null;
    this.faceM = [(fc[1][0] - fc[0][0]) / 560, (fc[1][1] - fc[0][1]) / 560, (fc[3][0] - fc[0][0]) / 320, (fc[3][1] - fc[0][1]) / 320, fc[0][0], fc[0][1]];
  }

  sceneAt(t) { const s = this.tl.scenes; for (let i = s.length - 1; i >= 0; i--) if (t >= s[i].start) return s[i]; return s[0]; }

  // the state a card needs at time t: how far each item has appeared, and which one is being talked about
  cardState(sc, t) {
    const entry = ease(seg(t, sc.start + 0.12, sc.start + 0.8));
    const r = (id) => (id in sc.reveals ? ease(seg(t, sc.reveals[id], sc.reveals[id] + 0.5)) : entry);
    let focus = null;
    for (const f of sc.focus) if (t >= f.t) focus = f.id;
    const ls = sc.lilySay;
    const lilySpeak = ls ? ease(seg(t, ls.t0 - 0.1, ls.t0 + 0.2)) * (1 - ease(seg(t, ls.t1, ls.t1 + 0.4))) : 0;
    const la = ls?.silent ? 0.3 + 0.12 * Math.sin(t * 5) : this.tl.lilyAmp ? this.tl.lilyAmp[Math.min(this.tl.lilyAmp.length - 1, Math.floor(t * this.tl.fps))] || 0 : 0;
    const qz = sc.quiz ? { answer: sc.quiz.answer, think: seg(t, sc.quiz.t0, sc.quiz.t1), reveal: ease(seg(t, sc.quiz.t1, sc.quiz.t1 + 0.5)) } : null;
    return { r, focus, asker: this.tl.asker || null, sprites: this.sprites, pill: sc.index === 0 && this.tl.prev ? `Last time: ${this.tl.prev}` : sc.index === this.tl.scenes.length - 1 && this.tl.next ? `Up next: ${this.tl.next}` : '', quiz: qz, lilyFace: sc.lily?.face, lilySpeak, lilyAmp: la, t, t0: sc.start, unit: this.tl.unit, title: this.tl.title || "", step: sc.index + 1, total: this.tl.total };
  }

  wavePoints(t, amp) {
    return Array.from({ length: 66 }, (_, k) => { const x = 22 + k * 8.2; const env = Math.sin((k / 65) * Math.PI); const y = 160 + Math.sin(k * 0.55 + t * 9) * (2 + 104 * amp) * env + Math.sin(k * 0.21 - t * 5) * (1 + 7 * amp) * env; return `${x.toFixed(1)},${y.toFixed(1)}`; }).join(' ');
  }

  frameSvg(t, { burnCaptions = false } = {}) {
    const tl = this.tl, sc = this.sceneAt(t), prev = tl.scenes[sc.index - 1];
    const u = cameraAt(tl, t);
    const mR = this.m0 * (1 + 0.035 * seg(t, 0, 7) * (1 - u));
    const m = Math.pow(mR, 1 - u) * Math.pow(this.m1, u);
    const wgt = u <= 0 ? 0 : clamp((m - mR) / (this.m1 - mR));
    const txR = (W - this.man.plate.w * mR) / 2, tyR = (H - this.man.plate.h * mR) / 2;
    const tx = txR + (this.tx1 - txR) * wgt, ty = tyR + (this.ty1 - tyR) * wgt;
    const swap = ease(seg(u, 0.1, 0.7)), blur = ease(seg(u, 0.4, 1));
    const lightsOn = ease(seg(t, (tl.opening || 0) + 0.2, (tl.opening || 0) + 1.2));      // the room's lights come on as the welcome screen fades away
    const P = this.man.plate;
    let bg;
    if (u >= 0.999) bg = `<image href="${this.teachBg}" width="${W}" height="${H}"/>`;
    else bg = `<rect width="${W}" height="${H}" fill="#050F2B"/><g transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${m.toFixed(5)})">
      ${VROOM ? `<image href="${this.plateE}" width="${P.w}" height="${P.h}" opacity="${(1 - blur).toFixed(3)}"/><image href="${this.plateW}" width="${P.w}" height="${P.h}" opacity="${(lightsOn * (1 - swap)).toFixed(3)}"/>`
        : `<image href="${this.plateW}" width="${P.w}" height="${P.h}" opacity="${(1 - swap).toFixed(3)}"/><image href="${this.plateE}" width="${P.w}" height="${P.h}" opacity="${(swap * (1 - blur)).toFixed(3)}"/>`}
      <image href="${this.plateBlur}" width="${P.w}" height="${P.h}" opacity="${(swap * blur).toFixed(3)}"/>
      ${this.sign && blur < 0.999 ? `<image href="${this.signImg}" x="${this.sign[0]}" y="${this.sign[1]}" width="${(this.sign[2] - this.sign[0]).toFixed(1)}" height="${(this.sign[3] - this.sign[1]).toFixed(1)}" preserveAspectRatio="none" opacity="${(1 - blur).toFixed(3)}"/>` : ''}
      ${this.board && blur < 0.999 ? `<g transform="translate(${this.board[0]} ${this.board[1]}) scale(${((this.board[2] - this.board[0]) / 470).toFixed(5)} ${((this.board[3] - this.board[1]) / 600).toFixed(5)})" opacity="${((1 - blur) * (0.7 + 0.3 * lightsOn * (1 - swap))).toFixed(3)}">${boardSvg(tl, t)}</g>` : ''}
      ${this.plateFaceM && swap < 0.999 ? `<g opacity="${(1 - swap).toFixed(3)}"><g transform="matrix(${this.plateFaceM.map(v => v.toFixed(4)).join(' ')})"><rect x="0" y="0" width="560" height="320" rx="14" fill="#07163A"/><polyline points="${this.wavePoints(t, this.tl.amp ? this.tl.amp[Math.min(this.tl.amp.length - 1, Math.floor(t * tl.fps))] || 0 : 0)}" fill="none" stroke="#5BC8F5" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/></g></g>` : ''}</g>
      <rect width="${W}" height="${H}" fill="#050F2B" opacity="${((VROOM ? 0.06 : 0.34) * seg(u, 0.3, 1)).toFixed(3)}"/>`;

    // lesson cards (this scene's, and the previous one fading out)
    const place = `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${m.toFixed(5)}) translate(${(this.q.x0 - 1.5).toFixed(1)} ${(this.q.y0 - 1.5).toFixed(1)}) scale(${((this.qw + 3) / W).toFixed(5)} ${((this.qh + 3) / H).toFixed(5)})`;
    // a card is cut to the screen: anything sliding in from beside it is seen only once it is on the screen
    const cardLayer = (scene, op) => (scene && op > 0.003 ? `<g transform="${place}" opacity="${op.toFixed(3)}"><clipPath id="scrClip"><rect width="1920" height="1080"/></clipPath><g clip-path="url(#scrClip)">${renderCard(scene.card || IDLE_CARD, this.cardState(scene, t))}</g></g>` : '');
    // the screen as a big TV in the classroom: a dark bezel with a thin lit edge and a soft light on the wall behind it (only once the camera is close)
    const bz = VROOM ? 1 : ease(seg(u, 0.5, 1));
    const bezel = bz > 0.003 ? `<g transform="${place}" opacity="${bz.toFixed(3)}"><rect x="-70" y="-60" width="2060" height="1200" rx="80" fill="${VROOM ? '#0D1F4A' : '#5BC8F5'}" fill-opacity="${VROOM ? 0.16 : 0.18}" filter="url(#tvGlow)"/>
      <rect x="-22" y="-22" width="1964" height="1124" rx="30" fill="#0B1428"/><rect x="-21" y="-21" width="1962" height="1122" rx="29" fill="none" stroke="#5B7BB4" stroke-opacity="0.55" stroke-width="2"/></g>` : '';
    // the glass in front of the picture: a faint diagonal reflection and an inner edge shadow, so it reads as a screen and not a slide
    const glassTop = bz > 0.003 ? `<g transform="${place}" opacity="${bz.toFixed(3)}"><path d="M0 0 H760 L420 1080 H0z" fill="url(#tvSheen)"/><rect x="0" y="0" width="1920" height="1080" fill="none" stroke="#0B1428" stroke-opacity="0.18" stroke-width="10"/>
      <circle cx="1890" cy="1101" r="4" fill="#34D399" fill-opacity="0.9"/></g>` : '';
    const swapIn = ease(seg(t, sc.start, sc.start + 0.45));
    // At the start of every lesson the TV in the room shows the same welcome as the opening screen (SpotCLM Academy, welcome, today's lesson);
    // the first scene's content takes its place only as the camera moves in to the screen.
    const hello = sc.index === 0 ? 1 - ease(seg(u, 0.05, 0.5)) : 0;
    const welcomeTv = hello > 0.003 ? `<g transform="${place}" opacity="${hello.toFixed(3)}">${this.welcomeTv || (this.welcomeTv = openingSvg(6, { title: tl.title || '' }))}</g>` : '';
    const cards = (prev && swapIn < 1 ? cardLayer(prev, 1 - swapIn) : '') + cardLayer(sc, (prev && swapIn < 1 ? swapIn : 1) * (1 - hello)) + welcomeTv;

    // Soomy and Indoo step in as the camera arrives
    const present = VROOM ? 1 : ease(seg(u, 0.55, 1));
    // teaching-layout screen positions, carried into the room through the camera (identity once the camera is close)
    const inRoom = VROOM ? `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${(m / this.m1).toFixed(5)}) translate(${(-this.tx1).toFixed(2)} ${(-this.ty1).toFixed(2)})` : '';
    const bob = Math.sin(t * 2.2) * 6, amp = this.tl.amp ? this.tl.amp[Math.min(this.tl.amp.length - 1, Math.floor(t * tl.fps))] || 0 : 0;
    const poseMix = prev && prev.soomy.pose !== sc.soomy.pose ? ease(seg(t, sc.start, sc.start + 0.35)) : 1;
    const spr = (key, op) => (op > 0.003 ? `<image href="${this.sprites[key]}" width="1600" height="1600" opacity="${op.toFixed(3)}" filter="url(#solidA)"/>` : '');
    const sk = 0.364;
    const wave = this.wavePoints(t, amp);
    const soomy = present > 0.003 ? `<g transform="translate(${(-142 - (1 - present) * 120).toFixed(1)} ${(483 + bob).toFixed(1)}) scale(${sk.toFixed(5)})" opacity="${present.toFixed(3)}">
      ${prev && poseMix < 1 ? spr(prev.soomy.pose, 1 - poseMix) : ''}${spr(sc.soomy.pose, poseMix)}
      <g transform="matrix(${this.faceM.map(v => v.toFixed(4)).join(' ')})"><rect x="0" y="0" width="560" height="320" rx="14" fill="#07163A"/><polyline points="${wave}" fill="none" stroke="#5BC8F5" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/></g></g>` : '';
    const ind = sc.indoo, showB = ind && t >= ind.t0 && t <= ind.t1;
    const bin = showB ? ease(seg(t, ind.t0, ind.t0 + 0.3)) * (1 - ease(seg(t, ind.t1 - 0.3, ind.t1))) : 0;
    const hop = showB ? -Math.abs(Math.sin(seg(t, ind.t0, ind.t0 + 0.5) * Math.PI)) * 26 : 0;
    const indoo = present > 0.003 ? `<g transform="translate(0 ${(Math.sin(t * 2.6) * 4 + hop).toFixed(1)})" opacity="${present.toFixed(3)}"><image href="${this.sprites.indoo}" x="1688" y="739" width="250" height="333" filter="url(#solidA)"/></g>` : '';
    let bubble = '';
    if (bin > 0.003 && present > 0.9 && u > 0.9) {
      const words = ind.say.split(' '), lines = []; let cur = '';
      for (const w of words) { if (cur && (cur + ' ' + w).length > 28) { lines.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; }
      lines.push(cur);
      const bw = Math.min(640, 70 + Math.max(...lines.map(l => l.length)) * 18.5), bh = 60 + lines.length * 46, bx = 1700 - bw, by = 1030 - bh;
      bubble = `<g opacity="${bin.toFixed(3)}" transform="translate(0 ${((1 - bin) * 16).toFixed(1)})">
        <g filter="url(#bsh)"><rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="30" fill="#E6F6FF" stroke="#7CD0F7" stroke-width="3"/><path d="M${bx + bw - 6} ${by + bh - 44} l64 30 l-72 -6 z" fill="#E6F6FF" stroke="#7CD0F7" stroke-width="3"/><rect x="${bx + bw - 12}" y="${by + bh - 54}" width="20" height="30" fill="#E6F6FF"/></g>
        <rect x="${bx + 24}" y="${by - 20}" width="132" height="34" rx="17" fill="#0284C7"/><text x="${bx + 90}" y="${by + 4}" font-family="Inter" font-size="22" font-weight="700" fill="#FFFFFF" text-anchor="middle">Indoo AI</text>
        ${lines.map((l, i) => `<text x="${bx + 30}" y="${by + 58 + i * 46}" font-family="Inter" font-size="34" font-weight="600" fill="#0A1F4A">${esc(l)}</text>`).join('')}</g>`;
    }
    let cap = '';
    if (burnCaptions) {
      const c = tl.captions.find(x => t >= x.start && t < x.end);
      if (c) { const tw = Math.min(1500, 60 + c.text.length * 15.5); cap = `<g><rect x="${(W - tw) / 2}" y="${H - 96}" width="${tw}" height="54" rx="10" fill="#0D1F4A" fill-opacity="0.9"/><text x="${W / 2}" y="${H - 59}" font-family="Inter" font-size="28" font-weight="600" fill="#FFFFFF" text-anchor="middle">${c.who === 'lily' ? 'Lily: ' : ''}${esc(c.text)}</text></g>`; }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs><filter id="bsh" x="-30%" y="-30%" width="160%" height="170%"><feGaussianBlur in="SourceAlpha" stdDeviation="12"/><feOffset dy="10"/><feComponentTransfer><feFuncA type="linear" slope="0.45"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter><filter id="tvGlow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="40"/></filter><filter id="solidA"><feComponentTransfer><feFuncA type="linear" slope="1.8" intercept="-0.8"/></feComponentTransfer></filter><linearGradient id="tvSheen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.10"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient></defs>
      ${bg}${bezel}${cards}${glassTop}<g transform="${inRoom}">${soomy}${indoo}</g>${bubble}${cap}${this.opening(t)}</svg>`;
  }

  // the welcome screen at the start of the video, fading out over the classroom as it ends
  opening(t) {
    const d = this.tl.opening || 0;
    if (!d || t >= d + 0.05) return '';
    const op = 1 - ease(seg(t, d - OPENING_FADE, d));
    return op > 0.003 ? `<g opacity="${op.toFixed(3)}">${openingSvg(Math.min(t, d), { title: this.tl.title || '' })}</g>` : '';
  }

  render(t, opts) { return png(this.frameSvg(t, opts)); }
}

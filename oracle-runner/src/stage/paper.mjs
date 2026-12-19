// A contract page as a real document: white letter-size paper in a serif face, numbered clauses, a title with a rule, a signature block, a page
// number, and highlighter marks and redlines the way people really mark a contract. The cards (cards.mjs) place pages with these helpers; they
// carry no app chrome (no title bar, no rounded window, no skeleton bars), because a contract is a document, not a web page.
import { esc, R, fx, C, COLOR } from './theme.mjs';
import { fitLine, fitParagraph, textWidth, wrapPx, noteOverflow, noteText, noteBox, layoutOn } from './measure.mjs';

export const SERIF = 'Source Serif 4';
export const P = { page: '#FFFFFF', edge: '#CBC7BA', ink: '#1C1C21', soft: '#55565E', faint: '#85868E', rule: '#B3AF9F', del: '#B4233A', ins: '#0B7A4D' };
export const LETTER = 11 / 8.5;                                    // a page is taller than it is wide
export const pageH = (w) => Math.round(w * LETTER);

export const S = (x, y, s, size, { w = 400, fill = P.ink, anchor = 'start', op = 1, i = false, ls = 0 } = {}) => (layoutOn() && op >= 0.5 ? noteText(x, y, s, size, w, { anchor, ls, family: SERIF, italic: i }) : '') + (
  `<text x="${x}" y="${y}" font-family="${SERIF}" font-size="${size}" font-weight="${w}" font-style="${i ? 'italic' : 'normal'}" fill="${fill}" fill-opacity="${op}" text-anchor="${anchor}" letter-spacing="${ls}">${esc(s)}</text>`);
const SF = (x, y, s, size, o = {}) => { const f = fitLine(s, size, o.w ?? 400, o.maxW, o.min ?? 0.7, SERIF); return S(x, y, f.text, f.size, o); };

/** The sheet itself: white, a hairline edge, a soft shadow. */
export const sheet = (x, y, w, h) => (noteBox('page', x, y, w, h) + `<g filter="url(#shadow)">${R(x, y, w, h, 3, P.page, `stroke="${P.edge}" stroke-width="1.5"`)}</g>`);

// What a page looks like beyond the parts a lesson talks about: ordinary, generic contract wording, drawn faint. It carries no facts and no names.
const BOILER = [
  'In consideration of the mutual promises set out in this Agreement, the parties agree as follows.',
  'Each party shall keep the confidential information of the other secure and use it only for the purposes of this Agreement.',
  'Neither party may assign any of its rights under this Agreement without the prior written consent of the other party.',
  'Any notice under this Agreement shall be in writing and delivered to the address that each party has given the other.',
  'If any provision of this Agreement is found to be unenforceable, the remaining provisions shall continue in full force.',
];
/** Faint body text from y downward, n lines, wrapped to `w`. Returns the drawing and the y below it. */
export function greek(x, y, w, n, size, { op = 0.5, seed = 0 } = {}) {
  const lines = [];
  for (let k = 0; k < BOILER.length * 2; k++) {                       // whole sentences only, so a page never stops in the middle of one
    const one = wrapPx(BOILER[(k + seed) % BOILER.length], size, 400, w, 6, false, SERIF).lines;
    if (lines.length + one.length > n) break;
    lines.push(...one);
  }
  const lh = Math.round(size * 1.42);
  return { svg: lines.map((l, i) => S(x, y + i * lh, l, size, { fill: P.soft, op })).join(''), bottom: y + lines.length * lh };
}

/** A handwritten signature stroke: a loop and a trailing flourish. */
export const signature = (x, y, w = 150, color = '#1F3A8A') =>
  `<path d="M${x} ${y} c${w * 0.1} -${w * 0.2} ${w * 0.18} -${w * 0.28} ${w * 0.24} -${w * 0.08} s${-w * 0.02} ${w * 0.2} ${w * 0.1} ${w * 0.08} s${w * 0.14} -${w * 0.3} ${w * 0.2} -${w * 0.1} s${w * 0.08} ${w * 0.12} ${w * 0.2} ${w * 0.02} s${w * 0.1} -${w * 0.08} ${w * 0.16} -${w * 0.02}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;

/** A deleted and an inserted wording on one line, the way a redline shows a change. Returns the drawing; the line is at baseline y. */
export function redline(x, y, del, ins, size = 22) {
  const dw = textWidth(del, size, 400, SERIF), gap = 14;
  return `${S(x, y, del, size, { fill: P.del })}<line x1="${x}" y1="${y - size * 0.3}" x2="${x + dw}" y2="${y - size * 0.3}" stroke="${P.del}" stroke-width="2"/>`
    + `${S(x + dw + gap, y, ins, size, { fill: P.ins, w: 600 })}<line x1="${x + dw + gap}" y1="${y + 5}" x2="${x + dw + gap + textWidth(ins, size, 600, SERIF)}" y2="${y + 5}" stroke="${P.ins}" stroke-width="2"/>`;
}

// Words a contract defines and then uses with a capital letter are set in semibold, the way a real agreement does it.
const DEFINED = /(Effective Date|Confidential Information|Agreement|Customer|Supplier|Vendor|Client|Parties|Party|Services|Fees)/g;
/** One line of clause wording with its defined terms in semibold. Wrapping is measured in the regular weight, so lines are given a little slack. */
export function richLine(x, y, line, size, fill = P.ink) {
  const parts = String(line).split(DEFINED);
  const inner = parts.map((t, i) => (i % 2 ? `<tspan font-weight="600">${esc(t)}</tspan>` : esc(t))).join('');
  return `<text x="${x}" y="${y}" xml:space="preserve" font-family="${SERIF}" font-size="${size}" font-weight="400" fill="${fill}">${inner}</text>`;
}

const SUB = 40;                                                    // the hanging indent of the clause text, where its number (1.1) sits to the left

/**
 * One whole contract page for the "anatomy" card: title, who it is between, a rule, numbered clauses with their sub-numbers (1.1), defined terms in
 * semibold, a signature block with name and date lines, a "confidential" mark and the page number. Each block is a clause; a block that is being
 * talked about gets a highlighter band, and every revealed block gets a coloured tab on the page edge, which is where the callout on the right is
 * joined. Returns { svg, anchors } where anchors[id] = { x, y } is the tab's midpoint.
 */
export function contractPage(d, st, { x, y, w }) {
  const h = pageH(w), M = Math.round(w * 0.075), inner = w - 2 * M, blocks = d.blocks || [];
  const title = d.heading || 'Service Agreement';
  const signers = (d.signers || []).slice(0, 2);
  const parties = (d.parties || []).slice(0, 2).map(String).filter(Boolean);
  const footerH = signers.length ? 176 : 64;
  const headBottom = y + (parties.length === 2 ? 158 : 135);        // under the title block
  const top = headBottom + (parties.length === 2 ? 30 : 18);
  const room = y + h - footerH - top;

  // the largest wording at which every clause fits on the page (a trial that does not fit is dropped quietly; only the last resort is reported)
  const plan = (size, maxLines) => {
    let total = 0, fits = true;
    const out = blocks.map((b, i) => {
      const body = b.text || (b.lines || []).map(l => (/[.!?]$/.test(l) ? l : `${l}.`)).join(' ');
      const r = body ? wrapPx(body, size, 400, inner - SUB - 14, maxLines, false, SERIF) : { lines: [], ok: true };
      if (!r.ok) fits = false;
      const p = { lines: r.lines.slice(0, maxLines + 2), size };
      const lh = Math.round(size * 1.4), bh = 38 + p.lines.length * lh + (b.redline ? 40 : 0) + 24;
      total += bh;
      return { b, i, p, lh, bh };
    });
    return { out, total, size, fits };
  };
  let chosen = null;
  for (const [size, lines] of [[24, 4], [24, 3], [22, 3], [21, 3], [20, 3], [20, 2]]) { const c = plan(size, lines); chosen = c; if (c.fits && c.total <= room) break; }
  if (!chosen.fits || chosen.total > room) {
    const bad = chosen.out.find(o => o.p.lines.length > 3) || chosen.out[0];
    noteOverflow(bad ? bad.p.lines.join(' ').slice(0, 80) : 'the contract page', chosen.total, room);
  }

  const anchors = {};
  let cy = top;
  const clauses = chosen.out.map(({ b, i, p, lh, bh }) => {
    const by = cy; cy += bh;
    const col = COLOR[b.color] || C.sky, on = st.focus === b.id;
    anchors[b.id] = { x: x + w + 18, y: by + (bh - 16) / 2 };
    const no = b.no || String(i + 1);
    const heading = S(x + M, by + 26, `${no}.  ${b.title}`, 26, { w: 600 });
    const bx = x + M + SUB;
    const sub = p.lines.length ? S(x + M, by + 26 + lh + 6, `${no}.1`, chosen.size - 3, { fill: P.faint }) : '';
    const body = p.lines.map((l, k) => richLine(bx, by + 26 + (k + 1) * lh + 6, l, chosen.size)).join('');
    const rl = b.redline?.del && b.redline?.ins ? redline(bx, by + 26 + (p.lines.length + 1) * lh + 12, b.redline.del, b.redline.ins, chosen.size) : '';
    const mark = on ? R(x + M - 12, by - 2, inner + 24, bh - 12, 5, col, 'fill-opacity="0.34"') : '';
    const tab = R(x + w - 3, by + 2, 20, bh - 18, 4, col);
    return fx(st.r(b.id), `${mark}${heading}${sub}${body}${rl}${tab}`, { dy: 12 });
  }).join('');

  // the rest of the page is ordinary, faint wording, so a page with two clauses still looks like a page
  const left = y + h - footerH - cy, fillN = Math.min(7, Math.floor((left - 24) / Math.round(20 * 1.42)));
  const filler = fillN >= 2 ? greek(x + M, cy + 22, inner, fillN, 20, { op: 0.34, seed: 2 }).svg : '';

  const head = `${SF(x + w / 2, y + 74, title.toUpperCase(), 28, { w: 600, anchor: 'middle', ls: 2, maxW: inner })}`
    + (d.date ? S(x + w / 2, y + 108, d.date, 22, { anchor: 'middle', i: true, fill: P.soft }) : '')
    + (parties.length === 2 ? `${S(x + w / 2, y + 134, 'between', 18, { anchor: 'middle', i: true, fill: P.faint })}${SF(x + w / 2, y + 156, `${parties[0]}  and  ${parties[1]}`, 21, { w: 600, anchor: 'middle', maxW: inner })}` : '')
    + `<line x1="${x + M}" y1="${headBottom + (parties.length === 2 ? 14 : 0)}" x2="${x + w - M}" y2="${headBottom + (parties.length === 2 ? 14 : 0)}" stroke="${P.rule}" stroke-width="2"/><line x1="${x + M}" y1="${headBottom + (parties.length === 2 ? 19 : 5)}" x2="${x + w - M}" y2="${headBottom + (parties.length === 2 ? 19 : 5)}" stroke="${P.rule}" stroke-width="1"/>`;

  // signature block: who signs for whom, a line for the signature (the first is signed), and lines for name and date; a yellow "Sign here" tag, as in an e-signature tool
  const sy = y + h - 118, colW = (inner - 40) / Math.max(1, signers.length);
  const sign = signers.map((n, i) => {
    const sx = x + M + i * (colW + 40);
    return `${SF(sx, sy - 52, n, 19, { w: 600, maxW: colW })}${S(sx, sy, 'By:', 17, { fill: P.faint })}${i === 0 ? signature(sx + 44, sy - 8, 110) : ''}<line x1="${sx + 36}" y1="${sy + 3}" x2="${sx + colW}" y2="${sy + 3}" stroke="${P.ink}" stroke-width="1.4"/>`
      + `${S(sx, sy + 30, 'Name:', 16, { fill: P.faint })}<line x1="${sx + 54}" y1="${sy + 32}" x2="${sx + colW}" y2="${sy + 32}" stroke="${P.rule}" stroke-width="1"/>`
      + `${S(sx, sy + 56, 'Date:', 16, { fill: P.faint })}<line x1="${sx + 46}" y1="${sy + 58}" x2="${sx + colW}" y2="${sy + 58}" stroke="${P.rule}" stroke-width="1"/>`;
  }).join('');
  const tag = signers.length > 1 ? `<g transform="translate(${x + M + (inner - 40) / 2 + 40 + (inner - 40) / 2 - 104} ${sy - 36})"><path d="M0 0 h92 l14 14 l-14 14 h-92 z" fill="#F7C948"/><text x="10" y="20" font-family="Inter" font-size="16" font-weight="700" fill="#4A3B00">Sign here</text></g>` : '';
  const foot = `${S(x + M, y + h - 26, 'Confidential', 17, { fill: P.faint, i: true })}${S(x + w - M, y + h - 26, 'Page 1 of 1', 17, { anchor: 'end', fill: P.faint })}`;

  return { svg: `${sheet(x, y, w, h)}${head}${clauses}${filler}${sign}${tag}${foot}`, anchors, height: h };
}

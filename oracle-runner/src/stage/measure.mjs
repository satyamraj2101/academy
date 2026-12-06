// Real text widths. Cards are drawn with the Inter font; this measures a text with that same font, so a line can be fitted to its box (shrunk a little,
// or wrapped), and anything that still does not fit is reported as an error instead of running off the card.
import { Resvg } from '@resvg/resvg-js';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FONT_DIR = fileURLToPath(new URL('../../assets/fonts/', import.meta.url));
export const FONT_FILES = [
  ...['400Regular', '600SemiBold', '700Bold', '800ExtraBold'].map(w => `Inter_${w}.ttf`),
  ...['400Regular', '600SemiBold', '400Regular_Italic'].map(w => `SourceSerif4_${w}.ttf`),     // the face of a contract page
].map(f => join(FONT_DIR, f));
const FONTS = FONT_FILES.filter(existsSync);
const cache = new Map();

/** The width in pixels of `text` drawn at `size` with the given font weight. */
export function textWidth(text, size, weight = 400, family = 'Inter', italic = false) {
  const key = `${family}|${weight}|${italic ? 'i' : ''}|${size}|${text}`;
  if (cache.has(key)) return cache.get(key);
  const t = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  let w;
  try {
    const box = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="${Math.ceil(size * 2)}"><text x="0" y="${Math.ceil(size * 1.4)}" font-family="${family}" font-size="${size}" font-weight="${weight}"${italic ? ' font-style="italic"' : ''}>${t}</text></svg>`,
      { font: { fontFiles: FONTS, loadSystemFonts: false, defaultFontFamily: 'Inter' } }).getBBox();
    w = box ? box.width : null;
  } catch { w = null; }
  if (w == null) w = String(text).length * size * 0.58;
  cache.set(key, w);
  return w;
}

// Texts that do not fit are noted here while a card is drawn for checking (see collectOverflows).
let log = null;
export function collectOverflows(fn) { const prev = log; log = []; try { fn(); return log; } finally { log = prev; } }
export function noteOverflow(text, width, maxW) { if (log) log.push({ text: String(text).slice(0, 80), width: Math.round(width), maxW: Math.round(maxW) }); }

/** One line made to fit `maxW`: the size shrinks (down to minRatio of the original); if it still does not fit, the overflow is noted. */
export function fitLine(text, size, weight, maxW, minRatio = 0.78, family = 'Inter') {
  text = String(text ?? '');
  if (!maxW || !text) return { text, size };
  let w = textWidth(text, size, weight, family);
  if (w <= maxW) return { text, size };
  const s = Math.max(Math.floor(size * minRatio), Math.min(size, Math.floor(size * maxW / w)));
  w = textWidth(text, s, weight, family);
  if (w > maxW + 0.5) noteOverflow(text, w, maxW);
  return { text, size: s };
}

/** A paragraph wrapped by real width into at most `maxLines` lines. ok is false when it does not fit (and the overflow is noted when `note`). */
export function wrapPx(text, size, weight, maxW, maxLines = 4, note = false, family = 'Inter') {
  const lines = []; let cur = '';
  for (const w of String(text || '').split(/\s+/).filter(Boolean)) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && textWidth(next, size, weight, family) > maxW) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  const wide = lines.find(l => textWidth(l, size, weight, family) > maxW + 0.5);
  const ok = lines.length <= maxLines && !wide;
  if (!ok && note) noteOverflow(wide || lines.join(' '), wide ? textWidth(wide, size, weight, family) : maxW * lines.length, wide ? maxW : maxW * maxLines);
  return { lines, ok };
}

/** A paragraph in the largest of `sizes` at which it fits in maxLines lines. */
export function fitParagraph(text, sizes, weight, maxW, maxLines, family = 'Inter') {
  for (const s of sizes) { const r = wrapPx(text, s, weight, maxW, maxLines, false, family); if (r.ok) return { lines: r.lines, size: s }; }
  const s = sizes[sizes.length - 1], r = wrapPx(text, s, weight, maxW, maxLines, true, family);
  return { lines: r.lines.slice(0, maxLines + 2), size: s };
}

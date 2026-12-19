/**
 * Icons for the controls people reach for constantly.
 *
 * The registry gives every feature a short text `label` — `x2`, `Hl`, `A-A`,
 * `NB`, `Š`. Those were fine when the toolbar was a diagnostic surface and every
 * control was equally unfamiliar, but they read as cryptic in a tool someone
 * uses for hours: nothing about `A-A` says "character spacing", and a row of
 * two-letter codes gives the eye nothing to aim at.
 *
 * So: an icon where a conventional one exists and the control is common enough
 * to be worth recognising instantly, and **the text label everywhere else**.
 * Deliberately not a complete set — inventing a glyph for `Table of authorities`
 * would be worse than the two letters, because a made-up icon has to be learned
 * *and* cannot be read.
 *
 * Drawn inline rather than pulled from a package: the whole set is a few hundred
 * bytes, it inherits `currentColor` so state changes need no second asset, and
 * there is no icon font to go missing.
 */

import type { JSX } from 'react';

const S = {
  width: 16,
  height: 16,
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: false,
};

/** Text-weight marks read better filled and heavier than a stroke outline. */
const T: JSX.IntrinsicElements['svg'] = {
  width: 16,
  height: 16,
  viewBox: '0 0 16 16',
  fill: 'currentColor',
  'aria-hidden': true,
  focusable: false,
};

const ICONS: Record<string, JSX.Element> = {
  // --- history ---
  undo: <svg {...S}><path d="M3 8h7.5a3 3 0 0 1 0 6H7" /><path d="M6 5 3 8l3 3" /></svg>,
  redo: <svg {...S}><path d="M13 8H5.5a3 3 0 0 0 0 6H9" /><path d="M10 5l3 3-3 3" /></svg>,

  // --- text ---
  bold: <svg {...T}><path d="M4.6 2.6h4.2c1.9 0 3.1 1 3.1 2.6 0 1.1-.6 1.9-1.6 2.3 1.3.3 2.1 1.3 2.1 2.6 0 1.8-1.4 2.9-3.5 2.9H4.6V2.6Zm2.1 4.3h1.8c.9 0 1.4-.4 1.4-1.2 0-.7-.5-1.1-1.4-1.1H6.7v2.3Zm0 4.3h2c1 0 1.5-.4 1.5-1.2S9.7 8.7 8.7 8.7h-2v2.5Z" /></svg>,
  italic: <svg {...T}><path d="M6.4 2.6h5.2l-.3 1.5H9.6l-1.7 7.8h1.7l-.3 1.5H4.1l.3-1.5h1.7l1.7-7.8H6.1l.3-1.5Z" /></svg>,
  underline: <svg {...S}><path d="M4.5 2.6v5a3.5 3.5 0 0 0 7 0v-5" /><path d="M3.5 13.6h9" /></svg>,
  strike: <svg {...S}><path d="M3 8h10" /><path d="M11.4 4.8C10.8 3.6 9.6 3 8 3 6.2 3 5 3.9 5 5.3c0 1 .6 1.7 1.8 2.1" /><path d="M5 11.2c.6 1.2 1.7 1.8 3.2 1.8 1.9 0 3.1-.9 3.1-2.3 0-.5-.1-.9-.4-1.2" /></svg>,
  superscript: <svg {...S}><path d="M3 5l5 8M8 5l-5 8" /><path d="M11.2 6.2V3.4h1.9" /><path d="M11.2 3.4h1.9" /></svg>,
  subscript: <svg {...S}><path d="M3 3l5 8M8 3l-5 8" /><path d="M11 14.2c0-1 2.2-1.3 2.2-2.4 0-.6-.5-1-1.1-1s-1.1.4-1.1 1" /><path d="M11 14.2h2.2" /></svg>,
  highlight: <svg {...S}><path d="M5.5 10.5 3 13v1h3l1.6-1.6" /><path d="m8.2 3.6 4.2 4.2-4.6 4.6-4.2-4.2z" /></svg>,
  clearFormatting: <svg {...S}><path d="M6 3h7" /><path d="M9.6 3 7.4 13" /><path d="m10.5 9.5 3 3M13.5 9.5l-3 3" /></svg>,
  textColor: <svg {...S}><path d="m4 11 4-8 4 8" /><path d="M5.4 8.4h5.2" /><path d="M3 14h10" strokeWidth="2.2" /></svg>,
  formatPainter: <svg {...S}><path d="M3 3h10v3H3z" /><path d="M8 6v2.5" /><path d="M6.6 8.5h2.8v2.2a1.4 1.4 0 0 1-1.4 1.4 1.4 1.4 0 0 1-1.4-1.4z" /></svg>,

  // --- paragraph ---
  'align-start': <svg {...S}><path d="M2.5 4h11M2.5 7.3h7M2.5 10.6h11M2.5 13.9h7" /></svg>,
  'align-center': <svg {...S}><path d="M2.5 4h11M4.5 7.3h7M2.5 10.6h11M4.5 13.9h7" /></svg>,
  'align-end': <svg {...S}><path d="M2.5 4h11M6.5 7.3h7M2.5 10.6h11M6.5 13.9h7" /></svg>,
  'align-both': <svg {...S}><path d="M2.5 4h11M2.5 7.3h11M2.5 10.6h11M2.5 13.9h11" /></svg>,
  indent: <svg {...S}><path d="M6.5 4h7M6.5 8h7M6.5 12h7M2.5 4v8" /><path d="m3.5 6.4 1.8 1.6-1.8 1.6" /></svg>,
  outdent: <svg {...S}><path d="M6.5 4h7M6.5 8h7M6.5 12h7M2.5 4v8" /><path d="M5.3 6.4 3.5 8l1.8 1.6" /></svg>,

  // --- clauses ---
  numberedList: <svg {...S}><path d="M6.5 4.2h7M6.5 8h7M6.5 11.8h7" /><path d="M2.6 3.4h.9v2.4M2.4 5.8h1.6" /><path d="M2.4 10.2c0-.5.4-.8.9-.8s.9.3.9.8-1.8 1.4-1.8 2.4h1.8" /></svg>,
  bulletList: <svg {...S}><path d="M6.5 4.2h7M6.5 8h7M6.5 11.8h7" /><circle cx="3.2" cy="4.2" r="1" fill="currentColor" stroke="none" /><circle cx="3.2" cy="8" r="1" fill="currentColor" stroke="none" /><circle cx="3.2" cy="11.8" r="1" fill="currentColor" stroke="none" /></svg>,
  demote: <svg {...S}><path d="M6.5 4h7M6.5 8h7M6.5 12h7" /><path d="m2.5 6 2 2-2 2" /></svg>,
  promote: <svg {...S}><path d="M6.5 4h7M6.5 8h7M6.5 12h7" /><path d="m4.5 6-2 2 2 2" /></svg>,

  // --- insert ---
  hyperlink: <svg {...S}><path d="M7 9a2.6 2.6 0 0 0 3.9.3l2-2a2.6 2.6 0 0 0-3.7-3.7l-1.1 1.1" /><path d="M9 7a2.6 2.6 0 0 0-3.9-.3l-2 2a2.6 2.6 0 0 0 3.7 3.7l1.1-1.1" /></svg>,
  pageBreak: <svg {...S}><path d="M4 2.5h8M4 13.5h8" /><path d="M2 8h12" strokeDasharray="2 2" /><path d="M6 5.2 8 3l2 2.2M6 10.8 8 13l2-2.2" /></svg>,
  bookmark: <svg {...S}><path d="M4 2.6h8v10.8L8 10.6l-4 2.8z" /></svg>,

  // --- table ---
  insertTable: <svg {...S}><rect x="2.5" y="3" width="11" height="10" rx="1" /><path d="M2.5 6.6h11M6.3 3v10" /></svg>,
  rowInsert: <svg {...S}><rect x="2.5" y="3" width="11" height="10" rx="1" /><path d="M2.5 8h11" /><path d="M8 5.2v-.1M6.4 6.4h3.2" /></svg>,
  rowDelete: <svg {...S}><rect x="2.5" y="3" width="11" height="10" rx="1" /><path d="M2.5 8h11" /><path d="M6.4 10.6h3.2" /></svg>,
  columnInsert: <svg {...S}><rect x="2.5" y="3" width="11" height="10" rx="1" /><path d="M8 3v10" /><path d="M4.6 8h1.6M5.4 7.2v1.6" /></svg>,
  columnDelete: <svg {...S}><rect x="2.5" y="3" width="11" height="10" rx="1" /><path d="M8 3v10" /><path d="M9.8 8h1.6" /></svg>,
  mergeCells: <svg {...S}><rect x="2.5" y="3.5" width="11" height="9" rx="1" /><path d="M8 3.5v2M8 10.5v2" /><path d="m6.4 8 1.6-1.4L9.6 8l-1.6 1.4z" /></svg>,
  splitCells: <svg {...S}><rect x="2.5" y="3.5" width="11" height="9" rx="1" /><path d="M8 3.5v9" strokeDasharray="2 1.6" /></svg>,

  // --- review ---
  newComment: <svg {...S}><path d="M13.5 9.4a1.6 1.6 0 0 1-1.6 1.6H5.6L2.5 13.6V4.1a1.6 1.6 0 0 1 1.6-1.6h7.8a1.6 1.6 0 0 1 1.6 1.6z" /></svg>,
  prevChange: <svg {...S}><path d="m5.5 10 3-3 3 3" /><path d="M2.5 13.5h11" /></svg>,
  nextChange: <svg {...S}><path d="m5.5 6 3 3 3-3" /><path d="M2.5 2.5h11" /></svg>,
  acceptAll: <svg {...S}><path d="m2.8 8.4 3 3 7.4-7.4" /></svg>,
  rejectAll: <svg {...S}><path d="m4 4 8 8M12 4l-8 8" /></svg>,

  // --- document ---
  find: <svg {...S}><circle cx="7.2" cy="7.2" r="4.2" /><path d="m10.4 10.4 3.1 3.1" /></svg>,
  wordCount: <svg {...S}><path d="M2.5 4h11M2.5 8h11M2.5 12h7" /></svg>,
};

/** The icon for a feature, or `null` when its text label reads better. */
export function iconFor(id: string): JSX.Element | null {
  return ICONS[id] ?? null;
}

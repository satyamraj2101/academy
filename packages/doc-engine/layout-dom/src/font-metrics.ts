/**
 * The font's natural line-height ratio, per HANDOFF.md §7.7.
 *
 * Word multiplies a paragraph's line-height by the font's own natural line
 * height (ascent + descent + line gap); a CSS unitless `line-height` multiplies
 * the *em size* instead, which is a different number for every font whose
 * natural ratio isn't exactly 1 (Arial's is ~1.15, Calibri's ~1.22). A fixed
 * `1.15` fallback, or treating `w:line`'s 240ths multiplier as a CSS unitless
 * one, both reproduce Arial's ratio onto every font and are wrong everywhere
 * else — Calibri alone was ~6% short, which was enough to cost whole pages on
 * long documents (§7.7's résumé/UNITEDLEX numbers).
 *
 * The only way to get the real ratio is to ask the browser: render one line at
 * `line-height: normal` and measure the box it takes. That is what
 * `naturalLineHeightRatio` does, cached per (family, size) so a real document
 * probes each combination once rather than once per paragraph.
 *
 * `lineHeightPx` is kept separate and DOM-free on purpose: it is the pure
 * arithmetic the ratio feeds into, and pure arithmetic is what a Node test can
 * check without a browser — the same split `groupIntoLines` already draws
 * between "needs a browser" and "just needs the numbers a browser produced."
 */

import { twipsToCssPx, type Twip } from '@agmx/ooxml-model';

const cache = new Map<string, number>();

/** Ascender and descender together, so the probe can't land on a flat glyph. */
const PROBE_TEXT = 'Ég';

/**
 * Measures and caches the font's natural line-height ratio (line box height
 * divided by font size) for one (family, size) pair.
 *
 * Requires a real browser layout engine — there is nothing to unit-test here
 * beyond the cache itself; the value is only as good as what the browser
 * reports, which is the entire point of asking it instead of guessing.
 */
export function naturalLineHeightRatio(doc: Document, fontFamily: string, fontSizePx: number): number {
  const key = `${fontFamily}|${fontSizePx}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;

  const probe = doc.createElement('span');
  probe.style.cssText = [
    'position:absolute',
    'left:-99999px',
    'top:0',
    'visibility:hidden',
    'white-space:pre',
    'display:inline-block',
    `font-family:${fontFamily}`,
    `font-size:${fontSizePx}px`,
    'line-height:normal',
  ].join(';');
  probe.textContent = PROBE_TEXT;
  doc.body.appendChild(probe);
  const height = probe.getBoundingClientRect().height;
  probe.remove();

  // A ratio of 0 would zero out every line height it is multiplied into, so
  // fall back to Arial's ratio (the old hardcoded default) rather than
  // propagate a measurement that could only come from a broken environment.
  const ratio = fontSizePx > 0 && height > 0 ? height / fontSizePx : 1.15;
  cache.set(key, ratio);
  return ratio;
}

/** The `w:spacing` fields that decide line height, already resolved to a paragraph. */
export interface LineSpacingInput {
  /** `w:line`, in twips. */
  readonly value?: number;
  readonly rule?: string;
}

/**
 * The paragraph's line-height in CSS px, given the font's natural ratio.
 *
 * `exact` and `atLeast` are already an absolute twips measurement, not a
 * 240ths multiplier — treating `atLeast` like `auto` was a second, smaller bug
 * alongside the one §7.7 named: it fell through to the flat `1.15` fallback
 * instead of the fixed height it names. `auto`, or no `w:spacing` at all
 * (Word's default single spacing, equivalent to an explicit `line="240"`), is
 * where the natural ratio actually applies.
 */
export function lineHeightPx(spacing: LineSpacingInput, ratio: number, fontSizePx: number): number {
  if (spacing.value !== undefined && (spacing.rule === 'exact' || spacing.rule === 'atLeast')) {
    return twipsToCssPx(spacing.value as Twip);
  }
  const multiplier = (spacing.value ?? 240) / 240;
  return ratio * fontSizePx * multiplier;
}

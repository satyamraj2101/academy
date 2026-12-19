import { describe, expect, it } from 'vitest';
import { lineHeightPx } from './font-metrics.js';

describe('lineHeightPx', () => {
  it('treats "exact" as an absolute twips measurement, ignoring the ratio', () => {
    // 240 twips = 16px exactly (96 CSS px per inch, 1440 twips per inch).
    expect(lineHeightPx({ value: 240, rule: 'exact' }, 1.22, 14)).toBeCloseTo(16, 5);
  });

  it('treats "atLeast" the same as "exact" — both are already absolute twips', () => {
    // This was the second bug alongside the ratio one: atLeast fell through to
    // a flat 1.15 fallback instead of the fixed height it actually names.
    expect(lineHeightPx({ value: 240, rule: 'atLeast' }, 1.22, 14)).toBeCloseTo(16, 5);
  });

  it('applies the natural ratio for "auto"', () => {
    expect(lineHeightPx({ value: 240, rule: 'auto' }, 1.22, 14)).toBeCloseTo(1.22 * 14, 5);
  });

  it('applies the 240ths multiplier on top of the ratio for "auto"', () => {
    // 480 twips under lineRule="auto" is double spacing: multiplier 2.
    expect(lineHeightPx({ value: 480, rule: 'auto' }, 1.22, 14)).toBeCloseTo(1.22 * 14 * 2, 5);
  });

  it('treats no `w:spacing` at all the same as an explicit single-spaced 240', () => {
    // Word's own default single spacing, per HANDOFF.md §7.7 — this is the
    // case that used to hit the flat 1.15 fallback regardless of the font.
    expect(lineHeightPx({}, 1.22, 14)).toBeCloseTo(1.22 * 14, 5);
  });

  it('a ratio of 1 recovers plain CSS behaviour, so Arial-like fonts are unaffected', () => {
    expect(lineHeightPx({ value: 240, rule: 'auto' }, 1, 14)).toBeCloseTo(14, 5);
  });
});

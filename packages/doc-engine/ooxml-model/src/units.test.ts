import { describe, expect, it } from 'vitest';
import {
  emitMeasure,
  emu,
  emuToTwips,
  halfPoint,
  halfPointsToPoints,
  inchesToTwips,
  parseEmu,
  parseHalfPoints,
  parsePct50,
  parseTwips,
  parseUniversalMeasureToPoints,
  pct50,
  pct50ToPercent,
  pointsToTwips,
  twip,
  twipsToCssPx,
  twipsToEmu,
  twipsToInches,
  twipsToPoints,
  type Twip,
} from './units.js';

describe('conversions', () => {
  it('anchors twips to the definitional values', () => {
    expect(twipsToInches(twip(1440))).toBe(1);
    expect(twipsToPoints(twip(1440))).toBe(72);
    expect(twipsToPoints(twip(20))).toBe(1);
    expect(inchesToTwips(1)).toBe(1440);
  });

  it('anchors EMU to the definitional values', () => {
    expect(emuToTwips(emu(914400))).toBe(1440);
    expect(twipsToEmu(twip(1440))).toBe(914400);
  });

  it('converts half-points and fiftieths-of-a-percent', () => {
    expect(halfPointsToPoints(halfPoint(24))).toBe(12);
    expect(pct50ToPercent(pct50(5000))).toBe(100);
    expect(pct50ToPercent(pct50(2500))).toBe(50);
  });

  it('converts to CSS pixels only at the render boundary', () => {
    // 1 inch at 96 DPI.
    expect(twipsToCssPx(twip(1440))).toBe(96);
    // A US Letter page is 8.5in wide = 12240 twips = 816 px.
    expect(twipsToCssPx(twip(12240))).toBe(816);
  });

  it('round-trips twips through points without drift at typical magnitudes', () => {
    // Page geometry values seen in the corpus: Letter/A4 dimensions and margins.
    for (const v of [1440, 1080, 720, 12240, 15840, 11906, 16838, 567, 283]) {
      expect(pointsToTwips(twipsToPoints(twip(v)))).toBe(v);
    }
  });
});

describe('parseUniversalMeasureToPoints', () => {
  it('parses each permitted suffix', () => {
    expect(parseUniversalMeasureToPoints('72pt')).toBe(72);
    expect(parseUniversalMeasureToPoints('1in')).toBe(72);
    expect(parseUniversalMeasureToPoints('2.54cm')).toBeCloseTo(72, 6);
    expect(parseUniversalMeasureToPoints('25.4mm')).toBeCloseTo(72, 6);
    expect(parseUniversalMeasureToPoints('6pc')).toBe(72);
    expect(parseUniversalMeasureToPoints('6pi')).toBe(72);
  });

  it('rejects text that is not a universal measure', () => {
    expect(parseUniversalMeasureToPoints('1440')).toBeNull();
    expect(parseUniversalMeasureToPoints('auto')).toBeNull();
    expect(parseUniversalMeasureToPoints('12px')).toBeNull();
    expect(parseUniversalMeasureToPoints('')).toBeNull();
  });
});

describe('parseTwips', () => {
  it('parses a bare twip count', () => {
    expect(parseTwips('1440')).toEqual({ value: 1440 });
    expect(parseTwips('-720')).toEqual({ value: -720 });
  });

  it('parses a universal measure and converts to twips', () => {
    expect(parseTwips('1in')).toEqual({ value: 1440, raw: '1in' });
    expect(parseTwips('72pt')).toEqual({ value: 1440, raw: '72pt' });
  });

  it('returns null for absent or non-measure values', () => {
    expect(parseTwips(null)).toBeNull();
    expect(parseTwips(undefined)).toBeNull();
    expect(parseTwips('')).toBeNull();
    expect(parseTwips('auto')).toBeNull();
  });
});

describe('measurement round-trip through emit', () => {
  it('re-emits a bare count unchanged', () => {
    expect(emitMeasure(parseTwips('1440'))).toBe('1440');
  });

  it('re-emits a universal measure verbatim rather than normalising it', () => {
    // This is the whole reason `raw` exists. Rewriting "1in" as "1440" is
    // semantically identical and still shows up as a diff on every round-trip.
    expect(emitMeasure(parseTwips('1in'))).toBe('1in');
    expect(emitMeasure(parseTwips('2.54cm'))).toBe('2.54cm');
  });

  it('preserves the exact source text including unusual spelling', () => {
    expect(emitMeasure(parseTwips('  1in '))).toBe('  1in ');
  });

  it('emits an integer for a synthesised value', () => {
    const synthesised: { value: Twip } = { value: twip(1440.4) };
    expect(emitMeasure(synthesised)).toBe('1440');
  });

  it('returns null for an absent measurement', () => {
    expect(emitMeasure(null)).toBeNull();
    expect(emitMeasure(undefined)).toBeNull();
  });
});

describe('other attribute parsers', () => {
  it('parses half-points from both forms', () => {
    expect(parseHalfPoints('24')).toEqual({ value: 24 });
    expect(parseHalfPoints('12pt')).toEqual({ value: 24, raw: '12pt' });
  });

  it('parses EMU as a bare integer only', () => {
    expect(parseEmu('914400')).toEqual({ value: 914400 });
    expect(parseEmu('1in')).toBeNull();
  });

  it('parses fiftieths-of-a-percent in both notations', () => {
    expect(parsePct50('5000')).toEqual({ value: 5000 });
    expect(parsePct50('100%')).toEqual({ value: 5000, raw: '100%' });
    expect(parsePct50('2500')).toEqual({ value: 2500 });
  });
});

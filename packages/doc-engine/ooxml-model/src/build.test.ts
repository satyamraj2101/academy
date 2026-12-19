/**
 * These assert the shapes the *emitter* reads, not the shapes a caller might
 * assume. Every constructor here exists because a feature hand-built the wrong
 * one and shipped silently.
 */

import { describe, expect, it } from 'vitest';
import { dxaWidth, nilWidth, pctWidth, twips, uniformCellMargins } from './build.js';
import { emitMeasure } from './units.js';

describe('AST shape constructors', () => {
  it('twips produces what emitMeasure can read', () => {
    // The bug this prevents: a grid column built as `{ type, w }` makes
    // emitMeasure return "NaN", which is written into the file verbatim.
    expect(twips(1440)).toEqual({ value: 1440 });
    expect(emitMeasure(twips(1440))).toBe('1440');
  });

  it('rounds, because twips are integers in the file', () => {
    expect(emitMeasure(twips(100.6))).toBe('101');
  });

  it('dxaWidth nests the measurement under dxa, as CT_TblWidth requires', () => {
    expect(dxaWidth(2880)).toEqual({ type: 'dxa', dxa: { value: 2880 } });
  });

  it('pctWidth uses fiftieths of a percent', () => {
    expect(pctWidth(50)).toEqual({ type: 'pct', pct: { value: 2500 } });
  });

  it('nilWidth is an explicit zero, distinct from absent', () => {
    expect(nilWidth()).toEqual({ type: 'nil' });
  });

  it('uniformCellMargins sets all four edges', () => {
    const m = uniformCellMargins(120);
    expect(m.top).toEqual({ type: 'dxa', dxa: { value: 120 } });
    expect(m.start).toEqual(m.end);
    expect(m.legacyEdgeNames).toBeUndefined();
  });

  it('carries the legacy edge spelling when asked', () => {
    expect(uniformCellMargins(120, true).legacyEdgeNames).toBe(true);
  });
});

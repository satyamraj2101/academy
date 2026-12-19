import { describe, expect, it } from 'vitest';
import { groupIntoLines } from './dom-measurer.js';

const rect = (top: number, bottom: number): { top: number; bottom: number } => ({ top, bottom });

describe('groupIntoLines', () => {
  it('keeps a single run as one line', () => {
    expect(groupIntoLines([rect(0, 20)])).toEqual([{ top: 0, bottom: 20 }]);
  });

  it('merges same-size runs sharing an identical top into one line', () => {
    const rows = groupIntoLines([rect(0, 20), rect(0, 20), rect(0, 20)]);
    expect(rows).toHaveLength(1);
  });

  it('keeps genuinely separate lines apart', () => {
    // Two ordinary lines of uniform 20pt-tall text, one directly below the other.
    const rows = groupIntoLines([rect(0, 20), rect(20, 40)]);
    expect(rows).toHaveLength(2);
  });

  it('merges runs of very different sizes sharing one visual line', () => {
    // The exact bug this exists to fix: a 10.5pt bold heading fragment next to
    // 8.5pt detail text, both baseline-aligned on the same physical line. The
    // smaller run is vertically centred on the shared baseline, not
    // top-aligned with the larger one, so its rect's `top` differs by more
    // than any small fixed pixel tolerance could absorb - here by 6px, comfortably
    // past the 2px tolerance the previous implementation used, while the two
    // ranges [0,21) and [3,18) still plainly overlap.
    const rows = groupIntoLines([rect(0, 21), rect(3, 18)]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({ top: 0, bottom: 21 });
  });

  it('does not merge across a real line break even when sizes vary', () => {
    // A large run on line 1 and a small run on line 2 must not be pulled
    // together just because both are "close enough" in isolation - only
    // actual vertical overlap should merge them, and consecutive lines never
    // overlap by definition.
    const rows = groupIntoLines([rect(0, 21), rect(21, 34)]);
    expect(rows).toHaveLength(2);
  });

  it('merges transitively across a chain of overlapping runs', () => {
    // Three runs of decreasing size, each overlapping only its neighbour, not
    // every other run directly - the merge has to chain A-B and B-C into one
    // row even though A and C alone would not obviously look related.
    const rows = groupIntoLines([rect(0, 21), rect(2, 12), rect(10, 20)]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({ top: 0, bottom: 21 });
  });

  it('is order-independent', () => {
    const forward = groupIntoLines([rect(0, 21), rect(3, 18), rect(21, 34)]);
    const reversed = groupIntoLines([rect(21, 34), rect(3, 18), rect(0, 21)]);
    expect(forward).toHaveLength(2);
    expect(reversed).toHaveLength(2);
  });

  it('returns nothing for no input', () => {
    expect(groupIntoLines([])).toEqual([]);
  });

  it('treats exactly-touching ranges as non-overlapping', () => {
    // [0,20) and [20,40) share only the boundary point, which is the correct
    // reading of "line 1 ends where line 2 begins" - not an overlap.
    expect(groupIntoLines([rect(0, 20), rect(20, 40)])).toHaveLength(2);
  });

  it('separates lines whose glyphs overlap because the line box is shorter', () => {
    // The failure this catches. These are glyph rects - ascent plus descent -
    // not line boxes, and `w:line="240" lineRule="auto"` gives Calibri a 15px
    // line box around rects 17.6px tall. Consecutive lines therefore overlap by
    // 2.6px. Merging on any overlap chained every line in the paragraph into
    // one, and a single "line" cannot be broken, so the paragraph could not be
    // split across pages at all.
    const lines = [];
    for (let i = 0; i < 20; i++) lines.push(rect(i * 15, i * 15 + 17.6));
    expect(groupIntoLines(lines)).toHaveLength(20);
  });

  it('still merges a mixed-size line whose runs overlap substantially', () => {
    // Guards the §7.3 fix against the one above: a small run centred on a big
    // run's baseline lies almost entirely inside it, which is nothing like the
    // sliver two consecutive lines share.
    expect(groupIntoLines([rect(0, 21), rect(6, 18)])).toHaveLength(1);
  });

  it('does not chain a tight-leading paragraph into one line', () => {
    // 8.5pt text at exact 10pt leading: rects 14px tall advancing 12.5px, so
    // consecutive lines overlap by 1.5px of 14 - about 11%.
    const lines = [];
    for (let i = 0; i < 8; i++) lines.push(rect(i * 12.5, i * 12.5 + 14));
    expect(groupIntoLines(lines)).toHaveLength(8);
  });
});

/**
 * Confirms `PROJECT-PLAN.md` Phase B item 7's numbering half needs no new
 * code: `computeListLabels` (`@agmx/ooxml-model`) already derives labels
 * fresh from whichever paragraphs are actually present, so running it on
 * `resolveDocument`'s output — not the original document — is the whole
 * requirement. This test is the proof, not a feature.
 */

import { describe, expect, it } from 'vitest';
import { computeListLabels, type BlockNode, type NumberingRegistry, type Paragraph } from '@agmx/ooxml-model';
import { resolveDocument } from './resolve.js';

const registry: NumberingRegistry = {
  abstractNums: {
    '0': {
      abstractNumId: '0',
      levels: { 0: { level: 0, numFmt: 'decimal' } },
    },
  },
  nums: { '1': { numId: '1', abstractNumId: '0', levelOverrides: {}, startOverrides: {} } },
};

const numbered = (id: string): Paragraph => ({
  kind: 'paragraph',
  id,
  children: [],
  pPr: { numbering: { numId: '1', level: 0 } },
});

describe('numbering after resolution', () => {
  it('renumbers around an excluded conditional clause', () => {
    const blocks: BlockNode[] = [
      numbered('clause1'),
      {
        kind: 'contentControlBlock',
        id: 'sdt1',
        children: [numbered('clause2')],
        sdtPr: { children: [], tag: 'cond.optional' },
      },
      numbered('clause3'),
    ];

    // Before resolution: three numbered clauses, 1/2/3.
    const before = computeListLabels(blocks, registry);
    expect([before.get('clause1')?.text, before.get('clause2')?.text, before.get('clause3')?.text]).toEqual([
      '1.',
      '2.',
      '3.',
    ]);

    const resolved = resolveDocument(blocks, {
      values: {},
      fieldCatalog: { fields: [] },
      conditions: { 'cond.optional': 'false' },
    });

    // clause2's whole region is gone.
    expect(resolved.blocks.map((b) => b.id)).toEqual(['clause1', 'clause3']);

    // Recomputed against what survived: clause3 becomes "2.", not "3." —
    // the renumbering a stale label map would get wrong.
    const after = computeListLabels(resolved.blocks, registry);
    expect(after.get('clause1')?.text).toBe('1.');
    expect(after.get('clause3')?.text).toBe('2.');
  });
});

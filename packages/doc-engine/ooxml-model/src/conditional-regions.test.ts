import { describe, expect, it } from 'vitest';
import type { BlockNode, ContentControlBlock, Paragraph, SdtProperties } from './ast.js';
import { classifyConditionalRegion, collectConditionalRegions } from './conditional-regions.js';

const sdtProps = (overrides: Partial<SdtProperties> = {}): SdtProperties => ({
  children: [],
  ...overrides,
});

const para = (id: string, text = ''): Paragraph => ({
  kind: 'paragraph',
  id,
  children: text === '' ? [] : [{ kind: 'run', id: `${id}r`, children: [{ kind: 'text', id: `${id}t`, text }] }],
});

const region = (
  id: string,
  tag: string | undefined,
  children: readonly BlockNode[],
  sdtOverrides: Partial<SdtProperties> = {},
): ContentControlBlock => ({
  kind: 'contentControlBlock',
  id,
  children,
  sdtPr: sdtProps({ ...(tag === undefined ? {} : { tag }), ...sdtOverrides }),
});

describe('classifyConditionalRegion', () => {
  it('is undefined for a control with no tag', () => {
    expect(classifyConditionalRegion(region('sdt1', undefined, []))).toBeUndefined();
  });

  it('is undefined for a block-level control whose tag is not cond.-prefixed', () => {
    expect(classifyConditionalRegion(region('sdt1', 'clause.governing-law', []))).toBeUndefined();
  });

  it('classifies a cond.-tagged control, deriving a label from the tag when unaliased', () => {
    const result = classifyConditionalRegion(region('sdt1', 'cond.eu-only', []));
    expect(result).toEqual({ tag: 'cond.eu-only', label: 'eu-only', locked: false });
  });

  it('prefers the alias as the label when present', () => {
    const result = classifyConditionalRegion(
      region('sdt1', 'cond.eu-only', [], { alias: 'EU governing law' }),
    );
    expect(result).toEqual({ tag: 'cond.eu-only', label: 'EU governing law', locked: false });
  });

  it('is locked when w:lock is contentLocked', () => {
    const result = classifyConditionalRegion(
      region('sdt1', 'cond.eu-only', [], { lock: 'contentLocked' }),
    );
    expect(result?.locked).toBe(true);
  });

  it('is locked when w:lock is sdtContentLocked', () => {
    const result = classifyConditionalRegion(
      region('sdt1', 'cond.eu-only', [], { lock: 'sdtContentLocked' }),
    );
    expect(result?.locked).toBe(true);
  });

  it('is not locked when w:lock is merely sdtLocked (can\'t delete, can still edit content)', () => {
    const result = classifyConditionalRegion(region('sdt1', 'cond.eu-only', [], { lock: 'sdtLocked' }));
    expect(result?.locked).toBe(false);
  });
});

describe('collectConditionalRegions', () => {
  it('finds nothing in a document with no conditional regions', () => {
    expect(collectConditionalRegions([para('p1', 'Plain clause.')])).toEqual([]);
  });

  it('finds a top-level region at depth 0', () => {
    const r = region('sdt1', 'cond.outer', [para('p1', 'Inside.')]);
    const found = collectConditionalRegions([r]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ region: r, depth: 0 });
  });

  it('gives a nested region depth 1, and the outer stays at depth 0', () => {
    const inner = region('sdt2', 'cond.inner', [para('p2', 'Inner region.')]);
    const outer = region('sdt1', 'cond.outer', [para('p1', 'Outer region.'), inner]);
    const found = collectConditionalRegions([outer]);
    expect(found).toHaveLength(2);
    expect(found.find((f) => f.region === outer)?.depth).toBe(0);
    expect(found.find((f) => f.region === inner)?.depth).toBe(1);
  });

  it('does not add a rail for an ordinary content control between two conditions', () => {
    // A block-level control with no cond. tag (e.g. a field) sits between the
    // two — it must not count as a nesting level of its own.
    const notACondition = region('sdt3', 'clause.fees', [
      region('sdt2', 'cond.inner', [para('p2')]),
    ]);
    const found = collectConditionalRegions([notACondition]);
    expect(found).toHaveLength(1);
    expect(found[0]?.depth).toBe(0);
  });

  it('descends into table cells', () => {
    const r = region('sdt1', 'cond.in-cell', [para('p1')]);
    const table: BlockNode = {
      kind: 'table',
      id: 'tbl1',
      grid: [],
      rows: [
        {
          kind: 'tableRow',
          id: 'tr1',
          cells: [{ kind: 'tableCell', id: 'tc1', children: [r] }],
        },
      ],
    };
    const found = collectConditionalRegions([table]);
    expect(found).toHaveLength(1);
    expect(found[0]?.region).toBe(r);
  });
});

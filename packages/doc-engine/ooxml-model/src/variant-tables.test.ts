import { describe, expect, it } from 'vitest';
import type { BlockNode, ContentControlBlock, Paragraph, SdtProperties } from './ast.js';
import { classifyVariantCase, classifyVariantTable, collectVariantTables } from './variant-tables.js';

const sdtProps = (overrides: Partial<SdtProperties> = {}): SdtProperties => ({
  children: [],
  ...overrides,
});

const para = (id: string, text = ''): Paragraph => ({
  kind: 'paragraph',
  id,
  children: text === '' ? [] : [{ kind: 'run', id: `${id}r`, children: [{ kind: 'text', id: `${id}t`, text }] }],
});

const control = (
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

describe('classifyVariantCase', () => {
  it('is undefined for a control with no tag', () => {
    expect(classifyVariantCase(control('sdt1', undefined, []))).toBeUndefined();
  });

  it('is undefined for a tag not using the case. convention', () => {
    expect(classifyVariantCase(control('sdt1', 'cond.eu-only', []))).toBeUndefined();
  });

  it('classifies a case, deriving matchValue from the tag suffix', () => {
    const result = classifyVariantCase(control('sdt1', 'case.US-CA', []));
    expect(result).toMatchObject({ tag: 'case.US-CA', matchValue: 'US-CA', isFallback: false, label: 'US-CA' });
  });

  it('recognises case.default as the fallback', () => {
    const result = classifyVariantCase(control('sdt1', 'case.default', []));
    expect(result?.isFallback).toBe(true);
  });

  it('prefers the alias as the label', () => {
    const result = classifyVariantCase(control('sdt1', 'case.US-CA', [], { alias: 'California' }));
    expect(result?.label).toBe('California');
  });
});

describe('classifyVariantTable', () => {
  it('is undefined for a tag not using the variant. convention', () => {
    expect(classifyVariantTable(control('sdt1', 'cond.eu-only', []))).toBeUndefined();
  });

  it('classifies a table and its direct cases', () => {
    const fallback = control('sdt3', 'case.default', [para('p3')]);
    const ca = control('sdt2', 'case.US-CA', [para('p2')]);
    const table = control('sdt1', 'variant.non-compete-term', [ca, fallback]);
    const result = classifyVariantTable(table);
    expect(result?.fieldKey).toBe('non-compete-term');
    expect(result?.hasFallback).toBe(true);
    expect(result?.cases.map((c) => c.matchValue)).toEqual(['US-CA', 'default']);
  });

  it('reports hasFallback: false when no case.default is present', () => {
    const table = control('sdt1', 'variant.jurisdiction', [control('sdt2', 'case.EU', [])]);
    expect(classifyVariantTable(table)?.hasFallback).toBe(false);
  });

  it('ignores an ordinary paragraph among the children, only counting case.-tagged controls', () => {
    const table = control('sdt1', 'variant.jurisdiction', [
      para('p1', 'A note about this table.'),
      control('sdt2', 'case.default', []),
    ]);
    expect(classifyVariantTable(table)?.cases).toHaveLength(1);
  });

  it('does not count a case nested inside another wrapper as a direct case', () => {
    const nestedCase = control('sdt3', 'case.default', []);
    const wrapper = control('sdt2', 'clause.wrapper', [nestedCase]);
    const table = control('sdt1', 'variant.jurisdiction', [wrapper]);
    expect(classifyVariantTable(table)?.cases).toHaveLength(0);
  });
});

describe('collectVariantTables', () => {
  it('finds nothing when there are no variant tables', () => {
    expect(collectVariantTables([para('p1')])).toEqual([]);
  });

  it('finds a top-level table at depth 0', () => {
    const t = control('sdt1', 'variant.jurisdiction', [control('sdt2', 'case.default', [para('p1')])]);
    const found = collectVariantTables([t]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ region: t, depth: 0 });
  });

  it('descends through an unrelated wrapper (e.g. a conditional region) to find a table inside it', () => {
    const t = control('sdt2', 'variant.jurisdiction', [control('sdt3', 'case.default', [])]);
    const cond = control('sdt1', 'cond.outer', [t]);
    const found = collectVariantTables([cond]);
    expect(found).toHaveLength(1);
    expect(found[0]?.region).toBe(t);
    // The conditional wrapper is not a variant table, so it adds no depth of its own.
    expect(found[0]?.depth).toBe(0);
  });

  it('gives a table nested inside another table\'s case one more rail', () => {
    const inner = control('sdt3', 'variant.sub-field', [control('sdt4', 'case.default', [])]);
    const outerCase = control('sdt2', 'case.default', [inner]);
    const outer = control('sdt1', 'variant.jurisdiction', [outerCase]);
    const found = collectVariantTables([outer]);
    expect(found).toHaveLength(2);
    expect(found.find((f) => f.region === outer)?.depth).toBe(0);
    expect(found.find((f) => f.region === inner)?.depth).toBe(1);
  });

  it('descends into table cells', () => {
    const t = control('sdt1', 'variant.jurisdiction', [control('sdt2', 'case.default', [])]);
    const tbl: BlockNode = {
      kind: 'table',
      id: 'tbl1',
      grid: [],
      rows: [{ kind: 'tableRow', id: 'tr1', cells: [{ kind: 'tableCell', id: 'tc1', children: [t] }] }],
    };
    const found = collectVariantTables([tbl]);
    expect(found).toHaveLength(1);
    expect(found[0]?.region).toBe(t);
  });
});

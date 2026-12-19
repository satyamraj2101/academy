import { describe, expect, it } from 'vitest';
import type {
  BlockNode,
  ContentControlBlock,
  ContentControlInline,
  FieldCatalog,
  Paragraph,
  SdtProperties,
  Table,
} from '@agmx/ooxml-model';
import { resolveDocument } from './resolve.js';
import type { ResolveInput } from './types.js';

let seq = 0;
const id = (prefix: string): string => `${prefix}${++seq}`;

const sdtProps = (overrides: Partial<SdtProperties> = {}): SdtProperties => ({ children: [], ...overrides });
const run = (s: string) => ({ kind: 'run' as const, id: id('r'), children: [{ kind: 'text' as const, id: id('t'), text: s }] });
const para = (...inline: unknown[]): Paragraph => ({ kind: 'paragraph', id: id('p'), children: inline as never });

const field = (tag: string): ContentControlInline => ({
  kind: 'contentControlInline',
  id: id('sdt'),
  children: [run(`UNRESOLVED-${tag}`)],
  sdtPr: sdtProps({ tag }),
});

const condRegion = (tag: string, children: readonly BlockNode[]): ContentControlBlock => ({
  kind: 'contentControlBlock',
  id: id('sdt'),
  children,
  sdtPr: sdtProps({ tag }),
});

const variantCase = (matchValue: string, children: readonly BlockNode[]): ContentControlBlock => ({
  kind: 'contentControlBlock',
  id: id('sdt'),
  children,
  sdtPr: sdtProps({ tag: `case.${matchValue}` }),
});

const variantTable = (fieldKey: string, cases: readonly ContentControlBlock[]): ContentControlBlock => ({
  kind: 'contentControlBlock',
  id: id('sdt'),
  children: cases,
  sdtPr: sdtProps({ tag: `variant.${fieldKey}` }),
});

const catalog: FieldCatalog = {
  fields: [{ key: 'contract.value', label: 'Contract Value', type: 'currency', source: 'clm' }],
};

function baseInput(overrides: Partial<ResolveInput> = {}): ResolveInput {
  return { values: {}, fieldCatalog: catalog, ...overrides };
}

describe('resolveDocument provenance', () => {
  it('traces a resolved field to itself, tagged with its key', () => {
    const f = field('contract.value');
    const p = para(f);
    const out = resolveDocument([p], baseInput({ values: { 'contract.value': 500 } }));
    const resolvedRunId = `${f.id}~resolved`;
    expect(out.provenance.get(resolvedRunId)).toEqual({
      kind: 'field',
      sourceNodeId: f.id,
      tag: 'contract.value',
    });
  });

  it('does not record provenance for ordinary unconditional prose', () => {
    const p = para(run('Plain clause, no template markup at all.'));
    const out = resolveDocument([p], baseInput());
    expect(out.provenance.has(p.id)).toBe(false);
  });

  it('traces a paragraph inside an included condition to that condition', () => {
    const inner = para(run('EU-only clause.'));
    const region = condRegion('cond.eu-only', [inner]);
    const out = resolveDocument([region], baseInput({ conditions: { 'cond.eu-only': '1 == 1' } }));
    expect(out.provenance.get(inner.id)).toEqual({
      kind: 'condition',
      sourceNodeId: region.id,
      tag: 'cond.eu-only',
    });
  });

  it('records no provenance for content that was excluded (it is not in the output at all)', () => {
    const inner = para(run('Never shown.'));
    const region = condRegion('cond.eu-only', [inner]);
    const out = resolveDocument([region], baseInput({ conditions: { 'cond.eu-only': '1 == 2' } }));
    expect(out.blocks).toHaveLength(0);
    expect(out.provenance.has(inner.id)).toBe(false);
  });

  it('traces a paragraph inside the winning variant case to that case, by the table\'s tag', () => {
    const euClause = para(run('EU terms.'));
    const usClause = para(run('US terms.'));
    const table = variantTable('data_region', [
      variantCase('EU', [euClause]),
      variantCase('US', [usClause]),
    ]);
    const out = resolveDocument([table], baseInput({ values: { data_region: 'EU' } }));
    expect(out.provenance.get(euClause.id)).toEqual({
      kind: 'variant',
      sourceNodeId: table.id,
      tag: 'variant.data_region',
    });
    // The losing case never appears in the output, so it gets no entry either.
    expect(out.provenance.has(usClause.id)).toBe(false);
  });

  it('a table nested in a condition is traced, cells included', () => {
    const cellPara = para(run('In a cell, inside a condition.'));
    const table: Table = {
      kind: 'table',
      id: id('tbl'),
      grid: [],
      rows: [
        {
          kind: 'tableRow',
          id: id('tr'),
          cells: [{ kind: 'tableCell', id: id('tc'), children: [cellPara] }],
        },
      ],
    };
    const region = condRegion('cond.has-table', [table]);
    const out = resolveDocument([region], baseInput({ conditions: { 'cond.has-table': '1 == 1' } }));
    expect(out.provenance.get(table.id)).toEqual({ kind: 'condition', sourceNodeId: region.id, tag: 'cond.has-table' });
    expect(out.provenance.get(cellPara.id)).toEqual({ kind: 'condition', sourceNodeId: region.id, tag: 'cond.has-table' });
  });

  it('nested conditions: the innermost governing construct wins, not the outer one', () => {
    const inner = para(run('Both conditions must hold.'));
    const innerRegion = condRegion('cond.inner', [inner]);
    const outerRegion = condRegion('cond.outer', [innerRegion]);
    const out = resolveDocument(
      [outerRegion],
      baseInput({ conditions: { 'cond.outer': '1 == 1', 'cond.inner': '1 == 1' } }),
    );
    expect(out.provenance.get(inner.id)).toEqual({
      kind: 'condition',
      sourceNodeId: innerRegion.id,
      tag: 'cond.inner',
    });
  });

  it('a field resolved inside a condition is traced to the field, not the condition', () => {
    const f = field('contract.value');
    const p = para(f);
    const region = condRegion('cond.has-field', [p]);
    const out = resolveDocument(
      [region],
      baseInput({ values: { 'contract.value': 42 }, conditions: { 'cond.has-field': '1 == 1' } }),
    );
    // The paragraph itself is governed by the condition...
    expect(out.provenance.get(p.id)).toEqual({ kind: 'condition', sourceNodeId: region.id, tag: 'cond.has-field' });
    // ...but the resolved run inside it is governed by the field, the more specific fact.
    const resolvedRunId = `${f.id}~resolved`;
    expect(out.provenance.get(resolvedRunId)).toEqual({ kind: 'field', sourceNodeId: f.id, tag: 'contract.value' });
  });
});

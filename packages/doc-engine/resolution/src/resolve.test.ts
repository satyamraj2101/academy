import { describe, expect, it } from 'vitest';
import type {
  BlockNode,
  ContentControlBlock,
  ContentControlInline,
  FieldCatalog,
  Paragraph,
  SdtProperties,
  Value,
} from '@agmx/ooxml-model';
import { resolveDocument } from './resolve.js';
import type { ResolveInput } from './types.js';

let seq = 0;
const id = (prefix: string): string => `${prefix}${++seq}`;

const sdtProps = (overrides: Partial<SdtProperties> = {}): SdtProperties => ({
  children: [],
  ...overrides,
});

const text = (s: string): { kind: 'text'; id: string; text: string } => ({ kind: 'text', id: id('t'), text: s });
const run = (s: string) => ({ kind: 'run' as const, id: id('r'), children: [text(s)] });
const para = (...inline: unknown[]): Paragraph => ({ kind: 'paragraph', id: id('p'), children: inline as never });

const field = (tag: string): ContentControlInline => ({
  kind: 'contentControlInline',
  id: id('sdt'),
  children: [run(`UNRESOLVED-${tag}`)],
  sdtPr: sdtProps({ tag }),
});

const condRegion = (tag: string, children: readonly BlockNode[], lock?: string): ContentControlBlock => ({
  kind: 'contentControlBlock',
  id: id('sdt'),
  children,
  sdtPr: sdtProps({ tag, ...(lock === undefined ? {} : { lock }) }),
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
  fields: [
    { key: 'contract.value', label: 'Contract Value', type: 'currency', source: 'clm' },
    { key: 'counterparty.risk_tier', label: 'Risk tier', type: 'number', source: 'clm' },
    { key: 'data_region', label: 'Data region', type: 'string', source: 'clm' },
  ],
};

function baseInput(overrides: Partial<ResolveInput> = {}): ResolveInput {
  return { values: {}, fieldCatalog: catalog, ...overrides };
}

function inlineText(n: any): string {
  if (n.kind === 'run') return n.children.map((c: any) => c.text ?? '').join('');
  if (Array.isArray(n.children)) return n.children.map(inlineText).join('');
  return '';
}

function textOf(block: BlockNode): string {
  if (block.kind !== 'paragraph') return '';
  return block.children.map(inlineText).join('');
}

describe('resolveDocument — fields', () => {
  it('replaces a resolved field with plain text, no wrapper left', () => {
    const doc = [para(field('contract.value'))];
    const out = resolveDocument(doc, baseInput({ values: { 'contract.value': 1_250_000 } }));
    expect(textOf(out.blocks[0]!)).toBe('1250000');
    const p = out.blocks[0] as Paragraph;
    expect(p.children.every((n: any) => n.kind === 'run')).toBe(true);
  });

  it('formats a boolean field as Yes/No', () => {
    const catalogWithBool: FieldCatalog = { fields: [{ key: 'confirmed', label: 'Confirmed', type: 'boolean', source: 'clm' }] };
    const doc = [para(field('confirmed'))];
    const out = resolveDocument(doc, baseInput({ fieldCatalog: catalogWithBool, values: { confirmed: true } }));
    expect(textOf(out.blocks[0]!)).toBe('Yes');
  });

  it('leaves an unbound field in place and reports an issue', () => {
    const doc = [para(field('contract.value'))];
    const out = resolveDocument(doc, baseInput());
    expect(textOf(out.blocks[0]!)).toBe('UNRESOLVED-contract.value');
    expect(out.issues).toContainEqual(
      expect.objectContaining({ kind: 'unresolved-field', message: "'contract.value' has no value" }),
    );
  });

  it('is transparent to a content control with no tag at all', () => {
    const untagged: ContentControlInline = { kind: 'contentControlInline', id: id('sdt'), children: [run('plain')] };
    const doc = [para(untagged)];
    const out = resolveDocument(doc, baseInput());
    expect(textOf(out.blocks[0]!)).toBe('plain');
    expect(out.issues).toHaveLength(0);
  });
});

describe('resolveDocument — conditional regions', () => {
  it('splices in the region\'s content, wrapper gone, when the condition holds', () => {
    const doc = [condRegion('cond.eu-only', [para(run('EU clause.'))])];
    const out = resolveDocument(
      doc,
      baseInput({ conditions: { 'cond.eu-only': 'data_region == "EU"' }, values: { data_region: 'EU' } }),
    );
    expect(out.blocks).toHaveLength(1);
    expect(out.blocks[0]!.kind).toBe('paragraph');
    expect(textOf(out.blocks[0]!)).toBe('EU clause.');
  });

  it('removes the region entirely, wrapper and content both, when the condition fails', () => {
    const doc = [para(run('Before.')), condRegion('cond.eu-only', [para(run('EU clause.'))]), para(run('After.'))];
    const out = resolveDocument(
      doc,
      baseInput({ conditions: { 'cond.eu-only': 'data_region == "EU"' }, values: { data_region: 'US' } }),
    );
    expect(out.blocks.map(textOf)).toEqual(['Before.', 'After.']);
  });

  it('excludes and reports condition-missing when no expression was supplied', () => {
    const doc = [condRegion('cond.eu-only', [para(run('EU clause.'))])];
    const out = resolveDocument(doc, baseInput());
    expect(out.blocks).toHaveLength(0);
    expect(out.issues).toContainEqual(expect.objectContaining({ kind: 'condition-missing' }));
  });

  it('excludes and reports condition-parse-error for malformed expression source', () => {
    const doc = [condRegion('cond.x', [para(run('x'))])];
    const out = resolveDocument(doc, baseInput({ conditions: { 'cond.x': '1 +' } }));
    expect(out.blocks).toHaveLength(0);
    expect(out.issues).toContainEqual(expect.objectContaining({ kind: 'condition-parse-error' }));
  });

  it('excludes and reports condition-type-error for an ill-typed expression', () => {
    const doc = [condRegion('cond.x', [para(run('x'))])];
    const out = resolveDocument(doc, baseInput({ conditions: { 'cond.x': 'contract.value == "abc"' } }));
    expect(out.blocks).toHaveLength(0);
    expect(out.issues).toContainEqual(expect.objectContaining({ kind: 'condition-type-error' }));
  });

  it('excludes and reports condition-not-boolean when the expression types to a non-boolean', () => {
    const doc = [condRegion('cond.x', [para(run('x'))])];
    const out = resolveDocument(doc, baseInput({ conditions: { 'cond.x': 'contract.value' } }));
    expect(out.blocks).toHaveLength(0);
    expect(out.issues).toContainEqual(expect.objectContaining({ kind: 'condition-not-boolean' }));
  });

  it('supports nesting: a false outer condition drops its inner condition entirely, no evaluation attempted', () => {
    const inner = condRegion('cond.inner', [para(run('Inner.'))]);
    const outer = condRegion('cond.outer', [para(run('Outer.')), inner]);
    const out = resolveDocument(
      doc([outer]),
      baseInput({ conditions: { 'cond.outer': 'data_region == "EU"' }, values: { data_region: 'US' } }),
    );
    expect(out.blocks).toHaveLength(0);
    // The inner condition was never reached, so it never contributes an issue.
    expect(out.issues.filter((i) => i.message.includes('cond.inner'))).toHaveLength(0);
  });

  it('supports nesting: a true outer condition still evaluates and can exclude its inner one', () => {
    const inner = condRegion('cond.inner', [para(run('Inner.'))]);
    const outer = condRegion('cond.outer', [para(run('Outer.')), inner]);
    const out = resolveDocument(
      doc([outer]),
      baseInput({
        conditions: { 'cond.outer': 'true', 'cond.inner': 'false' },
        values: {},
      }),
    );
    expect(out.blocks.map(textOf)).toEqual(['Outer.']);
  });
});

describe('resolveDocument — variant tables', () => {
  it('picks the matching case and drops every other case plus the table wrapper', () => {
    const table = variantTable('data_region', [
      variantCase('EU', [para(run('EU terms.'))]),
      variantCase('default', [para(run('Default terms.'))]),
    ]);
    const out = resolveDocument(doc([table]), baseInput({ values: { data_region: 'EU' } }));
    expect(out.blocks.map(textOf)).toEqual(['EU terms.']);
  });

  it('falls back to case.default when no case matches', () => {
    const table = variantTable('data_region', [
      variantCase('EU', [para(run('EU terms.'))]),
      variantCase('default', [para(run('Default terms.'))]),
    ]);
    const out = resolveDocument(doc([table]), baseInput({ values: { data_region: 'US' } }));
    expect(out.blocks.map(textOf)).toEqual(['Default terms.']);
  });

  it('reports variant-no-match and drops everything when there is no fallback either', () => {
    const table = variantTable('data_region', [variantCase('EU', [para(run('EU terms.'))])]);
    const out = resolveDocument(doc([table]), baseInput({ values: { data_region: 'US' } }));
    expect(out.blocks).toHaveLength(0);
    expect(out.issues).toContainEqual(expect.objectContaining({ kind: 'variant-no-match' }));
  });

  it('resolves a condition nested inside the winning case', () => {
    const winningCase = variantCase('EU', [condRegion('cond.gdpr', [para(run('GDPR clause.'))])]);
    const table = variantTable('data_region', [winningCase, variantCase('default', [para(run('Default.'))])]);
    const out = resolveDocument(
      doc([table]),
      baseInput({ values: { data_region: 'EU' }, conditions: { 'cond.gdpr': 'true' } }),
    );
    expect(out.blocks.map(textOf)).toEqual(['GDPR clause.']);
  });
});

describe('resolveDocument — tables', () => {
  it('resolves fields inside table cells', () => {
    const table: BlockNode = {
      kind: 'table',
      id: id('tbl'),
      grid: [],
      rows: [
        {
          kind: 'tableRow',
          id: id('tr'),
          cells: [{ kind: 'tableCell', id: id('tc'), children: [para(field('contract.value'))] }],
        },
      ],
    };
    const out = resolveDocument(doc([table]), baseInput({ values: { 'contract.value': 42 } }));
    const resolvedTable = out.blocks[0] as any;
    expect(textOf(resolvedTable.rows[0].cells[0].children[0])).toBe('42');
  });
});

function doc(blocks: readonly BlockNode[]): readonly BlockNode[] {
  return blocks;
}

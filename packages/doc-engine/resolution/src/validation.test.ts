import { describe, expect, it } from 'vitest';
import type {
  BlockNode,
  ContentControlBlock,
  ContentControlInline,
  FieldCatalog,
  Paragraph,
  SdtProperties,
} from '@agmx/ooxml-model';
import { computeValidationReport } from './validation.js';

let seq = 0;
const id = (p: string): string => `${p}${++seq}`;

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

const bookmarkStart = (name: string) => ({ kind: 'bookmarkStart' as const, id: id('bms'), bookmarkId: id('bid'), name });
const bookmarkEnd = () => ({ kind: 'bookmarkEnd' as const, id: id('bme'), bookmarkId: id('bid') });
const refField = (target: string) => ({
  kind: 'fieldSimple' as const,
  id: id('fsm'),
  instruction: ` REF ${target} \\h `,
  children: [run('3')],
});

const catalog: FieldCatalog = {
  fields: [
    { key: 'contract.value', label: 'Contract Value', type: 'currency', source: 'clm' },
    { key: 'counterparty.risk_tier', label: 'Risk tier', type: 'number', source: 'clm' },
  ],
};

describe('computeValidationReport — unbound fields', () => {
  it('errors when a tagged field has no catalog entry', () => {
    const report = computeValidationReport([para(field('nonexistent.field'))], { fields: [] });
    expect(report.errors).toContainEqual(expect.objectContaining({ kind: 'unbound-field' }));
  });

  it('does not error when the catalog has the field', () => {
    const report = computeValidationReport([para(field('contract.value'))], catalog);
    expect(report.errors.filter((e) => e.kind === 'unbound-field')).toHaveLength(0);
  });
});

describe('computeValidationReport — condition expressions', () => {
  it('errors on a condition that fails to parse', () => {
    const report = computeValidationReport(
      [condRegion('cond.x', [para(run('x'))])],
      catalog,
      { 'cond.x': '1 +' },
    );
    expect(report.errors).toContainEqual(expect.objectContaining({ kind: 'condition-parse-error' }));
  });

  it('errors on a condition that fails to type-check', () => {
    const report = computeValidationReport(
      [condRegion('cond.x', [para(run('x'))])],
      catalog,
      { 'cond.x': 'contract.value == "abc"' },
    );
    expect(report.errors).toContainEqual(expect.objectContaining({ kind: 'condition-type-error' }));
  });

  it('errors on a well-typed non-boolean condition', () => {
    const report = computeValidationReport(
      [condRegion('cond.x', [para(run('x'))])],
      catalog,
      { 'cond.x': 'contract.value' },
    );
    expect(report.errors).toContainEqual(expect.objectContaining({ kind: 'condition-type-error' }));
  });

  it('flags a constant-false condition as unreachable', () => {
    const report = computeValidationReport(
      [condRegion('cond.dead', [para(run('Never included.'))])],
      catalog,
      { 'cond.dead': '"US" == "EU"' },
    );
    expect(report.errors).toContainEqual(expect.objectContaining({ kind: 'unreachable-condition' }));
  });

  it('does not flag a constant-true condition as unreachable', () => {
    const report = computeValidationReport(
      [condRegion('cond.always', [para(run('Always included.'))])],
      catalog,
      { 'cond.always': 'true' },
    );
    expect(report.errors.filter((e) => e.kind === 'unreachable-condition')).toHaveLength(0);
  });

  it('does not attempt to evaluate a condition that references a field — cannot know without values', () => {
    const report = computeValidationReport(
      [condRegion('cond.x', [para(run('x'))])],
      catalog,
      { 'cond.x': 'contract.value > 500_000' },
    );
    expect(report.errors.filter((e) => e.kind === 'unreachable-condition')).toHaveLength(0);
  });

  it('reports no condition-related errors when there is nothing wrong', () => {
    const report = computeValidationReport(
      [condRegion('cond.x', [para(run('x'))])],
      catalog,
      { 'cond.x': 'contract.value > 500_000 && counterparty.risk_tier >= 3' },
    );
    expect(report.errors).toHaveLength(0);
  });
});

describe('computeValidationReport — variant tables', () => {
  it('errors when a variant table has no case.default', () => {
    const table = variantTable('data_region', [variantCase('EU', [para(run('EU terms.'))])]);
    const report = computeValidationReport([table], { fields: [] });
    expect(report.errors).toContainEqual(expect.objectContaining({ kind: 'variant-no-fallback' }));
  });

  it('does not error when a fallback is present', () => {
    const table = variantTable('data_region', [
      variantCase('EU', [para(run('EU terms.'))]),
      variantCase('default', [para(run('Default.'))]),
    ]);
    const report = computeValidationReport([table], { fields: [] });
    expect(report.errors.filter((e) => e.kind === 'variant-no-fallback')).toHaveLength(0);
  });
});

describe('computeValidationReport — dangling-reference risk', () => {
  it('flags a reference outside the condition guarding its target', () => {
    const region = condRegion('cond.optional', [
      para(bookmarkStart('Ref1'), run('Guarded clause.'), bookmarkEnd()),
    ]);
    const referencingParagraph = para(run('See '), refField('Ref1'), run('.'));
    const report = computeValidationReport([region, referencingParagraph], { fields: [] });
    expect(report.errors).toContainEqual(expect.objectContaining({ kind: 'dangling-reference-risk' }));
  });

  it('does not flag a reference nested inside the same condition as its target', () => {
    const region = condRegion('cond.optional', [
      para(bookmarkStart('Ref1'), run('Guarded clause.'), bookmarkEnd()),
      para(run('See '), refField('Ref1'), run('.')),
    ]);
    const report = computeValidationReport([region], { fields: [] });
    expect(report.errors.filter((e) => e.kind === 'dangling-reference-risk')).toHaveLength(0);
  });

  it('does not flag a reference to an unconditional bookmark, even from inside a condition', () => {
    const unconditional = para(bookmarkStart('Ref1'), run('Always present.'), bookmarkEnd());
    const region = condRegion('cond.optional', [para(run('See '), refField('Ref1'), run('.'))]);
    const report = computeValidationReport([unconditional, region], { fields: [] });
    expect(report.errors.filter((e) => e.kind === 'dangling-reference-risk')).toHaveLength(0);
  });

  it('flags a reference from outside a variant case to a bookmark inside it', () => {
    const table = variantTable('data_region', [
      variantCase('EU', [para(bookmarkStart('Ref1'), run('EU-only clause.'), bookmarkEnd())]),
      variantCase('default', [para(run('Default.'))]),
    ]);
    const referencingParagraph = para(run('See '), refField('Ref1'), run('.'));
    const report = computeValidationReport([table, referencingParagraph], { fields: [] });
    expect(report.errors).toContainEqual(expect.objectContaining({ kind: 'dangling-reference-risk' }));
  });

  it('does not flag a reference to a bookmark not present at all — that is findDanglingReferences\' job, post-resolution', () => {
    const referencingParagraph = para(run('See '), refField('NeverDefined'), run('.'));
    const report = computeValidationReport([referencingParagraph], { fields: [] });
    expect(report.errors.filter((e) => e.kind === 'dangling-reference-risk')).toHaveLength(0);
  });
});

describe('computeValidationReport — total, never throws', () => {
  it('handles a document with everything wrong at once without throwing', () => {
    const region = condRegion('cond.broken', [para(field('missing.field'))]);
    const table = variantTable('x', [variantCase('a', [para(run('a'))])]);
    expect(() =>
      computeValidationReport([region, table], { fields: [] }, { 'cond.broken': '1 +' }),
    ).not.toThrow();
  });
});

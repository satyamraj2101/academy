import { describe, expect, it } from 'vitest';
import type { BlockNode, ContentControlBlock, ContentControlInline, FieldCatalog, Paragraph, SdtProperties } from '@agmx/ooxml-model';
import { runTemplateTest, runTemplateTests } from './harness.js';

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

const catalog: FieldCatalog = {
  fields: [
    { key: 'contract.value', label: 'Contract Value', type: 'currency', source: 'clm' },
    { key: 'confirmed', label: 'Confirmed', type: 'boolean', source: 'clm' },
  ],
};

describe('runTemplateTest — conditions', () => {
  const doc: BlockNode[] = [condRegion('cond.eu-only', [para(run('EU clause.'))])];
  const conditions = { 'cond.eu-only': 'data_region == "EU"' };
  const regionCatalog: FieldCatalog = { fields: [{ key: 'data_region', label: 'Data region', type: 'string', source: 'clm' }] };

  it('passes when the expected condition is included', () => {
    const result = runTemplateTest(doc, regionCatalog, {
      name: 'EU case',
      values: { data_region: 'EU' },
      expect: { conditionsIncluded: ['cond.eu-only'] },
    }, conditions);
    expect(result).toMatchObject({ passed: true, failures: [] });
  });

  it('fails when the expected condition is not actually included', () => {
    const result = runTemplateTest(doc, regionCatalog, {
      name: 'wrongly expects EU',
      values: { data_region: 'US' },
      expect: { conditionsIncluded: ['cond.eu-only'] },
    }, conditions);
    expect(result.passed).toBe(false);
    expect(result.failures[0]?.message).toContain('expected \'cond.eu-only\' to be included');
  });

  it('passes when the expected condition is excluded', () => {
    const result = runTemplateTest(doc, regionCatalog, {
      name: 'US case',
      values: { data_region: 'US' },
      expect: { conditionsExcluded: ['cond.eu-only'] },
    }, conditions);
    expect(result.passed).toBe(true);
  });
});

describe('runTemplateTest — variant tables', () => {
  const doc: BlockNode[] = [
    variantTable('data_region', [
      variantCase('EU', [para(run('EU terms.'))]),
      variantCase('default', [para(run('Default terms.'))]),
    ]),
  ];

  it('passes when the expected case wins', () => {
    const result = runTemplateTest(doc, { fields: [] }, {
      name: 'EU wins',
      values: { data_region: 'EU' },
      expect: { variantChosen: { 'variant.data_region': 'EU' } },
    });
    expect(result.passed).toBe(true);
  });

  it('passes when the fallback wins and the test expects "default"', () => {
    const result = runTemplateTest(doc, { fields: [] }, {
      name: 'fallback wins',
      values: { data_region: 'US' },
      expect: { variantChosen: { 'variant.data_region': 'default' } },
    });
    expect(result.passed).toBe(true);
  });

  it('fails with a clear message when the wrong case wins', () => {
    const result = runTemplateTest(doc, { fields: [] }, {
      name: 'expects EU, gets default',
      values: { data_region: 'US' },
      expect: { variantChosen: { 'variant.data_region': 'EU' } },
    });
    expect(result.passed).toBe(false);
    expect(result.failures[0]?.message).toContain("expected case 'EU', got 'default'");
  });
});

describe('runTemplateTest — field text', () => {
  it('passes when a field resolves to the expected text', () => {
    const result = runTemplateTest([para(field('contract.value'))], catalog, {
      name: 'value reads correctly',
      values: { 'contract.value': 1_250_000 },
      expect: { fieldText: { 'contract.value': '1250000' } },
    });
    expect(result.passed).toBe(true);
  });

  it('checks a boolean field formats as Yes/No, matching resolveDocument itself', () => {
    const result = runTemplateTest([para(field('confirmed'))], catalog, {
      name: 'boolean formatting',
      values: { confirmed: true },
      expect: { fieldText: { confirmed: 'Yes' } },
    });
    expect(result.passed).toBe(true);
  });

  it('fails with expected-vs-actual when the text does not match', () => {
    const result = runTemplateTest([para(field('contract.value'))], catalog, {
      name: 'wrong expectation',
      values: { 'contract.value': 500 },
      expect: { fieldText: { 'contract.value': '999' } },
    });
    expect(result.passed).toBe(false);
    expect(result.failures[0]?.message).toBe("field 'contract.value': expected '999', got '500'");
  });

  it('fails when the field has no value at all, rather than silently passing', () => {
    const result = runTemplateTest([para(field('contract.value'))], catalog, {
      name: 'unbound',
      values: {},
      expect: { fieldText: { 'contract.value': '500' }, allowIssues: true },
    });
    expect(result.passed).toBe(false);
    expect(result.failures[0]?.message).toContain('did not resolve');
  });
});

describe('runTemplateTest — issues', () => {
  it('fails by default when resolution produces an unexpected issue', () => {
    const result = runTemplateTest([para(field('contract.value'))], catalog, {
      name: 'unbound field, no expectation set',
      values: {},
      expect: {},
    });
    expect(result.passed).toBe(false);
    expect(result.failures[0]?.message).toContain('unexpected resolution issue');
  });

  it('passes when allowIssues is explicitly set for a case that expects a problem', () => {
    const result = runTemplateTest([para(field('contract.value'))], catalog, {
      name: 'deliberately incomplete',
      values: {},
      expect: { allowIssues: true },
    });
    expect(result.passed).toBe(true);
  });
});

describe('runTemplateTests — multiple cases', () => {
  it('runs every case and reports each independently', () => {
    const doc: BlockNode[] = [condRegion('cond.eu-only', [para(run('EU clause.'))])];
    const conditions = { 'cond.eu-only': 'data_region == "EU"' };
    const regionCatalog: FieldCatalog = { fields: [{ key: 'data_region', label: 'Data region', type: 'string', source: 'clm' }] };
    const results = runTemplateTests(doc, regionCatalog, [
      { name: 'EU', values: { data_region: 'EU' }, expect: { conditionsIncluded: ['cond.eu-only'] } },
      { name: 'US', values: { data_region: 'US' }, expect: { conditionsIncluded: ['cond.eu-only'] } },
    ], conditions);

    expect(results.map((r) => r.name)).toEqual(['EU', 'US']);
    expect(results[0]?.passed).toBe(true);
    expect(results[1]?.passed).toBe(false);
  });

  it('never throws even when a case is fundamentally malformed', () => {
    const doc: BlockNode[] = [condRegion('cond.x', [para(run('x'))])];
    expect(() =>
      runTemplateTests(doc, { fields: [] }, [{ name: 'broken', values: {}, conditions: { 'cond.x': '1 +' }, expect: {} }]),
    ).not.toThrow();
  });
});

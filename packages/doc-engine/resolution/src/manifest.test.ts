import { describe, expect, it } from 'vitest';
import type { BlockNode, ContentControlBlock, ContentControlInline, FieldCatalog, Paragraph, SdtProperties } from '@agmx/ooxml-model';
import { computeDataManifest } from './manifest.js';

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

describe('computeDataManifest', () => {
  it('lists a tagged inline field with source unknown when the catalog has no entry', () => {
    const m = computeDataManifest([para(field('contract.value'))]);
    expect(m.requirements).toHaveLength(1);
    expect(m.requirements[0]).toMatchObject({ key: 'contract.value', source: 'unknown' });
    expect(m.requirements[0]?.label).toBeUndefined();
  });

  it('enriches a requirement with label/type/source when the catalog has an entry', () => {
    const catalog: FieldCatalog = {
      fields: [{ key: 'contract.value', label: 'Contract Value', type: 'currency', source: 'clm' }],
    };
    const m = computeDataManifest([para(field('contract.value'))], catalog);
    expect(m.requirements[0]).toEqual({
      key: 'contract.value',
      label: 'Contract Value',
      type: 'currency',
      source: 'clm',
      usedAt: [expect.any(String)],
    });
  });

  it('surfaces an external (@sf.-style) field the same way as any other, per DESIGN.md §8', () => {
    const catalog: FieldCatalog = {
      fields: [{ key: 'sf.account.billing_country', label: 'Billing Country', type: 'string', source: 'integration:sf' }],
    };
    const m = computeDataManifest([para(field('sf.account.billing_country'))], catalog);
    expect(m.requirements[0]?.source).toBe('integration:sf');
  });

  it('deduplicates a field used at more than one place, recording every location', () => {
    const f1 = field('contract.value');
    const f2 = field('contract.value');
    const m = computeDataManifest([para(f1), para(f2)]);
    expect(m.requirements).toHaveLength(1);
    expect(m.requirements[0]?.usedAt).toHaveLength(2);
    expect(m.requirements[0]?.usedAt).toEqual(expect.arrayContaining([f1.id, f2.id]));
  });

  it('does not list a conditional region\'s own tag as a field requirement', () => {
    const m = computeDataManifest([condRegion('cond.eu-only', [para(run('Clause.'))])]);
    expect(m.requirements).toHaveLength(0);
  });

  it('does not list a variant case tag, but does list the table\'s own lookup key', () => {
    const table = variantTable('data_region', [
      variantCase('EU', [para(field('contract.value'))]),
      variantCase('default', [para(run('Default.'))]),
    ]);
    const m = computeDataManifest([table]);
    const keys = m.requirements.map((r) => r.key).sort();
    expect(keys).toEqual(['contract.value', 'data_region']);
  });

  it('finds a field nested inside a table cell', () => {
    const table: BlockNode = {
      kind: 'table',
      id: id('tbl'),
      grid: [],
      rows: [{ kind: 'tableRow', id: id('tr'), cells: [{ kind: 'tableCell', id: id('tc'), children: [para(field('fee'))] }] }],
    };
    const m = computeDataManifest([table]);
    expect(m.requirements.map((r) => r.key)).toEqual(['fee']);
  });

  it('finds fields referenced only inside a condition expression, with no chip anywhere', () => {
    const m = computeDataManifest(
      [condRegion('cond.big-deal', [para(run('Big deal clause.'))])],
      { fields: [] },
      { 'cond.big-deal': 'contract.value > 500_000 && counterparty.risk_tier >= 3' },
    );
    const keys = m.requirements.map((r) => r.key).sort();
    expect(keys).toEqual(['contract.value', 'counterparty.risk_tier']);
  });

  it('does not report a collection method\'s item-scoped fields as top-level requirements', () => {
    const catalog: FieldCatalog = {
      fields: [
        { key: 'line_items', label: 'Line items', type: { kind: 'collection', of: { kind: 'record', fields: { region: 'string', amount: 'number' } } }, source: 'clm' },
      ],
    };
    const m = computeDataManifest(
      [condRegion('cond.emea', [para(run('x'))])],
      catalog,
      { 'cond.emea': 'line_items.where(region == "EMEA").sum(amount) > 0' },
    );
    expect(m.requirements.map((r) => r.key)).toEqual(['line_items']);
  });

  it('ignores a malformed condition expression rather than throwing', () => {
    expect(() =>
      computeDataManifest([condRegion('cond.x', [para(run('x'))])], { fields: [] }, { 'cond.x': '1 +' }),
    ).not.toThrow();
  });

  it('surfaces a sig.<role> signature block as a field requirement, with no engine change needed (#31/U3)', () => {
    // sig.company/sig.counterparty/sig.witness fall through the same
    // "neither condition nor variant table" branch an ordinary field-wrapping
    // control does - the anchor the host needs to locate a signature block
    // for signer routing is already produced by the existing fallback.
    const m = computeDataManifest([condRegion('sig.company', [para(run('By: ___'))])]);
    expect(m.requirements).toHaveLength(1);
    expect(m.requirements[0]).toMatchObject({ key: 'sig.company', source: 'unknown' });
  });

  it('surfaces a field chip nested inside a signature block as its own requirement too', () => {
    const m = computeDataManifest([condRegion('sig.counterparty', [para(field('counterparty.legal_name'))])]);
    const keys = m.requirements.map((r) => r.key).sort();
    expect(keys).toEqual(['counterparty.legal_name', 'sig.counterparty']);
  });

  it('is transparent to an untagged content control', () => {
    const untagged: ContentControlInline = { kind: 'contentControlInline', id: id('sdt'), children: [run('plain')] };
    const m = computeDataManifest([para(untagged)]);
    expect(m.requirements).toHaveLength(0);
  });
});

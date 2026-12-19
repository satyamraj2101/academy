import { describe, expect, it } from 'vitest';
import type { ContentControlInline, SdtProperties } from './ast.js';
import { classifyField, type FieldCatalog, type FieldDef } from './template-fields.js';

const sdtProps = (tag?: string): SdtProperties => ({
  children: [],
  ...(tag === undefined ? {} : { tag }),
});

const control = (tag?: string): ContentControlInline => ({
  kind: 'contentControlInline',
  id: 'sdt1',
  children: [],
  sdtPr: sdtProps(tag),
});

const clmDef = (overrides: Partial<Extract<FieldDef, { source: 'clm' }>> = {}): FieldDef => ({
  key: 'contract.value',
  label: 'Contract Value',
  type: 'currency',
  source: 'clm',
  ...overrides,
});

const catalog = (...fields: FieldDef[]): FieldCatalog => ({ fields });

describe('classifyField', () => {
  it('is undefined for a control with no tag — not a field at all', () => {
    expect(classifyField(control(undefined), catalog())).toBeUndefined();
  });

  it('is undefined for a control whose sdtPr is absent entirely', () => {
    const bare: ContentControlInline = { kind: 'contentControlInline', id: 'sdt1', children: [] };
    expect(classifyField(bare, catalog())).toBeUndefined();
  });

  it('is unbound when the tag matches nothing in the catalog', () => {
    const result = classifyField(control('contract.value'), catalog());
    expect(result).toEqual({ kind: 'unbound', key: 'contract.value' });
  });

  it('is bound when the catalog has it, source is clm, and no value is supplied', () => {
    const def = clmDef();
    const result = classifyField(control('contract.value'), catalog(def));
    expect(result).toEqual({ kind: 'bound', def });
  });

  it('is readOnly when source is clm and the def says readOnly', () => {
    const def = clmDef({ readOnly: true });
    const result = classifyField(control('contract.value'), catalog(def));
    expect(result).toEqual({ kind: 'readOnly', def });
  });

  it('is external when source is not clm, regardless of any readOnly-shaped intent', () => {
    const def: FieldDef = {
      key: 'sf.Account.BillingCountry',
      label: 'Billing Country',
      type: 'string',
      source: 'integration:sf',
    };
    const result = classifyField(control('sf.Account.BillingCountry'), catalog(def));
    expect(result).toEqual({ kind: 'external', def });
  });

  it('is resolved when values supplies the key, taking precedence over readOnly/external', () => {
    const def = clmDef({ readOnly: true });
    const result = classifyField(control('contract.value'), catalog(def), {
      'contract.value': 1_250_000,
    });
    expect(result).toEqual({ kind: 'resolved', def, value: 1_250_000 });
  });

  it('treats a value explicitly set to null as resolved, not absent', () => {
    const def = clmDef();
    const result = classifyField(control('contract.value'), catalog(def), {
      'contract.value': null,
    });
    expect(result).toEqual({ kind: 'resolved', def, value: null });
  });

  it('is not resolved merely because some other key is present in values', () => {
    const def = clmDef();
    const result = classifyField(control('contract.value'), catalog(def), {
      'contract.other': 42,
    });
    expect(result).toEqual({ kind: 'bound', def });
  });
});

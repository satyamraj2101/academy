import { describe, expect, it } from 'vitest';
import type { FieldCatalog } from '@agmx/ooxml-model';
import { parseExpression } from './parser.js';
import { typeCheck } from './typecheck.js';
import { BUILTIN_FUNCTIONS, scopeFromCatalog } from './types.js';

const catalog: FieldCatalog = {
  fields: [
    { key: 'data_region', label: 'Data region', type: 'string', source: 'clm' },
    { key: 'contract.value', label: 'Contract value', type: 'currency', source: 'clm' },
    { key: 'contract.currency', label: 'Contract currency', type: 'string', source: 'clm' },
    { key: 'counterparty.risk_tier', label: 'Risk tier', type: 'number', source: 'clm' },
    { key: 'entity.max_liability', label: 'Max liability', type: 'number', source: 'clm' },
    {
      key: 'line_items',
      label: 'Line items',
      type: { kind: 'collection', of: { kind: 'record', fields: { region: 'string', amount: 'number' } } },
      source: 'clm',
    },
  ],
};

const scope = scopeFromCatalog(catalog);

function check(source: string) {
  const parsed = parseExpression(source);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return typeCheck(parsed.expr, scope, BUILTIN_FUNCTIONS);
}

describe('typeCheck', () => {
  it('accepts the DESIGN.md §7 condition example as boolean', () => {
    const r = check('data_region in ["EU", "EEA"] || (contract.value > 500_000 && counterparty.risk_tier >= 3)');
    expect(r).toEqual({ ok: true, type: { kind: 'boolean' } });
  });

  it('accepts min() over two numbers, typed number', () => {
    const r = check('min(contract.value * 1.5, entity.max_liability)');
    expect(r).toEqual({ ok: true, type: { kind: 'number' } });
  });

  it('accepts a filtered-then-summed collection, typed number', () => {
    const r = check('line_items.where(region == "EMEA").sum(amount)');
    expect(r).toEqual({ ok: true, type: { kind: 'number' } });
  });

  it('rejects an unknown field', () => {
    const r = check('nonexistent.field');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.message).toContain("unknown field 'nonexistent.field'");
  });

  it('rejects comparing a string field to a number literal', () => {
    const r = check('contract.value > "abc"');
    expect(r.ok).toBe(false);
  });

  it('rejects arithmetic on a string field', () => {
    const r = check('data_region * 2');
    expect(r.ok).toBe(false);
  });

  it('rejects || with a non-boolean operand', () => {
    const r = check('contract.value || true');
    expect(r.ok).toBe(false);
  });

  it('rejects .where() on a collection of non-records', () => {
    const scopeWithNumbers = scopeFromCatalog({
      fields: [{ key: 'amounts', label: 'Amounts', type: { kind: 'collection', of: 'number' }, source: 'clm' }],
    });
    const parsed = parseExpression('amounts.where(amounts > 1)');
    if (!parsed.ok) throw new Error(parsed.error.message);
    const r = typeCheck(parsed.expr, scopeWithNumbers);
    expect(r.ok).toBe(false);
  });

  it('accepts .sum() with no selector over array<number>', () => {
    const scopeWithNumbers = scopeFromCatalog({
      fields: [{ key: 'amounts', label: 'Amounts', type: { kind: 'collection', of: 'number' }, source: 'clm' }],
    });
    const parsed = parseExpression('amounts.sum()');
    if (!parsed.ok) throw new Error(parsed.error.message);
    expect(typeCheck(parsed.expr, scopeWithNumbers)).toEqual({ ok: true, type: { kind: 'number' } });
  });

  it('accepts .count() on any collection', () => {
    const r = check('line_items.count()');
    expect(r).toEqual({ ok: true, type: { kind: 'number' } });
  });

  it('rejects an unknown function', () => {
    const r = check('frobnicate(1, 2)');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.message).toContain("unknown function 'frobnicate'");
  });

  it('rejects min() called with the wrong argument count', () => {
    const r = check('min(1)');
    expect(r.ok).toBe(false);
  });

  it('accepts min() with more than two arguments (variadic)', () => {
    const r = check('min(1, 2, 3)');
    expect(r).toEqual({ ok: true, type: { kind: 'number' } });
  });

  it('rejects `in` when the right side is not an array', () => {
    const r = check('data_region in contract.value');
    expect(r.ok).toBe(false);
  });

  it('rejects mixed-type array literals', () => {
    const parsed = parseExpression('[1, "two"]');
    if (!parsed.ok) throw new Error(parsed.error.message);
    const r = typeCheck(parsed.expr, scope);
    expect(r.ok).toBe(false);
  });

  it('collects more than one error instead of stopping at the first', () => {
    const r = check('nonexistent1 + nonexistent2');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.length).toBeGreaterThanOrEqual(2);
  });
});

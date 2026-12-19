import { describe, expect, it } from 'vitest';
import type { Value } from '@agmx/ooxml-model';
import { parseExpression } from './parser.js';
import { evaluate } from './evaluate.js';

function run(source: string, values: Readonly<Record<string, Value>> = {}) {
  const parsed = parseExpression(source);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return evaluate(parsed.expr, values);
}

describe('evaluate', () => {
  it('evaluates literals', () => {
    expect(run('500_000')).toEqual({ ok: true, value: 500000 });
    expect(run('"EU"')).toEqual({ ok: true, value: 'EU' });
    expect(run('true')).toEqual({ ok: true, value: true });
  });

  it('resolves a flat dotted field key directly, not a nested object', () => {
    const r = run('contract.value', { 'contract.value': 1_250_000 });
    expect(r).toEqual({ ok: true, value: 1_250_000 });
  });

  it('evaluates the DESIGN.md §7 condition example, both ways', () => {
    const source = 'data_region in ["EU", "EEA"] || (contract.value > 500_000 && counterparty.risk_tier >= 3)';
    expect(run(source, { data_region: 'EU', 'contract.value': 0, 'counterparty.risk_tier': 0 })).toEqual({
      ok: true,
      value: true,
    });
    expect(
      run(source, { data_region: 'US', 'contract.value': 600_000, 'counterparty.risk_tier': 3 }),
    ).toEqual({ ok: true, value: true });
    expect(
      run(source, { data_region: 'US', 'contract.value': 100, 'counterparty.risk_tier': 0 }),
    ).toEqual({ ok: true, value: false });
  });

  it('evaluates min() over an expression and a field', () => {
    const r = run('min(contract.value * 1.5, entity.max_liability)', {
      'contract.value': 1000,
      'entity.max_liability': 1200,
    });
    expect(r).toEqual({ ok: true, value: 1200 });
  });

  it('evaluates a filtered-then-summed collection', () => {
    const lineItems: Value = [
      { region: 'EMEA', amount: 100 },
      { region: 'APAC', amount: 50 },
      { region: 'EMEA', amount: 25 },
    ];
    const r = run('line_items.where(region == "EMEA").sum(amount)', { line_items: lineItems });
    expect(r).toEqual({ ok: true, value: 125 });
  });

  it('evaluates fx.convert as a host-supplied named function', () => {
    const parsed = parseExpression('fx.convert(contract.value, contract.currency, "EUR")');
    if (!parsed.ok) throw new Error(parsed.error.message);
    const r = evaluate(
      parsed.expr,
      { 'contract.value': 100, 'contract.currency': 'USD' },
      { 'fx.convert': (args) => ({ ok: true, value: (args[0] as number) * 0.92 }) },
    );
    expect(r).toEqual({ ok: true, value: 92 });
  });

  it('reports division by zero as a controlled error, not a thrown exception or NaN', () => {
    const r = run('1 / x', { x: 0 });
    expect(r).toEqual({ ok: false, error: 'division by zero' });
  });

  it('reports an unbound field as a controlled error', () => {
    const r = run('contract.value', {});
    expect(r).toEqual({ ok: false, error: "no value supplied for 'contract.value'" });
  });

  it('short-circuits || without evaluating (or failing on) the right side', () => {
    const r = run('true || (1 / x > 0)', { x: 0 });
    expect(r).toEqual({ ok: true, value: true });
  });

  it('short-circuits && without evaluating (or failing on) the right side', () => {
    const r = run('false && (1 / x > 0)', { x: 0 });
    expect(r).toEqual({ ok: true, value: false });
  });

  it('reports an unknown function as a controlled error', () => {
    const r = run('frobnicate(1)');
    expect(r).toEqual({ ok: false, error: "unknown function 'frobnicate'" });
  });

  it('evaluates `in` against an array literal', () => {
    expect(run('"EU" in ["EU", "EEA"]')).toEqual({ ok: true, value: true });
    expect(run('"US" in ["EU", "EEA"]')).toEqual({ ok: true, value: false });
  });

  it('evaluates .count() on an empty collection as zero, not an error', () => {
    const r = run('items.count()', { items: [] });
    expect(r).toEqual({ ok: true, value: 0 });
  });

  it('evaluates .avg() over a selected field', () => {
    const items: Value = [{ amount: 10 }, { amount: 20 }, { amount: 30 }];
    expect(run('items.avg(amount)', { items })).toEqual({ ok: true, value: 20 });
  });

  it('never throws, even for malformed input piped straight through', () => {
    for (const source of ['1 +', '(', '.', 'a && ']) {
      const parsed = parseExpression(source);
      expect(parsed.ok).toBe(false);
    }
  });
});

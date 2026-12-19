import { describe, expect, it } from 'vitest';
import { parseExpression } from './parser.js';
import { collectFieldPaths } from './paths.js';

function paths(source: string): string[] {
  const parsed = parseExpression(source);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return collectFieldPaths(parsed.expr).map((p) => p.join('.'));
}

describe('collectFieldPaths', () => {
  it('collects a single dotted field', () => {
    expect(paths('contract.value')).toEqual(['contract.value']);
  });

  it('collects both sides of a binary expression', () => {
    expect(paths('contract.value > entity.max_liability')).toEqual(['contract.value', 'entity.max_liability']);
  });

  it('collects fields inside a function call', () => {
    expect(paths('min(contract.value * 1.5, entity.max_liability)')).toEqual([
      'contract.value',
      'entity.max_liability',
    ]);
  });

  it('collects the DESIGN.md §7 condition example', () => {
    expect(paths('data_region in ["EU", "EEA"] || (contract.value > 500_000 && counterparty.risk_tier >= 3)')).toEqual([
      'data_region',
      'contract.value',
      'counterparty.risk_tier',
    ]);
  });

  it('collects a collection method\'s target field but not its item-scoped predicate/selector', () => {
    // region/amount resolve against line_items' own record shape, not the
    // top-level catalog — they must not appear as independent requirements.
    expect(paths('line_items.where(region == "EMEA").sum(amount)')).toEqual(['line_items']);
  });

  it('collects nothing from a literal-only expression', () => {
    expect(paths('1 + 2')).toEqual([]);
    expect(paths('true')).toEqual([]);
  });

  it('collects fields inside an array literal', () => {
    expect(paths('data_region in [region.default, region.fallback]')).toEqual([
      'data_region',
      'region.default',
      'region.fallback',
    ]);
  });
});

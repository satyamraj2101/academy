import { describe, expect, it } from 'vitest';
import { parseExpression } from './parser.js';
import { print } from './print.js';
import type { Expr } from './ast.js';

function parseOk(source: string): Expr {
  const r = parseExpression(source);
  if (!r.ok) throw new Error(`expected parse success, got: ${r.error.message} at ${r.error.pos}`);
  return r.expr;
}

/** Print, then reparse, and assert the reparsed tree equals the original — the real round-trip claim. */
function roundTrips(source: string): void {
  const original = parseOk(source);
  const printed = print(original);
  const reparsed = parseOk(printed);
  expect(reparsed).toEqual(original);
}

describe('print', () => {
  it('prints literals plainly', () => {
    expect(print({ kind: 'number', value: 500000 })).toBe('500000');
    expect(print({ kind: 'string', value: 'EU' })).toBe('"EU"');
    expect(print({ kind: 'boolean', value: true })).toBe('true');
    expect(print({ kind: 'field', path: ['contract', 'value'] })).toBe('contract.value');
  });

  it('escapes backslash, quote, newline, and tab in strings — exactly what the tokenizer un-escapes', () => {
    expect(print({ kind: 'string', value: 'a"b\\c\nd\te' })).toBe('"a\\"b\\\\c\\nd\\te"');
  });

  it('prints an array', () => {
    expect(
      print({ kind: 'array', items: [{ kind: 'string', value: 'EU' }, { kind: 'string', value: 'EEA' }] }),
    ).toBe('["EU", "EEA"]');
  });

  it('prints a call and a method', () => {
    expect(
      print({ kind: 'call', path: ['fx', 'convert'], args: [{ kind: 'field', path: ['contract', 'value'] }] }),
    ).toBe('fx.convert(contract.value)');
    expect(
      print({
        kind: 'method',
        target: { kind: 'field', path: ['line_items'] },
        name: 'sum',
        args: [{ kind: 'field', path: ['amount'] }],
      }),
    ).toBe('line_items.sum(amount)');
  });

  it('omits parens for a left-nested chain of the same operator', () => {
    // (a - b) - c
    const expr: Expr = {
      kind: 'binary',
      op: '-',
      left: { kind: 'binary', op: '-', left: { kind: 'field', path: ['a'] }, right: { kind: 'field', path: ['b'] } },
      right: { kind: 'field', path: ['c'] },
    };
    expect(print(expr)).toBe('a - b - c');
  });

  it('adds parens for a right-nested chain of the same non-commutative operator', () => {
    // a - (b - c) — semantically different from a - b - c, must print differently
    const expr: Expr = {
      kind: 'binary',
      op: '-',
      left: { kind: 'field', path: ['a'] },
      right: { kind: 'binary', op: '-', left: { kind: 'field', path: ['b'] }, right: { kind: 'field', path: ['c'] } },
    };
    expect(print(expr)).toBe('a - (b - c)');
  });

  it('adds parens around a lower-precedence child inside a higher-precedence parent', () => {
    // (a + b) * c
    const expr: Expr = {
      kind: 'binary',
      op: '*',
      left: { kind: 'binary', op: '+', left: { kind: 'field', path: ['a'] }, right: { kind: 'field', path: ['b'] } },
      right: { kind: 'field', path: ['c'] },
    };
    expect(print(expr)).toBe('(a + b) * c');
  });

  it('omits parens when a higher-precedence child sits inside a lower-precedence parent', () => {
    // a + b * c, not a + (b * c) — the parens would be correct but redundant
    const expr: Expr = {
      kind: 'binary',
      op: '+',
      left: { kind: 'field', path: ['a'] },
      right: { kind: 'binary', op: '*', left: { kind: 'field', path: ['b'] }, right: { kind: 'field', path: ['c'] } },
    };
    expect(print(expr)).toBe('a + b * c');
  });

  it('parenthesizes a relational nested inside another relational, defensively', () => {
    // Not producible by parseExpression (the grammar refuses to chain relationals),
    // but a hand-built AST could still shape one — must still round-trip correctly.
    const inner: Expr = { kind: 'binary', op: '<', left: { kind: 'field', path: ['a'] }, right: { kind: 'field', path: ['b'] } };
    const expr: Expr = { kind: 'binary', op: '<', left: inner, right: { kind: 'field', path: ['c'] } };
    expect(print(expr)).toBe('(a < b) < c');
  });

  it('parenthesizes a binary expression as a unary operand', () => {
    const expr: Expr = {
      kind: 'unary',
      op: '!',
      expr: { kind: 'binary', op: '&&', left: { kind: 'boolean', value: true }, right: { kind: 'boolean', value: false } },
    };
    expect(print(expr)).toBe('!(true && false)');
  });

  it('parenthesizes a binary expression as a method target', () => {
    const expr: Expr = {
      kind: 'method',
      target: { kind: 'binary', op: '||', left: { kind: 'field', path: ['a'] }, right: { kind: 'field', path: ['b'] } },
      name: 'sum',
      args: [],
    };
    expect(print(expr)).toBe('(a || b).sum()');
  });

  it('round-trips DESIGN.md §7\'s own example expression', () => {
    roundTrips('data_region in ["EU", "EEA"] || (contract.value > 500000 && counterparty.risk_tier >= 3)');
  });

  it('round-trips arithmetic, calls, and collection methods', () => {
    roundTrips('min(contract.value * 1.5, entity.max_liability)');
    roundTrips('line_items.where(region == "EMEA").sum(amount)');
    roundTrips('fx.convert(contract.value, contract.currency, "EUR")');
  });

  it('round-trips unary negation and logical not', () => {
    roundTrips('-contract.value');
    roundTrips('!data_region in ["EU"]');
  });

  it('round-trips a plain field and a plain literal', () => {
    roundTrips('contract.value');
    roundTrips('true');
    roundTrips('"EU"');
  });
});

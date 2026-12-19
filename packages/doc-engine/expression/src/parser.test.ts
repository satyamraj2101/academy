import { describe, expect, it } from 'vitest';
import { parseExpression } from './parser.js';
import type { Expr } from './ast.js';

function parseOk(source: string): Expr {
  const r = parseExpression(source);
  if (!r.ok) throw new Error(`expected parse success, got: ${r.error.message} at ${r.error.pos}`);
  return r.expr;
}

describe('parseExpression', () => {
  it('parses a number literal, stripping underscore separators', () => {
    expect(parseOk('500_000')).toEqual({ kind: 'number', value: 500000 });
  });

  it('parses a decimal number', () => {
    expect(parseOk('1.5')).toEqual({ kind: 'number', value: 1.5 });
  });

  it('parses a string literal', () => {
    expect(parseOk('"EU"')).toEqual({ kind: 'string', value: 'EU' });
  });

  it('parses true/false as booleans, not field references', () => {
    expect(parseOk('true')).toEqual({ kind: 'boolean', value: true });
    expect(parseOk('false')).toEqual({ kind: 'boolean', value: false });
  });

  it('parses a dotted field reference', () => {
    expect(parseOk('contract.value')).toEqual({ kind: 'field', path: ['contract', 'value'] });
  });

  it('parses an array literal', () => {
    expect(parseOk('["EU", "EEA"]')).toEqual({
      kind: 'array',
      items: [
        { kind: 'string', value: 'EU' },
        { kind: 'string', value: 'EEA' },
      ],
    });
  });

  it('parses `in`', () => {
    expect(parseOk('data_region in ["EU", "EEA"]')).toEqual({
      kind: 'binary',
      op: 'in',
      left: { kind: 'field', path: ['data_region'] },
      right: { kind: 'array', items: [{ kind: 'string', value: 'EU' }, { kind: 'string', value: 'EEA' }] },
    });
  });

  it('respects operator precedence: && binds tighter than ||', () => {
    const e = parseOk('a || b && c');
    expect(e).toEqual({
      kind: 'binary',
      op: '||',
      left: { kind: 'field', path: ['a'] },
      right: {
        kind: 'binary',
        op: '&&',
        left: { kind: 'field', path: ['b'] },
        right: { kind: 'field', path: ['c'] },
      },
    });
  });

  it('respects parentheses grouping', () => {
    const e = parseOk('(a || b) && c');
    expect(e).toMatchObject({ kind: 'binary', op: '&&' });
    expect((e as { left: Expr }).left).toEqual({
      kind: 'binary',
      op: '||',
      left: { kind: 'field', path: ['a'] },
      right: { kind: 'field', path: ['b'] },
    });
  });

  it('parses the full DESIGN.md §7 condition example', () => {
    const e = parseOk('data_region in ["EU", "EEA"] || (contract.value > 500_000 && counterparty.risk_tier >= 3)');
    expect(e.kind).toBe('binary');
  });

  it('parses a bare function call', () => {
    expect(parseOk('min(a, b)')).toEqual({
      kind: 'call',
      path: ['min'],
      args: [{ kind: 'field', path: ['a'] }, { kind: 'field', path: ['b'] }],
    });
  });

  it('parses a namespaced function call as one dotted call, not field-then-method', () => {
    expect(parseOk('fx.convert(a, b, c)')).toEqual({
      kind: 'call',
      path: ['fx', 'convert'],
      args: [
        { kind: 'field', path: ['a'] },
        { kind: 'field', path: ['b'] },
        { kind: 'field', path: ['c'] },
      ],
    });
  });

  it('parses a chained collection method as field + method, not a dotted call', () => {
    const e = parseOk('line_items.where(region == "EMEA").sum(amount)');
    expect(e).toEqual({
      kind: 'method',
      name: 'sum',
      args: [{ kind: 'field', path: ['amount'] }],
      target: {
        kind: 'method',
        name: 'where',
        args: [
          {
            kind: 'binary',
            op: '==',
            left: { kind: 'field', path: ['region'] },
            right: { kind: 'string', value: 'EMEA' },
          },
        ],
        target: { kind: 'field', path: ['line_items'] },
      },
    });
  });

  it('parses arithmetic with the usual precedence', () => {
    expect(parseOk('contract.value * 1.5')).toEqual({
      kind: 'binary',
      op: '*',
      left: { kind: 'field', path: ['contract', 'value'] },
      right: { kind: 'number', value: 1.5 },
    });
  });

  it('parses unary negation and logical not', () => {
    expect(parseOk('-x')).toEqual({ kind: 'unary', op: '-', expr: { kind: 'field', path: ['x'] } });
    expect(parseOk('!x')).toEqual({ kind: 'unary', op: '!', expr: { kind: 'field', path: ['x'] } });
  });

  it('ignores a trailing line comment', () => {
    expect(parseOk('fx.convert(a, b, c)   # named function, platform-owned')).toEqual({
      kind: 'call',
      path: ['fx', 'convert'],
      args: [
        { kind: 'field', path: ['a'] },
        { kind: 'field', path: ['b'] },
        { kind: 'field', path: ['c'] },
      ],
    });
  });

  it('reports a position for an unterminated string', () => {
    const r = parseExpression('"unterminated');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.pos).toBe(0);
  });

  it('reports an error for a dangling operator', () => {
    const r = parseExpression('a &&');
    expect(r.ok).toBe(false);
  });

  it('reports an error for an unexpected trailing token', () => {
    const r = parseExpression('a b');
    expect(r.ok).toBe(false);
  });

  it('never throws on malformed input', () => {
    for (const bad of ['', '(', ')', '[', '..', '1 +', '"', '&&', 'a.', 'a..b']) {
      expect(() => parseExpression(bad)).not.toThrow();
    }
  });
});

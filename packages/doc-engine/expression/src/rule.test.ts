import { describe, expect, it } from 'vitest';
import { parseExpression } from './parser.js';
import { print } from './print.js';
import { classifyRule, ruleToExpr, type Rule } from './rule.js';
import type { Expr } from './ast.js';

function parseOk(source: string): Expr {
  const r = parseExpression(source);
  if (!r.ok) throw new Error(`expected parse success, got: ${r.error.message} at ${r.error.pos}`);
  return r.expr;
}

describe('classifyRule', () => {
  it('classifies a single comparison', () => {
    expect(classifyRule(parseOk('contract.value > 500000'))).toEqual({
      kind: 'comparison',
      field: ['contract', 'value'],
      op: '>',
      value: { kind: 'number', value: 500000 },
    });
  });

  it('classifies `in` with an array literal', () => {
    expect(classifyRule(parseOk('data_region in ["EU", "EEA"]'))).toEqual({
      kind: 'comparison',
      field: ['data_region'],
      op: 'in',
      value: { kind: 'array', items: [{ kind: 'string', value: 'EU' }, { kind: 'string', value: 'EEA' }] },
    });
  });

  it('flattens a chain of the same operator into one group, not nested pairs', () => {
    const rule = classifyRule(parseOk('a == 1 && b == 2 && c == 3'));
    expect(rule).toEqual({
      kind: 'group',
      op: '&&',
      children: [
        { kind: 'comparison', field: ['a'], op: '==', value: { kind: 'number', value: 1 } },
        { kind: 'comparison', field: ['b'], op: '==', value: { kind: 'number', value: 2 } },
        { kind: 'comparison', field: ['c'], op: '==', value: { kind: 'number', value: 3 } },
      ],
    });
  });

  it('keeps a nested different-operator group nested, per DESIGN.md §7\'s own example', () => {
    const rule = classifyRule(
      parseOk('data_region in ["EU", "EEA"] || (contract.value > 500000 && counterparty.risk_tier >= 3)'),
    );
    expect(rule).toEqual({
      kind: 'group',
      op: '||',
      children: [
        { kind: 'comparison', field: ['data_region'], op: 'in', value: { kind: 'array', items: [{ kind: 'string', value: 'EU' }, { kind: 'string', value: 'EEA' }] } },
        {
          kind: 'group',
          op: '&&',
          children: [
            { kind: 'comparison', field: ['contract', 'value'], op: '>', value: { kind: 'number', value: 500000 } },
            { kind: 'comparison', field: ['counterparty', 'risk_tier'], op: '>=', value: { kind: 'number', value: 3 } },
          ],
        },
      ],
    });
  });

  it('falls back to undefined for arithmetic', () => {
    expect(classifyRule(parseOk('contract.value * 1.5 > 100'))).toBeUndefined();
  });

  it('falls back to undefined for a field-on-the-right comparison', () => {
    expect(classifyRule(parseOk('500000 < contract.value'))).toBeUndefined();
  });

  it('falls back to undefined for a call or a collection method anywhere in the tree', () => {
    expect(classifyRule(parseOk('fx.convert(contract.value, "USD", "EUR") > 100'))).toBeUndefined();
    expect(classifyRule(parseOk('line_items.sum(amount) > 100'))).toBeUndefined();
  });

  it('falls back to undefined for a bare field or literal with no comparison at all', () => {
    expect(classifyRule(parseOk('contract.value'))).toBeUndefined();
    expect(classifyRule(parseOk('true'))).toBeUndefined();
  });

  it('falls back to undefined for a comparison mixed into a group via arithmetic on one side', () => {
    expect(classifyRule(parseOk('a == 1 && b * 2 == 4'))).toBeUndefined();
  });
});

describe('ruleToExpr', () => {
  it('is the exact inverse of classifyRule for a single comparison', () => {
    const rule: Rule = { kind: 'comparison', field: ['contract', 'value'], op: '>', value: { kind: 'number', value: 500000 } };
    expect(classifyRule(ruleToExpr(rule))).toEqual(rule);
  });

  it('is the exact inverse of classifyRule for a flattened group', () => {
    const rule: Rule = {
      kind: 'group',
      op: '&&',
      children: [
        { kind: 'comparison', field: ['a'], op: '==', value: { kind: 'number', value: 1 } },
        { kind: 'comparison', field: ['b'], op: '==', value: { kind: 'number', value: 2 } },
        { kind: 'comparison', field: ['c'], op: '==', value: { kind: 'number', value: 3 } },
      ],
    };
    expect(classifyRule(ruleToExpr(rule))).toEqual(rule);
  });

  it('is the exact inverse of classifyRule for a nested group', () => {
    const source = 'data_region in ["EU", "EEA"] || (contract.value > 500000 && counterparty.risk_tier >= 3)';
    const rule = classifyRule(parseOk(source))!;
    expect(classifyRule(ruleToExpr(rule))).toEqual(rule);
  });

  it('produces an expression that reparses correctly through print()', () => {
    const rule: Rule = {
      kind: 'group',
      op: '||',
      children: [
        { kind: 'comparison', field: ['a'], op: '==', value: { kind: 'number', value: 1 } },
        { kind: 'comparison', field: ['b'], op: '==', value: { kind: 'number', value: 2 } },
      ],
    };
    const printed = print(ruleToExpr(rule));
    expect(classifyRule(parseOk(printed))).toEqual(rule);
  });

  it('an empty && group becomes the vacuous truth, an empty || group the vacuous falsehood', () => {
    expect(ruleToExpr({ kind: 'group', op: '&&', children: [] })).toEqual({ kind: 'boolean', value: true });
    expect(ruleToExpr({ kind: 'group', op: '||', children: [] })).toEqual({ kind: 'boolean', value: false });
  });
});

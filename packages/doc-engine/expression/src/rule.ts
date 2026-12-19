/**
 * The rule builder's structured shape (`DESIGN.md` §7's rung 1): "pick a
 * field, an operator, a value, chain with AND/OR." Not a separate authoring
 * representation — `classifyRule` recognizes when an `Expr` already fits
 * this shape, and `ruleToExpr` is its exact inverse, so "edited as
 * structure" and "edited as text" stay the same underlying tree the whole
 * way through, per §7's "one representation stored, one type checker, one
 * validator."
 *
 * Deliberately narrow. A `Rule` is a tree of `&&`/`||` groups over plain
 * `field <op> literal` comparisons — no arithmetic, no calls, no collection
 * methods, no field-on-the-right comparisons. Anything richer is rung 2:
 * `classifyRule` returns `undefined` for it, and the caller falls back to
 * showing the raw expression text rather than forcing it into a shape that
 * would silently drop what it means.
 */

import type { BinaryOp, Expr } from './ast.js';

export type ComparisonOp = '==' | '!=' | '<' | '<=' | '>' | '>=' | 'in';

const COMPARISON_OPS: ReadonlySet<BinaryOp> = new Set(['==', '!=', '<', '<=', '>', '>=', 'in']);
const GROUP_OPS: ReadonlySet<BinaryOp> = new Set(['&&', '||']);

/** One builder row: a field compared against a literal value. */
export interface Comparison {
  readonly kind: 'comparison';
  readonly field: readonly string[];
  readonly op: ComparisonOp;
  /** The literal RHS a value-editor row would show — never itself a field, call, or method. */
  readonly value: Expr;
}

/** A chain of rows (or nested groups) joined by one operator — flat, not a binary tree of pairs, so `a && b && c` is one three-row group rather than two nested two-row ones. */
export interface Group {
  readonly kind: 'group';
  readonly op: '&&' | '||';
  readonly children: readonly Rule[];
}

export type Rule = Comparison | Group;

/**
 * A `Rule` comparison's value can be a scalar literal, or (for `in`) an
 * array of them — never a field reference, call, method, or nested binary/
 * unary. Those are all rung-2 shapes, and letting one through here would
 * mean the builder silently misrepresents what the expression actually
 * does the moment someone re-edits and re-saves a row.
 */
function isLiteralValue(expr: Expr): boolean {
  if (expr.kind === 'number' || expr.kind === 'string' || expr.kind === 'boolean') return true;
  if (expr.kind === 'array') return expr.items.every(isLiteralValue);
  return false;
}

/**
 * Whether `expr` fits the rule builder's shape, and if so, as what.
 * `undefined` means "falls back to text" — not an error, the documented,
 * expected outcome for anything past rung 1.
 */
export function classifyRule(expr: Expr): Rule | undefined {
  if (expr.kind !== 'binary') return undefined;

  if (GROUP_OPS.has(expr.op)) {
    const left = classifyRule(expr.left);
    const right = classifyRule(expr.right);
    if (left === undefined || right === undefined) return undefined;

    const op = expr.op as '&&' | '||';
    const children: Rule[] = [];
    for (const child of [left, right]) {
      // Flatten a same-operator child in rather than nesting it, so a long
      // chain renders as one group of rows, not a ladder of two-child ones.
      if (child.kind === 'group' && child.op === op) children.push(...child.children);
      else children.push(child);
    }
    return { kind: 'group', op, children };
  }

  if (COMPARISON_OPS.has(expr.op)) {
    if (expr.left.kind !== 'field') return undefined;
    if (!isLiteralValue(expr.right)) return undefined;
    return { kind: 'comparison', field: expr.left.path, op: expr.op as ComparisonOp, value: expr.right };
  }

  return undefined; // arithmetic (+ - * /) — rung 2 only
}

/**
 * The exact inverse of `classifyRule` in meaning, not necessarily in shape
 * — a flattened three-child group becomes a left-associative chain of
 * binary nodes, which `classifyRule` would flatten right back down to the
 * same three-child group. `classifyRule(ruleToExpr(r))` is the round-trip
 * this has to hold for every `Rule` the builder can produce.
 */
export function ruleToExpr(rule: Rule): Expr {
  if (rule.kind === 'comparison') {
    return { kind: 'binary', op: rule.op, left: { kind: 'field', path: rule.field }, right: rule.value };
  }

  if (rule.children.length === 0) {
    // An empty group has no natural expression to become — '&&' of nothing
    // is vacuously true, '||' of nothing is vacuously false. The builder UI
    // should not let an empty group reach here in practice; this is the
    // mathematically honest default rather than an arbitrary placeholder.
    return { kind: 'boolean', value: rule.op === '&&' };
  }

  let acc = ruleToExpr(rule.children[0]!);
  for (let i = 1; i < rule.children.length; i++) {
    acc = { kind: 'binary', op: rule.op, left: acc, right: ruleToExpr(rule.children[i]!) };
  }
  return acc;
}

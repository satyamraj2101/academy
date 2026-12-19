/**
 * The type checker (`DESIGN.md` §7: "typed against the field catalog... a
 * template with a broken expression must not be publishable").
 *
 * Collects every error rather than stopping at the first — an author fixing
 * one mistake at a time against a single reported error is exactly the
 * "generation-time surprise" this phase exists to move earlier.
 */

import type { BinaryOp, Expr } from './ast.js';
import { describeType, typesEqual, type ExprType, type FunctionSignatures } from './types.js';

export interface TypeError {
  readonly message: string;
}

export type TypeCheckResult =
  | { readonly ok: true; readonly type: ExprType }
  | { readonly ok: false; readonly errors: readonly TypeError[] };

const STRING: ExprType = { kind: 'string' };
const NUMBER: ExprType = { kind: 'number' };
const BOOLEAN: ExprType = { kind: 'boolean' };
const UNKNOWN: ExprType = { kind: 'unknown' };

const COMPARABLE_EQ = new Set(['string', 'number', 'boolean', 'date']);
const COMPARABLE_ORD = new Set(['number', 'date']);
/** Collection methods whose selector/predicate runs in the item's own scope. */
const ITEM_SCOPED_METHODS = new Set(['where', 'sum', 'avg', 'min', 'max']);

class Checker {
  readonly #errors: TypeError[] = [];

  constructor(private readonly functions: FunctionSignatures) {}

  #error(message: string): ExprType {
    this.#errors.push({ message });
    return UNKNOWN;
  }

  check(expr: Expr, scope: ExprType): ExprType {
    switch (expr.kind) {
      case 'number':
        return NUMBER;
      case 'string':
        return STRING;
      case 'boolean':
        return BOOLEAN;

      case 'array': {
        if (expr.items.length === 0) return { kind: 'array', of: UNKNOWN };
        const first = this.check(expr.items[0]!, scope);
        for (const item of expr.items.slice(1)) {
          const t = this.check(item, scope);
          if (!typesEqual(first, t)) {
            this.#error(`array literal mixes ${describeType(first)} and ${describeType(t)}`);
          }
        }
        return { kind: 'array', of: first };
      }

      case 'field':
        return this.#resolveField(expr.path, scope);

      case 'unary':
        return this.#checkUnary(expr.op, expr.expr, scope);

      case 'binary':
        return this.#checkBinary(expr.op, expr.left, expr.right, scope);

      case 'call':
        return this.#checkCall(expr.path, expr.args, scope);

      case 'method':
        return this.#checkMethod(expr.target, expr.name, expr.args, scope);
    }
  }

  #resolveField(path: readonly string[], scope: ExprType): ExprType {
    let node = scope;
    for (const [i, segment] of path.entries()) {
      if (node.kind !== 'record') {
        return this.#error(`'${path.slice(0, i).join('.')}' is not a record, has no field '${segment}'`);
      }
      const next = node.fields[segment];
      if (next === undefined) return this.#error(`unknown field '${path.join('.')}'`);
      node = next;
    }
    return node;
  }

  #checkUnary(op: '!' | '-', inner: Expr, scope: ExprType): ExprType {
    const t = this.check(inner, scope);
    if (op === '!') {
      if (t.kind !== 'boolean' && t.kind !== 'unknown') {
        return this.#error(`'!' needs boolean, got ${describeType(t)}`);
      }
      return BOOLEAN;
    }
    if (t.kind !== 'number' && t.kind !== 'unknown') {
      return this.#error(`unary '-' needs number, got ${describeType(t)}`);
    }
    return NUMBER;
  }

  #checkBinary(op: BinaryOp, leftExpr: Expr, rightExpr: Expr, scope: ExprType): ExprType {
    const left = this.check(leftExpr, scope);
    const right = this.check(rightExpr, scope);

    if (op === '||' || op === '&&') {
      if (left.kind !== 'boolean' && left.kind !== 'unknown') this.#error(`'${op}' needs boolean on the left, got ${describeType(left)}`);
      if (right.kind !== 'boolean' && right.kind !== 'unknown') this.#error(`'${op}' needs boolean on the right, got ${describeType(right)}`);
      return BOOLEAN;
    }

    if (op === '==' || op === '!=') {
      if (!COMPARABLE_EQ.has(left.kind) && left.kind !== 'unknown') this.#error(`'${op}' cannot compare ${describeType(left)}`);
      else if (!typesEqual(left, right)) this.#error(`'${op}' compares ${describeType(left)} against ${describeType(right)}`);
      return BOOLEAN;
    }

    if (op === '<' || op === '<=' || op === '>' || op === '>=') {
      if (!COMPARABLE_ORD.has(left.kind) && left.kind !== 'unknown') this.#error(`'${op}' needs number or date, got ${describeType(left)}`);
      else if (!typesEqual(left, right)) this.#error(`'${op}' compares ${describeType(left)} against ${describeType(right)}`);
      return BOOLEAN;
    }

    if (op === 'in') {
      if (right.kind !== 'array' && right.kind !== 'unknown') {
        this.#error(`'in' needs an array on the right, got ${describeType(right)}`);
      } else if (right.kind === 'array' && !typesEqual(left, right.of)) {
        this.#error(`'in' checks ${describeType(left)} against an array of ${describeType(right.of)}`);
      }
      return BOOLEAN;
    }

    // + - * /
    if (left.kind !== 'number' && left.kind !== 'unknown') this.#error(`'${op}' needs number on the left, got ${describeType(left)}`);
    if (right.kind !== 'number' && right.kind !== 'unknown') this.#error(`'${op}' needs number on the right, got ${describeType(right)}`);
    return NUMBER;
  }

  #checkCall(path: readonly string[], args: readonly Expr[], scope: ExprType): ExprType {
    const name = path.join('.');
    const sig = this.functions[name];
    if (sig === undefined) return this.#error(`unknown function '${name}'`);

    const argTypes = args.map((a) => this.check(a, scope));
    const minArgs = sig.params.length;
    if (argTypes.length < minArgs || (!sig.variadic && argTypes.length > minArgs)) {
      this.#error(`'${name}' takes ${minArgs}${sig.variadic ? '+' : ''} argument${minArgs === 1 ? '' : 's'}, got ${argTypes.length}`);
      return sig.returns;
    }
    argTypes.forEach((t, i) => {
      const want = sig.params[Math.min(i, sig.params.length - 1)]!;
      if (!typesEqual(want, t)) this.#error(`'${name}' argument ${i + 1}: expected ${describeType(want)}, got ${describeType(t)}`);
    });
    return sig.returns;
  }

  #checkMethod(targetExpr: Expr, name: string, args: readonly Expr[], scope: ExprType): ExprType {
    const target = this.check(targetExpr, scope);
    if (target.kind === 'unknown') return UNKNOWN;
    if (target.kind !== 'array') return this.#error(`'.${name}(...)' needs a collection, got ${describeType(target)}`);

    if (name === 'count') {
      if (args.length !== 0) this.#error(`'.count()' takes no arguments`);
      return NUMBER;
    }

    if (name === 'where') {
      if (target.of.kind !== 'record') return this.#error(`'.where(...)' needs a collection of records, got array<${describeType(target.of)}>`);
      if (args.length !== 1) return this.#error(`'.where(...)' takes exactly one predicate`);
      const predicate = this.check(args[0]!, target.of);
      if (predicate.kind !== 'boolean' && predicate.kind !== 'unknown') {
        this.#error(`'.where(...)' predicate must be boolean, got ${describeType(predicate)}`);
      }
      return target; // filtering does not change the element type
    }

    if (ITEM_SCOPED_METHODS.has(name)) {
      // sum/avg/min/max: zero args sums the elements directly (array<number>);
      // one arg selects a numeric field per item (array<record>).
      if (args.length === 0) {
        if (target.of.kind !== 'number') {
          return this.#error(`'.${name}()' with no selector needs array<number>, got array<${describeType(target.of)}>`);
        }
        return NUMBER;
      }
      if (args.length === 1) {
        if (target.of.kind !== 'record') {
          return this.#error(`'.${name}(...)' with a selector needs a collection of records, got array<${describeType(target.of)}>`);
        }
        const selected = this.check(args[0]!, target.of);
        if (selected.kind !== 'number' && selected.kind !== 'unknown') {
          this.#error(`'.${name}(...)' selector must be number, got ${describeType(selected)}`);
        }
        return NUMBER;
      }
      return this.#error(`'.${name}(...)' takes zero or one argument`);
    }

    return this.#error(`unknown collection method '.${name}(...)'`);
  }

  get errors(): readonly TypeError[] {
    return this.#errors;
  }
}

export function typeCheck(expr: Expr, scope: ExprType, functions: FunctionSignatures = {}): TypeCheckResult {
  const checker = new Checker(functions);
  const type = checker.check(expr, scope);
  return checker.errors.length === 0 ? { ok: true, type } : { ok: false, errors: checker.errors };
}

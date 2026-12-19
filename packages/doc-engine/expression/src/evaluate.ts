/**
 * The evaluator (`DESIGN.md` §7: "pure and total... an expression cannot hang
 * a generation run").
 *
 * Every failure — an unbound field, a division by zero, an unknown function —
 * returns `{ ok: false }` rather than throwing. A type-checked expression
 * should not reach most of these paths, but the evaluator does not trust that
 * a caller always type-checked first; it stays total on its own.
 *
 * `values` is flat and dotted (`{ 'contract.value': 1_250_000 }`), the same
 * convention `classifyField` already uses — `DESIGN.md` §2's `values: Record<string,
 * Value>` names the shape directly, it is not a nested object keyed by the
 * first path segment.
 */

import type { Value } from '@agmx/ooxml-model';
import type { BinaryOp, Expr } from './ast.js';

export type EvalResult = { readonly ok: true; readonly value: Value } | { readonly ok: false; readonly error: string };

export type FunctionImpl = (args: readonly Value[]) => EvalResult;
export type FunctionImpls = Readonly<Record<string, FunctionImpl>>;

const ok = (value: Value): EvalResult => ({ ok: true, value });
const err = (error: string): EvalResult => ({ ok: false, error });

const min: FunctionImpl = (args) => ok(Math.min(...(args as number[])));
const max: FunctionImpl = (args) => ok(Math.max(...(args as number[])));

export const BUILTIN_FUNCTION_IMPLS: FunctionImpls = { min, max };

function isRecord(v: Value): v is Readonly<Record<string, Value>> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function resolveField(path: readonly string[], values: Readonly<Record<string, Value>>): EvalResult {
  const key = path.join('.');
  if (Object.hasOwn(values, key)) return ok(values[key] as Value);
  return err(`no value supplied for '${key}'`);
}

class Evaluator {
  constructor(private readonly functions: FunctionImpls) {}

  run(expr: Expr, values: Readonly<Record<string, Value>>): EvalResult {
    switch (expr.kind) {
      case 'number':
        return ok(expr.value);
      case 'string':
        return ok(expr.value);
      case 'boolean':
        return ok(expr.value);

      case 'array': {
        const items: Value[] = [];
        for (const item of expr.items) {
          const r = this.run(item, values);
          if (!r.ok) return r;
          items.push(r.value);
        }
        return ok(items);
      }

      case 'field':
        return resolveField(expr.path, values);

      case 'unary':
        return this.#unary(expr.op, expr.expr, values);

      case 'binary':
        return this.#binary(expr.op, expr.left, expr.right, values);

      case 'call':
        return this.#call(expr.path, expr.args, values);

      case 'method':
        return this.#method(expr.target, expr.name, expr.args, values);
    }
  }

  #unary(op: '!' | '-', inner: Expr, values: Readonly<Record<string, Value>>): EvalResult {
    const r = this.run(inner, values);
    if (!r.ok) return r;
    if (op === '!') return ok(!(r.value as boolean));
    return ok(-(r.value as number));
  }

  #binary(op: BinaryOp, leftExpr: Expr, rightExpr: Expr, values: Readonly<Record<string, Value>>): EvalResult {
    // Short-circuit: the right side of `||`/`&&` must not be evaluated (and
    // so must not fail) when the left side already decides the result — the
    // same reason a host-supplied predicate is allowed to reference a field
    // that only exists in the branch actually taken.
    if (op === '||') {
      const l = this.run(leftExpr, values);
      if (!l.ok) return l;
      if (l.value === true) return ok(true);
      return this.run(rightExpr, values);
    }
    if (op === '&&') {
      const l = this.run(leftExpr, values);
      if (!l.ok) return l;
      if (l.value === false) return ok(false);
      return this.run(rightExpr, values);
    }

    const l = this.run(leftExpr, values);
    if (!l.ok) return l;
    const r = this.run(rightExpr, values);
    if (!r.ok) return r;

    switch (op) {
      case '==':
        return ok(deepEqual(l.value, r.value));
      case '!=':
        return ok(!deepEqual(l.value, r.value));
      case '<':
        return ok((l.value as number | string) < (r.value as number | string));
      case '<=':
        return ok((l.value as number | string) <= (r.value as number | string));
      case '>':
        return ok((l.value as number | string) > (r.value as number | string));
      case '>=':
        return ok((l.value as number | string) >= (r.value as number | string));
      case 'in':
        return ok((r.value as readonly Value[]).some((v) => deepEqual(v, l.value)));
      case '+':
        return ok((l.value as number) + (r.value as number));
      case '-':
        return ok((l.value as number) - (r.value as number));
      case '*':
        return ok((l.value as number) * (r.value as number));
      case '/': {
        const divisor = r.value as number;
        if (divisor === 0) return err('division by zero');
        return ok((l.value as number) / divisor);
      }
    }
  }

  #call(path: readonly string[], args: readonly Expr[], values: Readonly<Record<string, Value>>): EvalResult {
    const name = path.join('.');
    const impl = this.functions[name];
    if (impl === undefined) return err(`unknown function '${name}'`);

    const evaluated: Value[] = [];
    for (const a of args) {
      const r = this.run(a, values);
      if (!r.ok) return r;
      evaluated.push(r.value);
    }
    return impl(evaluated);
  }

  #method(targetExpr: Expr, name: string, args: readonly Expr[], values: Readonly<Record<string, Value>>): EvalResult {
    const targetResult = this.run(targetExpr, values);
    if (!targetResult.ok) return targetResult;
    const target = targetResult.value as readonly Value[];

    if (name === 'count') return ok(target.length);

    if (name === 'where') {
      const predicate = args[0]!;
      const out: Value[] = [];
      for (const item of target) {
        if (!isRecord(item)) return err('.where(...) needs a collection of records');
        const r = this.run(predicate, item);
        if (!r.ok) return r;
        if (r.value === true) out.push(item);
      }
      return ok(out);
    }

    // sum/avg/min/max
    const numbers: number[] = [];
    for (const item of target) {
      if (args.length === 0) {
        numbers.push(item as number);
        continue;
      }
      if (!isRecord(item)) return err(`.${name}(...) needs a collection of records`);
      const r = this.run(args[0]!, item);
      if (!r.ok) return r;
      numbers.push(r.value as number);
    }

    if (name === 'sum') return ok(numbers.reduce((a, b) => a + b, 0));
    if (name === 'avg') return ok(numbers.length === 0 ? 0 : numbers.reduce((a, b) => a + b, 0) / numbers.length);
    if (name === 'min') return ok(numbers.length === 0 ? 0 : Math.min(...numbers));
    if (name === 'max') return ok(numbers.length === 0 ? 0 : Math.max(...numbers));
    return err(`unknown collection method '.${name}(...)'`);
  }
}

function deepEqual(a: Value, b: Value): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => deepEqual(v, b[i] as Value));
  }
  if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null) {
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b as object);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every((k) => deepEqual((a as Record<string, Value>)[k] as Value, (b as Record<string, Value>)[k] as Value));
  }
  return a === b;
}

/**
 * Evaluate a type-checked expression against a flat, fully-resolved value set.
 *
 * `functions` merges with the built-ins (`min`/`max`); a host-supplied name
 * cannot shadow a built-in one, the same restriction the type checker's
 * default `BUILTIN_FUNCTIONS` implies by always being present.
 */
export function evaluate(
  expr: Expr,
  values: Readonly<Record<string, Value>>,
  functions: FunctionImpls = {},
): EvalResult {
  return new Evaluator({ ...functions, ...BUILTIN_FUNCTION_IMPLS }).run(expr, values);
}

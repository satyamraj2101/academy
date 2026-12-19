/**
 * Every top-level field path an expression references — what `@agmx/resolution`'s
 * `DataManifest` walker needs to find out what a condition or computed value
 * actually requires, without re-parsing the expression itself.
 *
 * A `method` node's `args` are deliberately *not* descended into: `region` and
 * `amount` in `line_items.where(region == "EMEA").sum(amount)` resolve
 * against the collection item's own record scope (`typecheck.ts`), not the
 * top-level catalog — they are not independent requirements, they are
 * already implied by `line_items`'s own declared record type. Only the
 * `target` (the collection field itself) is a real top-level requirement.
 */

import type { Expr } from './ast.js';

export function collectFieldPaths(expr: Expr, into: (readonly string[])[] = []): (readonly string[])[] {
  switch (expr.kind) {
    case 'number':
    case 'string':
    case 'boolean':
      break;
    case 'array':
      for (const item of expr.items) collectFieldPaths(item, into);
      break;
    case 'field':
      into.push(expr.path);
      break;
    case 'unary':
      collectFieldPaths(expr.expr, into);
      break;
    case 'binary':
      collectFieldPaths(expr.left, into);
      collectFieldPaths(expr.right, into);
      break;
    case 'call':
      for (const a of expr.args) collectFieldPaths(a, into);
      break;
    case 'method':
      collectFieldPaths(expr.target, into);
      break;
  }
  return into;
}

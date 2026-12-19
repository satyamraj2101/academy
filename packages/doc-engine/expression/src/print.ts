/**
 * The inverse of `parser.ts`: `Expr` back to source text.
 *
 * Exists for the rule builder (`DESIGN.md` §7, `PROJECT-PLAN.md` Phase B
 * item 5) — "the builder is a structured editor over an expression tree...
 * one representation stored." A host-facing `HostContext.conditions` is
 * still text (`@agmx/embed`'s `HostContext`), so a structured edit has to
 * come back out as text at that boundary; this is what does it. General on
 * purpose, not scoped to the builder's rung-1 subset — `rule.ts`'s
 * `classifyRule` is what decides whether an expression fits the builder at
 * all, this just prints whatever `Expr` it is given.
 *
 * Parenthesizes exactly where precedence requires it, mirroring parser.ts's
 * table (lowest first): `||` < `&&` < `==`/`!=` < relational/`in` < `+`/`-`
 * < `*`/`/` < unary < postfix/primary. Round-trips through `parseExpression`
 * to the same *value* — not necessarily the same text (`500_000` prints back
 * as `500000`, and a manually-built AST need never have had a canonical
 * source form to begin with).
 */

import type { BinaryOp, Expr } from './ast.js';

const BINARY_PRECEDENCE: Record<BinaryOp, number> = {
  '||': 1,
  '&&': 2,
  '==': 3,
  '!=': 3,
  '<': 4,
  '<=': 4,
  '>': 4,
  '>=': 4,
  in: 4,
  '+': 5,
  '-': 5,
  '*': 6,
  '/': 6,
};

/**
 * `<`/`<=`/`>`/`>=`/`in` — `parser.ts`'s `#relational` binds once (`if`, not
 * `while`); unlike `==`/`!=`, which chain left-associatively via `#equality`'s
 * `while`, the grammar cannot parse `a < b < c` at all. A same-tier relational
 * on *either* side therefore always needs parens, not just on the right the
 * way an ordinary left-associative operator would.
 */
const NON_ASSOCIATIVE: ReadonlySet<BinaryOp> = new Set(['<', '<=', '>', '>=', 'in']);

const UNARY_PRECEDENCE = 7;
/** Number literals, strings, booleans, arrays, fields, calls, methods — never need parens as themselves. */
const PRIMARY_PRECEDENCE = 8;

function ownPrecedence(expr: Expr): number {
  if (expr.kind === 'binary') return BINARY_PRECEDENCE[expr.op];
  if (expr.kind === 'unary') return UNARY_PRECEDENCE;
  return PRIMARY_PRECEDENCE;
}

/**
 * Escapes exactly what `parser.ts`'s tokenizer un-escapes (`\n`, `\t`,
 * `\"`, `\\` — anything else after a backslash there just becomes that
 * character literally, so nothing else needs escaping to round-trip).
 */
function printString(value: string): string {
  let out = '"';
  for (const ch of value) {
    if (ch === '\\') out += '\\\\';
    else if (ch === '"') out += '\\"';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\t') out += '\\t';
    else out += ch;
  }
  return `${out}"`;
}

function printBody(expr: Expr): string {
  switch (expr.kind) {
    case 'number':
      return String(expr.value);
    case 'string':
      return printString(expr.value);
    case 'boolean':
      return expr.value ? 'true' : 'false';
    case 'array':
      return `[${expr.items.map((i) => printAt(i, 0)).join(', ')}]`;
    case 'field':
      return expr.path.join('.');
    case 'call':
      return `${expr.path.join('.')}(${expr.args.map((a) => printAt(a, 0)).join(', ')})`;
    case 'method':
      return `${printAt(expr.target, PRIMARY_PRECEDENCE)}.${expr.name}(${expr.args
        .map((a) => printAt(a, 0))
        .join(', ')})`;
    case 'unary':
      return `${expr.op}${printAt(expr.expr, UNARY_PRECEDENCE)}`;
    case 'binary': {
      const prec = BINARY_PRECEDENCE[expr.op];
      // Left-associative operators: the left child needs only the same
      // precedence to print bare (it nests naturally — `a - b - c` is
      // `(a-b)-c`, and the inner `a - b` prints bare at minPrec 5); the
      // right child needs strictly higher, or `a - (b - c)` would print
      // indistinguishably from `a - b - c`. Non-associative relationals
      // require strictly higher on *both* sides — see `NON_ASSOCIATIVE`.
      const leftMin = NON_ASSOCIATIVE.has(expr.op) ? prec + 1 : prec;
      return `${printAt(expr.left, leftMin)} ${expr.op} ${printAt(expr.right, prec + 1)}`;
    }
  }
}

function printAt(expr: Expr, minPrec: number): string {
  const body = printBody(expr);
  return ownPrecedence(expr) < minPrec ? `(${body})` : body;
}

export function print(expr: Expr): string {
  return printAt(expr, 0);
}

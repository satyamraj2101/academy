/**
 * The expression AST (`DESIGN.md` §7).
 *
 * One shape for both rungs of the ladder — "the builder is a structured editor
 * over an expression tree" — so this is the single representation a rule
 * builder would eventually render as rows, not a second thing to keep in sync
 * with the text form. Nothing here executes or type-checks; see `evaluate.ts`
 * and `typecheck.ts`.
 */

export type BinaryOp =
  | '||'
  | '&&'
  | '=='
  | '!='
  | '<'
  | '<='
  | '>'
  | '>='
  | '+'
  | '-'
  | '*'
  | '/'
  | 'in';

export type UnaryOp = '!' | '-';

export type Expr =
  | { readonly kind: 'number'; readonly value: number }
  | { readonly kind: 'string'; readonly value: string }
  | { readonly kind: 'boolean'; readonly value: boolean }
  | { readonly kind: 'array'; readonly items: readonly Expr[] }
  /**
   * A field reference, dotted (`contract.value` → `['contract', 'value']`).
   * Also a bare name inside a collection method's predicate/selector
   * (`region` in `.where(region == "EMEA")`) — those resolve against the
   * collection item's own record scope, not the top-level catalog; see
   * `typecheck.ts`'s handling of `method`.
   */
  | { readonly kind: 'field'; readonly path: readonly string[] }
  /**
   * A named-function call (`min(a, b)`, `fx.convert(a, b, c)` — `DESIGN.md`
   * §7's third rung, "written once by the platform team"). `path` is the
   * dotted function name; this expression never defines what it does, only
   * that it is called.
   */
  | { readonly kind: 'call'; readonly path: readonly string[]; readonly args: readonly Expr[] }
  /**
   * A collection method (`line_items.where(...)`, `.sum(...)`), distinct from
   * `call` because it has a receiver (`target`) rather than being invoked by
   * name against the top-level scope, and because its argument(s) evaluate in
   * the collection item's scope, not the caller's.
   */
  | { readonly kind: 'method'; readonly target: Expr; readonly name: string; readonly args: readonly Expr[] }
  | { readonly kind: 'unary'; readonly op: UnaryOp; readonly expr: Expr }
  | { readonly kind: 'binary'; readonly op: BinaryOp; readonly left: Expr; readonly right: Expr };

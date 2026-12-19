/**
 * Parser for the expression language (`DESIGN.md` §7).
 *
 * Grammar, lowest precedence first:
 *
 *   expr       := or
 *   or         := and ('||' and)*
 *   and        := equality ('&&' equality)*
 *   equality   := relational (('==' | '!=') relational)*
 *   relational := additive (('<' | '<=' | '>' | '>=' | 'in') additive)?
 *   additive   := multiplicative (('+' | '-') multiplicative)*
 *   multiplicative := unary (('*' | '/') unary)*
 *   unary      := ('!' | '-') unary | postfix
 *   postfix    := primary ( '.' identifier '(' args ')' )*
 *   primary    := number | string | 'true' | 'false' | '(' expr ')' | '[' args ']' | path ('(' args ')')?
 *   path       := identifier ('.' identifier)*
 *
 * `relational` binds its comparison/`in` operator once, not left-associatively
 * — `a < b < c` is not "chain of comparisons" in any language that got this
 * right, and silently accepting it here would parse to `(a < b) < c`, a
 * boolean compared to a value, which the type checker would then have to
 * explain is nonsense. Refusing it at the grammar is clearer than refusing it
 * after the fact.
 */

import type { BinaryOp, Expr } from './ast.js';

/**
 * Collection method names, reserved so `path()` knows where a dotted *field*
 * path ends and a chained *method* call begins.
 *
 * The grammar cannot tell `fx.convert(a, b)` (a namespaced function call —
 * the whole dotted name is one function) from `line_items.where(pred)` (a
 * field, `line_items`, with a method chained onto it) by shape alone — both
 * are `ident '.' ident '('`. Reserving these six names resolves it: a dot
 * immediately before one of them ends the path there rather than absorbing
 * it, so `#postfix` picks it up as a method instead.
 *
 * The narrow cost: a real field cannot be *named* one of these six as its
 * final path segment (`payment.min` is not parseable as a plain field) —
 * acceptable for a first version given how small and well-known the set is.
 */
const RESERVED_METHOD_NAMES = new Set(['where', 'sum', 'avg', 'min', 'max', 'count']);

export interface ParseError {
  readonly message: string;
  /** Character offset into the source, for pointing an author at the mistake. */
  readonly pos: number;
}

export type ParseResult = { readonly ok: true; readonly expr: Expr } | { readonly ok: false; readonly error: ParseError };

type TokenKind = 'number' | 'string' | 'ident' | 'punct' | 'eof';

interface Token {
  readonly kind: TokenKind;
  readonly text: string;
  readonly pos: number;
}

const PUNCT_2 = ['||', '&&', '==', '!=', '<=', '>='] as const;
const PUNCT_1 = ['(', ')', '[', ']', ',', '.', '<', '>', '+', '-', '*', '/', '!'] as const;

function tokenize(source: string): Token[] | ParseError {
  const tokens: Token[] = [];
  let i = 0;
  const n = source.length;

  while (i < n) {
    const c = source[i]!;

    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i++;
      continue;
    }
    if (c === '#') {
      while (i < n && source[i] !== '\n') i++;
      continue;
    }

    if (c >= '0' && c <= '9') {
      const start = i;
      while (i < n && (/[0-9_]/.test(source[i]!))) i++;
      if (source[i] === '.' && /[0-9]/.test(source[i + 1] ?? '')) {
        i++;
        while (i < n && /[0-9_]/.test(source[i]!)) i++;
      }
      tokens.push({ kind: 'number', text: source.slice(start, i), pos: start });
      continue;
    }

    if (c === '"') {
      const start = i;
      i++;
      let value = '';
      while (i < n && source[i] !== '"') {
        if (source[i] === '\\' && i + 1 < n) {
          const esc = source[i + 1];
          value += esc === 'n' ? '\n' : esc === 't' ? '\t' : esc;
          i += 2;
        } else {
          value += source[i];
          i++;
        }
      }
      if (i >= n) return { message: 'unterminated string literal', pos: start };
      i++; // closing quote
      tokens.push({ kind: 'string', text: value, pos: start });
      continue;
    }

    if (/[A-Za-z_]/.test(c)) {
      const start = i;
      while (i < n && /[A-Za-z0-9_]/.test(source[i]!)) i++;
      tokens.push({ kind: 'ident', text: source.slice(start, i), pos: start });
      continue;
    }

    const two = source.slice(i, i + 2);
    if ((PUNCT_2 as readonly string[]).includes(two)) {
      tokens.push({ kind: 'punct', text: two, pos: i });
      i += 2;
      continue;
    }
    if ((PUNCT_1 as readonly string[]).includes(c)) {
      tokens.push({ kind: 'punct', text: c, pos: i });
      i++;
      continue;
    }

    return { message: `unexpected character '${c}'`, pos: i };
  }

  tokens.push({ kind: 'eof', text: '', pos: n });
  return tokens;
}

class ParseFailure extends Error {
  constructor(readonly detail: ParseError) {
    super(detail.message);
  }
}

class Parser {
  #tokens: readonly Token[];
  #i = 0;

  constructor(tokens: readonly Token[]) {
    this.#tokens = tokens;
  }

  #peek(): Token {
    return this.#tokens[this.#i]!;
  }

  #next(): Token {
    const t = this.#tokens[this.#i]!;
    if (t.kind !== 'eof') this.#i++;
    return t;
  }

  #fail(message: string, pos = this.#peek().pos): never {
    throw new ParseFailure({ message, pos });
  }

  #isPunct(text: string): boolean {
    const t = this.#peek();
    return t.kind === 'punct' && t.text === text;
  }

  #eatPunct(text: string): void {
    if (!this.#isPunct(text)) this.#fail(`expected '${text}'`);
    this.#next();
  }

  parseProgram(): Expr {
    const e = this.#or();
    if (this.#peek().kind !== 'eof') this.#fail(`unexpected token '${this.#peek().text}'`);
    return e;
  }

  #or(): Expr {
    let left = this.#and();
    while (this.#isPunct('||')) {
      this.#next();
      left = { kind: 'binary', op: '||', left, right: this.#and() };
    }
    return left;
  }

  #and(): Expr {
    let left = this.#equality();
    while (this.#isPunct('&&')) {
      this.#next();
      left = { kind: 'binary', op: '&&', left, right: this.#equality() };
    }
    return left;
  }

  #equality(): Expr {
    let left = this.#relational();
    while (this.#isPunct('==') || this.#isPunct('!=')) {
      const op = this.#next().text as BinaryOp;
      left = { kind: 'binary', op, left, right: this.#relational() };
    }
    return left;
  }

  #relational(): Expr {
    const left = this.#additive();
    const t = this.#peek();
    if (t.kind === 'punct' && (t.text === '<' || t.text === '<=' || t.text === '>' || t.text === '>=')) {
      const op = this.#next().text as BinaryOp;
      return { kind: 'binary', op, left, right: this.#additive() };
    }
    if (t.kind === 'ident' && t.text === 'in') {
      this.#next();
      return { kind: 'binary', op: 'in', left, right: this.#additive() };
    }
    return left;
  }

  #additive(): Expr {
    let left = this.#multiplicative();
    while (this.#isPunct('+') || this.#isPunct('-')) {
      const op = this.#next().text as BinaryOp;
      left = { kind: 'binary', op, left, right: this.#multiplicative() };
    }
    return left;
  }

  #multiplicative(): Expr {
    let left = this.#unary();
    while (this.#isPunct('*') || this.#isPunct('/')) {
      const op = this.#next().text as BinaryOp;
      left = { kind: 'binary', op, left, right: this.#unary() };
    }
    return left;
  }

  #unary(): Expr {
    if (this.#isPunct('!') || this.#isPunct('-')) {
      const op = this.#next().text as '!' | '-';
      return { kind: 'unary', op, expr: this.#unary() };
    }
    return this.#postfix();
  }

  #postfix(): Expr {
    let expr = this.#primary();
    while (this.#isPunct('.')) {
      this.#next();
      const name = this.#expectIdent();
      this.#eatPunct('(');
      const args = this.#args();
      this.#eatPunct(')');
      expr = { kind: 'method', target: expr, name, args };
    }
    return expr;
  }

  #primary(): Expr {
    const t = this.#peek();

    if (t.kind === 'number') {
      this.#next();
      return { kind: 'number', value: Number(t.text.replace(/_/g, '')) };
    }
    if (t.kind === 'string') {
      this.#next();
      return { kind: 'string', value: t.text };
    }
    if (this.#isPunct('(')) {
      this.#next();
      const e = this.#or();
      this.#eatPunct(')');
      return e;
    }
    if (this.#isPunct('[')) {
      this.#next();
      const items = this.#args();
      this.#eatPunct(']');
      return { kind: 'array', items };
    }
    if (t.kind === 'ident') {
      if (t.text === 'true' || t.text === 'false') {
        this.#next();
        return { kind: 'boolean', value: t.text === 'true' };
      }
      const path = this.#path();
      if (this.#isPunct('(')) {
        this.#next();
        const args = this.#args();
        this.#eatPunct(')');
        return { kind: 'call', path, args };
      }
      return { kind: 'field', path };
    }

    this.#fail(t.kind === 'eof' ? 'unexpected end of expression' : `unexpected token '${t.text}'`);
  }

  #path(): readonly string[] {
    const parts = [this.#expectIdent()];
    while (this.#isPunct('.')) {
      const after = this.#tokens[this.#i + 1];
      if (after?.kind !== 'ident' || RESERVED_METHOD_NAMES.has(after.text)) break;
      this.#next();
      parts.push(this.#expectIdent());
    }
    return parts;
  }

  #expectIdent(): string {
    const t = this.#peek();
    if (t.kind !== 'ident') this.#fail('expected an identifier');
    this.#next();
    return t.text;
  }

  #args(): readonly Expr[] {
    const args: Expr[] = [];
    if (this.#isPunct(')') || this.#isPunct(']')) return args;
    args.push(this.#or());
    while (this.#isPunct(',')) {
      this.#next();
      args.push(this.#or());
    }
    return args;
  }
}

/**
 * Parse one expression. Never throws — a malformed expression is an
 * authoring-time error to report, not an exception to propagate, the same
 * "pure and total" standard the evaluator holds itself to.
 */
export function parseExpression(source: string): ParseResult {
  const tokens = tokenize(source);
  if (!Array.isArray(tokens)) return { ok: false, error: tokens };

  try {
    const expr = new Parser(tokens).parseProgram();
    return { ok: true, expr };
  } catch (e) {
    if (e instanceof ParseFailure) return { ok: false, error: e.detail };
    throw e;
  }
}

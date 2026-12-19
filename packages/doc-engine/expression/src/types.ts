/**
 * Types for the expression language, and building a scope from a `FieldCatalog`.
 *
 * A separate, smaller type system from `@agmx/ooxml-model`'s `FieldType` —
 * that one describes what a *field* can be; this one is what an *expression*
 * evaluates to, which needs an explicit `array`/`record` shape to type-check
 * `line_items.where(region == "EMEA").sum(amount)` (`DESIGN.md` §7) at all.
 * `exprTypeOf` is the one place they meet.
 */

import type { FieldCatalog, FieldType } from '@agmx/ooxml-model';

export type ExprType =
  | { readonly kind: 'string' }
  | { readonly kind: 'number' }
  | { readonly kind: 'boolean' }
  | { readonly kind: 'date' }
  | { readonly kind: 'array'; readonly of: ExprType }
  | { readonly kind: 'record'; readonly fields: Readonly<Record<string, ExprType>> }
  /**
   * An empty array literal (`[]`) has no element to infer from — legal, and
   * assignable to any array type it meets, rather than a type error over
   * nothing.
   */
  | { readonly kind: 'unknown' };

/** `enum`/`currency` behave as `string`/`number` for typing purposes — see `FieldDef`'s own comment on why they are separate labels at all (display, not arithmetic). */
export function exprTypeOf(t: FieldType): ExprType {
  if (typeof t === 'string') {
    switch (t) {
      case 'string':
      case 'enum':
        return { kind: 'string' };
      case 'number':
      case 'currency':
        return { kind: 'number' };
      case 'boolean':
        return { kind: 'boolean' };
      case 'date':
        return { kind: 'date' };
    }
  }
  if (t.kind === 'collection') return { kind: 'array', of: exprTypeOf(t.of) };
  const fields: Record<string, ExprType> = {};
  for (const [k, v] of Object.entries(t.fields)) fields[k] = exprTypeOf(v);
  return { kind: 'record', fields };
}

export function typesEqual(a: ExprType, b: ExprType): boolean {
  if (a.kind === 'unknown' || b.kind === 'unknown') return true;
  if (a.kind !== b.kind) return false;
  if (a.kind === 'array' && b.kind === 'array') return typesEqual(a.of, b.of);
  if (a.kind === 'record' && b.kind === 'record') {
    const aKeys = Object.keys(a.fields);
    const bKeys = Object.keys(b.fields);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every((k) => {
      const bv = b.fields[k];
      return bv !== undefined && typesEqual(a.fields[k]!, bv);
    });
  }
  return true;
}

export function describeType(t: ExprType): string {
  switch (t.kind) {
    case 'array':
      return `array<${describeType(t.of)}>`;
    case 'record':
      return `record{${Object.keys(t.fields).join(', ')}}`;
    default:
      return t.kind;
  }
}

/**
 * Build the root scope a top-level field reference resolves against, nesting
 * dotted keys (`sf.Account.BillingCountry`) into a `record` tree so
 * `contract.value` type-checks by walking `contract` then `value`, not by
 * matching the whole dotted string against a flat table.
 */
export function scopeFromCatalog(catalog: FieldCatalog): ExprType {
  const root: Record<string, ExprType> = {};

  for (const def of catalog.fields) {
    const segments = def.key.split('.');
    let node = root;
    for (let i = 0; i < segments.length - 1; i++) {
      const seg = segments[i]!;
      const existing = node[seg];
      if (existing !== undefined && existing.kind === 'record') {
        node = existing.fields as Record<string, ExprType>;
        continue;
      }
      const fresh: Record<string, ExprType> = {};
      node[seg] = { kind: 'record', fields: fresh };
      node = fresh;
    }
    node[segments[segments.length - 1]!] = exprTypeOf(def.type);
  }

  return { kind: 'record', fields: root };
}

/** A named function's signature, for type-checking a `call` node against it. */
export interface FunctionSignature {
  readonly params: readonly ExprType[];
  readonly returns: ExprType;
  /** True when extra args beyond `params` are allowed, all matching the last declared param — `min`/`max`'s "two or more" shape. */
  readonly variadic?: boolean;
}

export type FunctionSignatures = Readonly<Record<string, FunctionSignature>>;

const NUMBER: ExprType = { kind: 'number' };

/** `min`/`max` — always available, the way `DESIGN.md` §7's own example uses them without declaring them anywhere. */
export const BUILTIN_FUNCTIONS: FunctionSignatures = {
  min: { params: [NUMBER, NUMBER], returns: NUMBER, variadic: true },
  max: { params: [NUMBER, NUMBER], returns: NUMBER, variadic: true },
};

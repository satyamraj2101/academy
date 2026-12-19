/**
 * Template fields as five-state objects (`DESIGN.md` §4), not raw merge codes.
 *
 * The carrier is a tagged content control: `sdtPr.tag` is the field's `key`,
 * matched against a host-supplied `FieldCatalog` (`DESIGN.md` §2) — the engine
 * never invents a field, it only classifies controls the template already has
 * against a vocabulary the host owns. A control with no `tag` is not a field at
 * all, just an ordinary content control; that is a deliberate `undefined`, not
 * a sixth state, so callers cannot render a chip for something that was never
 * meant to be one.
 *
 * The five states, precedence in the order checked:
 *
 *   unbound  → tag has no matching FieldDef in the catalog
 *   resolved → the catalog has it, and `values` supplies a value for the key
 *   external → `source` is anything other than `'clm'`
 *   readOnly → `source: 'clm'` and the def's `readOnly` flag is set
 *   bound    → `source: 'clm'`, editable, no value supplied yet
 *
 * `readOnly` and `external` look like two states in `DESIGN.md`'s table, but
 * they are really two different axes — *where the value comes from* versus
 * *whether this session may edit it* — and an externally-sourced field is
 * definitionally not something the engine can write back to. Making `readOnly`
 * a property only `source: 'clm'` can carry (see `FieldDef`) turns that into a
 * type-level fact: a `FieldDef` claiming both is not a value that can be
 * constructed, so `classifyField` never has to adjudicate a conflict that
 * should not exist.
 */

import type { ContentControlBlock, ContentControlInline } from './ast.js';

/**
 * A value a resolved field can hold. Dates travel as ISO-8601 strings, the
 * same convention `Revision.date` uses elsewhere in this package. The record
 * variant is what a collection *item* is shaped like — `line_items.where(region
 * == "EMEA")` (`DESIGN.md` §7) needs a value with named fields of its own, not
 * just a scalar, the moment a collection holds more than one column.
 */
export type Value = string | number | boolean | null | readonly Value[] | ValueRecord;

/**
 * Split out as an interface, not inlined as `Readonly<Record<string, Value>>`
 * in `Value`'s own union — TypeScript resolves a type alias eagerly and
 * rejects a `Record<string, Self>` cycle with no indirection in between; an
 * interface is resolved lazily and breaks the cycle the same way a recursive
 * linked-list type needs `interface Node { next: Node | null }` rather than
 * a bare type alias.
 */
export interface ValueRecord extends Readonly<Record<string, Value>> {}

export type FieldType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'date'
  | 'enum'
  | 'currency'
  | { readonly kind: 'collection'; readonly of: FieldType }
  | { readonly kind: 'record'; readonly fields: Readonly<Record<string, FieldType>> };

interface FieldDefBase {
  /** Matches a content control's `sdtPr.tag`. */
  readonly key: string;
  /** Human-readable, shown in the rule builder and on the field's chip. */
  readonly label: string;
  readonly type: FieldType;
  readonly allowedValues?: readonly string[];
}

/**
 * One field the template may reference, typed, with its source and (for
 * `clm`-sourced fields only) whether this session may edit it.
 *
 * Split as a union on `source` rather than a single interface with an
 * optional `readOnly: boolean` so that "external and read-only" is not a
 * shape `classifyField` has to handle — it is not a shape that type-checks.
 */
export type FieldDef =
  | (FieldDefBase & { readonly source: 'clm'; readonly readOnly?: boolean })
  | (FieldDefBase & { readonly source: `integration:${string}` });

export interface FieldCatalog {
  readonly fields: readonly FieldDef[];
}

export type ClmFieldDef = Extract<FieldDef, { source: 'clm' }>;
export type ExternalFieldDef = Extract<FieldDef, { source: `integration:${string}` }>;

export type FieldState =
  | { readonly kind: 'unbound'; readonly key: string }
  | { readonly kind: 'resolved'; readonly def: FieldDef; readonly value: Value }
  | { readonly kind: 'external'; readonly def: ExternalFieldDef }
  | { readonly kind: 'readOnly'; readonly def: ClmFieldDef }
  | { readonly kind: 'bound'; readonly def: ClmFieldDef };

const fieldKeyOf = (control: ContentControlInline | ContentControlBlock): string | undefined =>
  control.sdtPr?.tag;

/**
 * Classify a content control as a template field, or `undefined` if its tag
 * does not identify one at all (an ordinary, non-field content control).
 *
 * `values` is the host's flat, fully-resolved value set (`DESIGN.md` §2) — the
 * engine performs no inheritance or overlay resolution of its own, it only
 * looks the key up.
 */
export function classifyField(
  control: ContentControlInline | ContentControlBlock,
  catalog: FieldCatalog,
  values?: Readonly<Record<string, Value>>,
): FieldState | undefined {
  const key = fieldKeyOf(control);
  if (key === undefined) return undefined;

  const def = catalog.fields.find((f) => f.key === key);
  if (def === undefined) return { kind: 'unbound', key };

  if (values !== undefined && Object.hasOwn(values, key)) {
    return { kind: 'resolved', def, value: values[key] as Value };
  }

  if (def.source !== 'clm') return { kind: 'external', def };
  if (def.readOnly === true) return { kind: 'readOnly', def };
  return { kind: 'bound', def };
}

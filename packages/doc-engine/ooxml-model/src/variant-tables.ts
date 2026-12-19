/**
 * Variant tables — the jurisdiction-lookup primitive, distinct from a
 * condition (`DESIGN.md` §6).
 *
 * *"Non-compete is 12 months, except 0 in California and 6 in the EU"* is not
 * a condition — nothing is included-or-excluded, one of several clause
 * variants is picked by a most-specific match against a field, and a fallback
 * row is always present and always visible. Conflating this with §5's
 * conditional region is exactly what "makes templates feel hectic" (§6's own
 * words), so it gets its own tag convention rather than reusing `cond.`.
 *
 * The carrier is the same block-level content control machinery §5 already
 * uses (`ContentControlBlock`, `HANDOFF.md` §7.53) — a variant table is a
 * `variant.<field>`-tagged control whose direct children are themselves
 * `case.<matchValue>`-tagged controls, one of them `case.default`, the
 * fallback.
 *
 * **No resolution logic here.** Same as `conditional-regions.ts`: this module
 * answers "is this a variant table, what are its cases, does it have a
 * fallback" — placement, rendering and persistence, per `PROJECT-PLAN.md`'s
 * Phase B item 3. Picking the most-specific match is the rule/lookup engine,
 * later and unstarted.
 */

import type { BlockNode, ContentControlBlock } from './ast.js';

export const VARIANT_TABLE_TAG_PREFIX = 'variant.';
export const VARIANT_CASE_TAG_PREFIX = 'case.';
/** The match value that means "fallback" — `case.default`, never absent from a well-formed table. */
export const VARIANT_CASE_DEFAULT_KEY = 'default';

export interface VariantCase {
  readonly tag: string;
  /** The value this case matches — a jurisdiction code, typically. */
  readonly matchValue: string;
  /** True for `case.default` — the row that is always present and always visible. */
  readonly isFallback: boolean;
  /** `sdtPr.alias`, falling back to the match value itself when unauthored. */
  readonly label: string;
  readonly region: ContentControlBlock;
}

export interface VariantTable {
  readonly tag: string;
  /** The field this table is keyed on — the tag's own suffix, e.g. `jurisdiction`. */
  readonly fieldKey: string;
  readonly label: string;
  readonly cases: readonly VariantCase[];
  /** False means the table is malformed — DESIGN.md's invariant does not hold yet. */
  readonly hasFallback: boolean;
}

/** Classify a block-level content control as one case of a variant table, or `undefined`. */
export function classifyVariantCase(control: ContentControlBlock): VariantCase | undefined {
  const tag = control.sdtPr?.tag;
  if (tag === undefined || !tag.startsWith(VARIANT_CASE_TAG_PREFIX)) return undefined;

  const matchValue = tag.slice(VARIANT_CASE_TAG_PREFIX.length);
  return {
    tag,
    matchValue,
    isFallback: matchValue === VARIANT_CASE_DEFAULT_KEY,
    label: control.sdtPr?.alias ?? matchValue,
    region: control,
  };
}

/**
 * Classify a block-level content control as a variant table, or `undefined`
 * if its tag doesn't use the `variant.` convention. Cases are read from its
 * *direct* `contentControlBlock` children only — a case nested inside another
 * wrapper first is not a case of this table, the same way `w:tbl` rows are
 * never reached through an intervening element.
 *
 * `control.children` is read defensively (`?? []`) rather than assumed
 * present: a ProseMirror node's own `ooxml` attr is the AST node with
 * `children` stripped out (`convert.ts`'s `payload(block, 'children')` —
 * ProseMirror holds the real children structurally, not in attrs), the same
 * convention `classifyField` and `classifyConditionalRegion` follow by never
 * reading `children` at all. This function is the one case in this file that
 * legitimately needs it — `collectVariantTables` walks genuine AST trees
 * where it is always real — so it degrades to "no cases visible" here rather
 * than throwing when called from `schema.ts`'s `toDOM` against a live node.
 */
export function classifyVariantTable(control: ContentControlBlock): VariantTable | undefined {
  const tag = control.sdtPr?.tag;
  if (tag === undefined || !tag.startsWith(VARIANT_TABLE_TAG_PREFIX)) return undefined;

  const fieldKey = tag.slice(VARIANT_TABLE_TAG_PREFIX.length);
  const label = control.sdtPr?.alias ?? fieldKey;

  const cases: VariantCase[] = [];
  for (const child of control.children ?? []) {
    if (child.kind !== 'contentControlBlock') continue;
    const info = classifyVariantCase(child);
    if (info !== undefined) cases.push(info);
  }

  return { tag, fieldKey, label, cases, hasFallback: cases.some((c) => c.isFallback) };
}

export interface VariantTableEntry {
  readonly table: VariantTable;
  readonly region: ContentControlBlock;
  readonly depth: number;
}

/**
 * Every variant table in a block tree, each with its nesting depth (rails
 * outward, mirroring `collectConditionalRegions` — a variant table can sit
 * inside a conditional region or vice versa, and depth counts either kind of
 * wrapper found along the way, so the two rails stack consistently together).
 */
export function collectVariantTables(
  blocks: readonly BlockNode[],
  depth = 0,
): readonly VariantTableEntry[] {
  const out: VariantTableEntry[] = [];

  const walk = (list: readonly BlockNode[], atDepth: number): void => {
    for (const block of list) {
      if (block.kind === 'contentControlBlock') {
        const table = classifyVariantTable(block);
        if (table !== undefined) {
          out.push({ table, region: block, depth: atDepth });
          // Descend for a variant table nested inside a case, at one rail
          // deeper — cases themselves are not a rail of their own kind.
          for (const c of table.cases) walk(c.region.children, atDepth + 1);
          continue;
        }
        walk(block.children, atDepth);
        continue;
      }
      if (block.kind === 'table') {
        for (const row of block.rows) for (const cell of row.cells) walk(cell.children, atDepth);
        continue;
      }
    }
  };

  walk(blocks, depth);
  return out;
}

/**
 * Conditional regions — a gutter rail, not a highlight (`DESIGN.md` §5).
 *
 * The carrier is the same as a field's: a tagged content control, this time
 * block-level (`ContentControlBlock`, `HANDOFF.md` §7.53). `field.*`-style
 * tags are matched against a host-supplied catalog because their meaning is
 * external; a condition's tag is self-describing instead — `cond.` is this
 * engine's own convention, not something a host declares, so recognising one
 * needs nothing but the document itself.
 *
 * **No resolution logic here.** This module answers "is this control a
 * conditional region, and who owns it" — placement, rendering and persistence
 * only, per `PROJECT-PLAN.md`'s Phase B item 2. Deciding whether a condition
 * actually holds is the rule builder and the expression layer (§6, §7), both
 * later and both unstarted.
 *
 * **Authority, not decoration.** `DESIGN.md` §5: teal for logic the
 * configurator owns, ochre for a decision locked above them. `w:lock` is a
 * real `CT_SdtPr` element (`ast.ts`'s `SdtProperties.lock`), not an engine
 * invention, so "who can change this" reads a fact Word already has a place
 * for rather than a parallel convention this engine would have to keep in
 * sync with it.
 */

import type { BlockNode, ContentControlBlock } from './ast.js';

/** This engine's own tag convention for a conditional region. Not host vocabulary. */
export const CONDITIONAL_REGION_TAG_PREFIX = 'cond.';

export interface ConditionalRegion {
  readonly tag: string;
  /** `sdtPr.alias`, falling back to the tag's own suffix when unauthored. */
  readonly label: string;
  /** Ochre: a decision made above the configurator, visible but not theirs to change. */
  readonly locked: boolean;
}

const LOCKED_VALUES = new Set(['contentLocked', 'sdtContentLocked']);

/**
 * Classify a block-level content control as a conditional region, or
 * `undefined` if its tag doesn't use the `cond.` convention at all — an
 * ordinary block-level control (a field, or nothing in particular) is not a
 * sixth thing this returns a degraded answer for.
 */
export function classifyConditionalRegion(
  control: ContentControlBlock,
): ConditionalRegion | undefined {
  const tag = control.sdtPr?.tag;
  if (tag === undefined || !tag.startsWith(CONDITIONAL_REGION_TAG_PREFIX)) return undefined;

  const label = control.sdtPr?.alias ?? tag.slice(CONDITIONAL_REGION_TAG_PREFIX.length);
  const locked = control.sdtPr?.lock !== undefined && LOCKED_VALUES.has(control.sdtPr.lock);

  return { tag, label, locked };
}

export interface ConditionalRegionEntry {
  readonly region: ContentControlBlock;
  readonly info: ConditionalRegion;
  /** Rails outward: 0 for a top-level region, 1 for one nested inside it, and so on. */
  readonly depth: number;
}

/**
 * Every conditional region in a block tree, each with its nesting depth.
 *
 * Depth is rails, not tree depth in general — an ordinary paragraph or table
 * between two conditions does not add a rail, only another `cond.`-tagged
 * control wrapping the one already found does.
 */
export function collectConditionalRegions(
  blocks: readonly BlockNode[],
  depth = 0,
): readonly ConditionalRegionEntry[] {
  const out: ConditionalRegionEntry[] = [];

  const walk = (list: readonly BlockNode[], atDepth: number): void => {
    for (const block of list) {
      if (block.kind === 'contentControlBlock') {
        const info = classifyConditionalRegion(block);
        if (info !== undefined) {
          out.push({ region: block, info, depth: atDepth });
          walk(block.children, atDepth + 1);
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

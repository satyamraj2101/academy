/**
 * Author a variant table (`DESIGN.md` §6) directly in the editor.
 *
 * Distinct from a conditional region on purpose — conflating "include only
 * if" with "pick the most-specific match" is the exact hecticness §6 names.
 * Two commands, because the design's own invariant ("a fallback row is
 * always present and always visible") is worth encoding at creation time
 * rather than left for someone to remember to add afterward:
 *
 *   insertVariantTable  wraps the current selection as the `case.default`
 *                        fallback, then wraps *that* in the `variant.<field>`
 *                        table — one transaction, two `w:sdt` levels, and the
 *                        table is never without its fallback even for a
 *                        moment.
 *   addVariantCase       appends an empty `case.<value>` alongside it, once
 *                        the table already exists.
 *
 * No resolution logic here either, same scope as `conditionalRegions.ts` —
 * placement and persistence. Both commands produce ordinary
 * `ContentControlBlock` nodes, so what gets authored round-trips through
 * `@agmx/ooxml-serialize` exactly like an imported one.
 */

import { findWrapping } from 'prosemirror-transform';
import type { Command } from 'prosemirror-state';
import {
  editorId,
  classifyVariantTable,
  VARIANT_TABLE_TAG_PREFIX,
  VARIANT_CASE_TAG_PREFIX,
  VARIANT_CASE_DEFAULT_KEY,
  type ContentControlBlock,
} from '@agmx/ooxml-model';
import { schema } from '@agmx/pm-schema';

/** `variant.<slug>` / `case.<slug>` from a human label — ascii, hyphenated, never empty. */
function slugify(label: string): string {
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug === '' ? 'value' : slug;
}

/** A fresh `w:id` — see `conditionalRegions.ts`'s `freshSdtId` for why a random decimal is enough. */
function freshSdtId(): string {
  return String(Math.floor(Math.random() * 900_000_000) + 100_000_000);
}

const sdtAttrs = (tag: string, alias: string): { ooxml: object } => ({
  ooxml: {
    kind: 'contentControlBlock',
    id: editorId('sdt'),
    sdtPr: { sdtId: freshSdtId(), tag, alias, children: [] },
  },
});

/**
 * Wrap the current selection in a new variant table, the wrapped content
 * becoming its `case.default` fallback row.
 *
 * Two `tr.wrap` calls in one transaction, not two dispatched commands: the
 * second wrap's range is computed by mapping the first range through
 * `tr.mapping`, the same technique `prosemirror-commands`' own `wrapIn`
 * builds on for a single level.
 */
export function insertVariantTable(fieldLabel: string): Command {
  return (state, dispatch) => {
    const nodeType = schema.nodes['contentControlBlock'];
    if (nodeType === undefined) return false;

    const { $from, $to } = state.selection;
    const range = $from.blockRange($to);
    if (range === null) return false;

    const fallbackWrapping = findWrapping(
      range,
      nodeType,
      sdtAttrs(`${VARIANT_CASE_TAG_PREFIX}${VARIANT_CASE_DEFAULT_KEY}`, 'Default (fallback)'),
    );
    if (fallbackWrapping === null) return false;

    const tr = state.tr;
    tr.wrap(range, fallbackWrapping);

    const mappedFrom = tr.doc.resolve(tr.mapping.map(range.start));
    const mappedTo = tr.doc.resolve(tr.mapping.map(range.end));
    const outerRange = mappedFrom.blockRange(mappedTo);
    if (outerRange === null) return false;

    const outerWrapping = findWrapping(
      outerRange,
      nodeType,
      sdtAttrs(`${VARIANT_TABLE_TAG_PREFIX}${slugify(fieldLabel)}`, fieldLabel),
    );
    if (outerWrapping === null) return false;
    tr.wrap(outerRange, outerWrapping);

    if (dispatch) dispatch(tr.scrollIntoView());
    return true;
  };
}

/** Whether the selection sits inside an existing variant table — gates the "add case" control. */
export function findEnclosingVariantTable(
  $pos: import('prosemirror-model').ResolvedPos,
): { readonly pos: number; readonly node: import('prosemirror-model').Node } | undefined {
  for (let d = $pos.depth; d > 0; d--) {
    const node = $pos.node(d);
    if (node.type.name !== 'contentControlBlock') continue;
    const ooxml = node.attrs['ooxml'] as ContentControlBlock | null;
    if (ooxml !== null && classifyVariantTable(ooxml) !== undefined) {
      return { pos: $pos.before(d), node };
    }
  }
  return undefined;
}

/** Append a new, empty `case.<matchValue>` at the end of the enclosing variant table. */
export function addVariantCase(matchValue: string): Command {
  return (state, dispatch) => {
    const table = findEnclosingVariantTable(state.selection.$from);
    if (table === undefined) return false;

    const paragraph = schema.nodes['paragraph'];
    const contentControlBlock = schema.nodes['contentControlBlock'];
    if (paragraph === undefined || contentControlBlock === undefined) return false;

    const caseNode = contentControlBlock.create(
      sdtAttrs(`${VARIANT_CASE_TAG_PREFIX}${slugify(matchValue)}`, matchValue),
      paragraph.create({ ooxml: null }),
    );

    // Just before the table's own closing boundary — appended as its last case.
    const insertPos = table.pos + table.node.nodeSize - 1;
    if (dispatch) dispatch(state.tr.insert(insertPos, caseNode).scrollIntoView());
    return true;
  };
}

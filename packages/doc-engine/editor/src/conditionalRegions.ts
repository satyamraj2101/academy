/**
 * Author a conditional region (`DESIGN.md` §5) directly in the editor.
 *
 * Wraps the current block selection in a new `w:sdt`, tagged with this
 * engine's `cond.` convention (`@agmx/ooxml-model`'s `classifyConditionalRegion`
 * reads it back out). No resolution logic here, same as the rest of Phase B
 * item 2 — placement and persistence only. What gets authored round-trips
 * through `@agmx/ooxml-serialize` exactly the way an imported one does: it is
 * the same `ContentControlBlock` AST shape Phase A already taught the model,
 * not a parallel authoring-only representation.
 */

import { wrapIn } from 'prosemirror-commands';
import type { Command } from 'prosemirror-state';
import { editorId, CONDITIONAL_REGION_TAG_PREFIX } from '@agmx/ooxml-model';
import { schema } from '@agmx/pm-schema';

/** `cond.<slug>` from a human label — ascii, hyphenated, never empty. */
function slugify(label: string): string {
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug === '' ? 'region' : slug;
}

/**
 * A fresh `w:id` for the control's `sdtPr` — `CT_DecimalNumber`, so a plain
 * decimal string. Word does not require these to be unique across a document
 * in practice; a random draw is enough for a session, the same tolerance
 * `editorId` already accepts for node identity.
 */
function freshSdtId(): string {
  return String(Math.floor(Math.random() * 900_000_000) + 100_000_000);
}

/** Wrap the current selection's blocks in a new conditional region, labelled for a human. */
export function wrapInConditionalRegion(label: string): Command {
  const tag = `${CONDITIONAL_REGION_TAG_PREFIX}${slugify(label)}`;
  return wrapIn(schema.nodes['contentControlBlock']!, {
    ooxml: {
      kind: 'contentControlBlock',
      id: editorId('sdt'),
      sdtPr: {
        sdtId: freshSdtId(),
        tag,
        alias: label,
        children: [],
      },
    },
  });
}

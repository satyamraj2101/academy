/**
 * Author a signature block (issue #31/U3) directly in the editor.
 *
 * Wraps the current block selection in a new `w:sdt`, tagged with this
 * engine's `sig.<role>` convention (`@agmx/ooxml-model`'s
 * `classifySignatureBlock` reads it back out) — the same `wrapIn` mechanics
 * `conditionalRegions.ts` already uses for `cond.<slug>`. What gets authored
 * round-trips through `@agmx/ooxml-serialize` exactly the way an imported
 * one does: it is the same `ContentControlBlock` AST shape, not a parallel
 * authoring-only representation.
 *
 * Unlike a conditional region's label, a signature block's role is not
 * free text typed per-use — the three insert commands in `editorFeatures.ts`
 * each call this with one of the three conventional roles proposed on #31
 * (`company`/`counterparty`/`witness`), so there is no prompt here and no
 * slug to derive: the role *is* the tag suffix, already a valid one.
 */

import { wrapIn } from 'prosemirror-commands';
import type { Command } from 'prosemirror-state';
import { editorId, SIGNATURE_BLOCK_TAG_PREFIX } from '@agmx/ooxml-model';
import { schema } from '@agmx/pm-schema';

/** A fresh `w:id` for the control's `sdtPr` — see `conditionalRegions.ts`'s `freshSdtId`. */
function freshSdtId(): string {
  return String(Math.floor(Math.random() * 900_000_000) + 100_000_000);
}

/** Wrap the current selection's blocks in a new signature block for the given role. */
export function wrapInSignatureBlock(role: string, label: string): Command {
  const tag = `${SIGNATURE_BLOCK_TAG_PREFIX}${role}`;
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

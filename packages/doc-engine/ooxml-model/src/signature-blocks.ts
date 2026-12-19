/**
 * Signature blocks — `sig.<role>` tagged content controls (issue #31/U3).
 *
 * Same carrier as a conditional region (`conditional-regions.ts`): a
 * block-level content control, this time tagged with this engine's `sig.`
 * convention. The corpus finding behind this (12 real client contracts,
 * zero `o:signatureline`, zero OLE objects, signature-block prose
 * everywhere) is why there is no VML/OLE handling here at all — a signature
 * block is ordinary prose plus field chips (`counterparty.legal_name`,
 * `contract.signed_date`) wrapped in a tag, nothing Word's Signature Line
 * widget-specific.
 *
 * The role vocabulary (`sig.company` / `sig.counterparty` / `sig.witness`)
 * is a convention this package documents, not a closed enum this module
 * enforces — `classifySignatureBlock` accepts any `sig.<role>` tag, so a
 * document (or a future UI) is free to use a role beyond the three the
 * editor's own insert commands offer.
 *
 * **No routing or signer logic here.** This module answers "is this a
 * signature block, and what role does it carry" — placement and
 * classification only. `resolution/src/manifest.ts`'s existing fallback
 * branch (anything that is neither a conditional region nor a variant
 * table/case is an ordinary field-wrapping control) already turns a
 * `sig.<role>` tag into a `FieldRequirement` with no change needed there —
 * see `manifest.test.ts` for the proof — which is what lets the host locate
 * a signature block without parsing the document itself.
 */

import type { BlockNode, ContentControlBlock } from './ast.js';

/** This engine's own tag convention for a signature block. Not host vocabulary. */
export const SIGNATURE_BLOCK_TAG_PREFIX = 'sig.';

export interface SignatureBlock {
  readonly tag: string;
  /** The tag's suffix, e.g. `'company'` for `sig.company`. */
  readonly role: string;
  /** `sdtPr.alias`, falling back to the role itself when unauthored. */
  readonly label: string;
}

/**
 * Classify a block-level content control as a signature block, or
 * `undefined` if its tag doesn't use the `sig.` convention at all.
 */
export function classifySignatureBlock(control: ContentControlBlock): SignatureBlock | undefined {
  const tag = control.sdtPr?.tag;
  if (tag === undefined || !tag.startsWith(SIGNATURE_BLOCK_TAG_PREFIX)) return undefined;

  const role = tag.slice(SIGNATURE_BLOCK_TAG_PREFIX.length);
  const label = control.sdtPr?.alias ?? role;

  return { tag, role, label };
}

export interface SignatureBlockEntry {
  readonly block: ContentControlBlock;
  readonly info: SignatureBlock;
}

/**
 * Every signature block in a block tree, in document order. Unlike
 * conditional regions, nesting has no meaning for a signature block (a
 * signature inside a signature is not a case this models), so this carries
 * no depth — just the block and where in the document it was found.
 */
export function collectSignatureBlocks(blocks: readonly BlockNode[]): readonly SignatureBlockEntry[] {
  const out: SignatureBlockEntry[] = [];

  const walk = (list: readonly BlockNode[]): void => {
    for (const block of list) {
      if (block.kind === 'contentControlBlock') {
        const info = classifySignatureBlock(block);
        if (info !== undefined) out.push({ block, info });
        walk(block.children);
        continue;
      }
      if (block.kind === 'table') {
        for (const row of block.rows) for (const cell of row.cells) walk(cell.children);
        continue;
      }
    }
  };

  walk(blocks);
  return out;
}

/**
 * Footnote/endnote numbering.
 *
 * Word numbers footnotes sequentially in document order by default, and
 * endnotes have their own independent sequence — a document with three
 * footnotes and two endnotes shows footnote markers 1, 2, 3 and endnote
 * markers i, ii (or 1, 2, depending on `w:numFmt`) rather than sharing one
 * counter. `w:footnotePr`/`w:endnotePr`'s restart behavior (per-section,
 * per-page) is not modelled here — this always numbers continuously through
 * the whole document, which is Word's own default and the common case.
 *
 * Descends into table cells and content-control blocks for the same reason
 * `computeListLabels` does: a footnote referenced from inside a table row is
 * ordinary, not an edge case, and skipping it would desynchronise every
 * number after it.
 */

import type { BlockNode, Paragraph } from './ast.js';
import { flattenRunContent } from './fields.js';

function walkParagraphNotes(
  p: Paragraph,
  kind: 'footnoteReference' | 'endnoteReference',
  numbers: Map<string, number>,
  next: { value: number },
): void {
  for (const content of flattenRunContent(p.children)) {
    if (content.kind !== kind) continue;
    const id = content.kind === 'footnoteReference' ? content.footnoteId : content.endnoteId;
    if (numbers.has(id)) continue;
    numbers.set(id, next.value);
    next.value += 1;
  }
}

function computeNoteNumbers(
  blocks: readonly BlockNode[],
  kind: 'footnoteReference' | 'endnoteReference',
): ReadonlyMap<string, number> {
  const numbers = new Map<string, number>();
  const next = { value: 1 };

  const walk = (nodes: readonly BlockNode[]): void => {
    for (const node of nodes) {
      switch (node.kind) {
        case 'paragraph':
          walkParagraphNotes(node, kind, numbers, next);
          break;
        case 'table':
          for (const row of node.rows) {
            for (const cell of row.cells) walk(cell.children);
          }
          break;
        case 'contentControlBlock':
          walk(node.children);
          break;
        case 'rawBlock':
          break;
      }
    }
  };

  walk(blocks);
  return numbers;
}

/** Footnote id -> display number (1-based, document order), footnotes only. */
export function computeFootnoteNumbers(blocks: readonly BlockNode[]): ReadonlyMap<string, number> {
  return computeNoteNumbers(blocks, 'footnoteReference');
}

/** Endnote id -> display number (1-based, document order), endnotes only — a separate sequence from footnotes. */
export function computeEndnoteNumbers(blocks: readonly BlockNode[]): ReadonlyMap<string, number> {
  return computeNoteNumbers(blocks, 'endnoteReference');
}

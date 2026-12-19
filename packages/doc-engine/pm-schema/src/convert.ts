/**
 * AST ↔ ProseMirror.
 *
 * The interesting half is coming back. OOXML nests its inline wrappers —
 * `w:ins` containing a `w:hyperlink` containing a `w:r` — while ProseMirror
 * gives a text node a *flat, unordered set* of marks. The nesting is therefore
 * not stored anywhere; it is reconstructed from the mark order declared in
 * `schema.ts`, by grouping runs of adjacent inline nodes that share a mark.
 *
 * That has a consequence worth stating plainly rather than discovering later:
 * a document whose wrappers nest in some other order round-trips into *our*
 * canonical order. The XML stays equivalent, but it is not the same bytes, so
 * the canonical differ will see it. Whether real files actually do this is a
 * measurable question, and `convert.test.ts` plus the corpus harness answer it
 * rather than assuming.
 */

import { Mark, Node as PMNode, Fragment } from 'prosemirror-model';
import type {
  BlockNode,
  InlineNode,
  Paragraph,
  Run,
  RunContent,
  Table,
  TableCell,
  TableRow,
} from '@agmx/ooxml-model';
import { ATOM_NODES, WRAPPER_MARKS, schema, type OoxmlAttr } from './schema.js';

// ---------------------------------------------------------------------------
// AST -> ProseMirror
// ---------------------------------------------------------------------------

/** The AST node minus whatever ProseMirror will hold structurally. */
function payload(node: object, ...drop: string[]): OoxmlAttr {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node)) {
    if (!drop.includes(k)) out[k] = v;
  }
  return out as OoxmlAttr;
}

export function astToPm(blocks: readonly BlockNode[]): PMNode {
  return schema.nodes['doc']!.create(null, blocksToPm(blocks));
}

function blocksToPm(blocks: readonly BlockNode[]): PMNode[] {
  const out: PMNode[] = [];
  for (const block of blocks) {
    switch (block.kind) {
      case 'paragraph':
        out.push(
          schema.nodes['paragraph']!.create(
            { ooxml: payload(block, 'children') },
            Fragment.from(inlineToPm(block.children, [])),
          ),
        );
        break;
      case 'table':
        out.push(
          schema.nodes['table']!.create(
            { ooxml: payload(block, 'rows') },
            block.rows.map((row) =>
              schema.nodes['tableRow']!.create(
                { ooxml: payload(row, 'cells') },
                row.cells.map((cell) =>
                  schema.nodes['tableCell']!.create(
                    { ooxml: payload(cell, 'children') },
                    // A cell must hold at least one block; an empty one in the
                    // source becomes an empty paragraph so the schema holds.
                    cell.children.length === 0
                      ? [schema.nodes['paragraph']!.create({ ooxml: null })]
                      : blocksToPm(cell.children),
                  ),
                ),
              ),
            ),
          ),
        );
        break;
      case 'rawBlock':
        out.push(schema.nodes['rawBlock']!.create({ ooxml: payload(block) }));
        break;
      case 'contentControlBlock':
        out.push(
          schema.nodes['contentControlBlock']!.create(
            { ooxml: payload(block, 'children') },
            // `block+` needs at least one child; an empty control (legal,
            // if unusual) gets the same empty-paragraph filler an empty
            // table cell does, a few lines up.
            block.children.length === 0
              ? [schema.nodes['paragraph']!.create({ ooxml: null })]
              : blocksToPm(block.children),
          ),
        );
        break;
    }
  }
  return out;
}

function inlineToPm(nodes: readonly InlineNode[], marks: readonly Mark[]): PMNode[] {
  const out: PMNode[] = [];

  for (const node of nodes) {
    const n = node as unknown as {
      kind: string;
      children?: readonly InlineNode[];
      text?: string;
    };

    const markName = WRAPPER_MARKS[n.kind];
    if (markName !== undefined) {
      const mark = schema.marks[markName]!.create({ ooxml: payload(node, 'children') });
      const inner = inlineToPm(n.children ?? [], [...marks, mark]);
      // A mark needs something to attach to. A wrapper that produced nothing —
      // an empty `<w:r/>`, or one holding only an empty `<w:t/>` — is kept whole
      // in an atom instead, since otherwise it has nowhere to live.
      if (inner.length === 0) {
        out.push(schema.nodes['emptyInline']!.create({ ooxml: payload(node) }, null, marks as Mark[]));
      } else {
        out.push(...inner);
      }
      continue;
    }

    if (n.kind === 'text') {
      // Only the string itself is ProseMirror's; every other property of the
      // `w:t` rides in the `textMeta` mark, because deriving them was measurably
      // wrong on real files.
      if (n.text !== undefined && n.text !== '') {
        const meta = schema.marks['textMeta']!.create({ ooxml: payload(node, 'text') });
        out.push(schema.text(n.text, [...marks, meta] as Mark[]));
      }
      continue;
    }

    const atomName = ATOM_NODES[n.kind];
    if (atomName !== undefined) {
      out.push(schema.nodes[atomName]!.create({ ooxml: payload(node) }, null, marks as Mark[]));
    }
  }

  return out;
}

/** Run content lives one level below inline content but converts identically. */
function runContentToPm(nodes: readonly RunContent[], marks: readonly Mark[]): PMNode[] {
  return inlineToPm(nodes as unknown as readonly InlineNode[], marks);
}

// ---------------------------------------------------------------------------
// ProseMirror -> AST
// ---------------------------------------------------------------------------

export function pmToAst(doc: PMNode): BlockNode[] {
  return pmToBlocks(doc.content);
}

function pmToBlocks(content: Fragment): BlockNode[] {
  const out: BlockNode[] = [];
  content.forEach((node) => {
    const base = (node.attrs['ooxml'] ?? {}) as Record<string, unknown>;
    switch (node.type.name) {
      case 'paragraph':
        out.push({ ...base, kind: 'paragraph', children: pmInlineToAst(node.content) } as unknown as Paragraph);
        break;
      case 'table': {
        const rows: TableRow[] = [];
        node.content.forEach((rowNode) => {
          const rowBase = (rowNode.attrs['ooxml'] ?? {}) as Record<string, unknown>;
          const cells: TableCell[] = [];
          rowNode.content.forEach((cellNode) => {
            const cellBase = (cellNode.attrs['ooxml'] ?? {}) as Record<string, unknown>;
            cells.push({
              ...cellBase,
              kind: 'tableCell',
              children: pmToBlocks(cellNode.content),
            } as unknown as TableCell);
          });
          rows.push({ ...rowBase, kind: 'tableRow', cells } as unknown as TableRow);
        });
        out.push({ ...base, kind: 'table', rows } as unknown as Table);
        break;
      }
      case 'rawBlock':
        // `base` already carries the `kind` stored on the way in — always
        // `rawBlock` for this PM node type, since `contentControlBlock` now
        // has its own. Read rather than hardcoded so nothing here has to
        // change if another kind is ever parked in this same PM node.
        out.push({ ...base } as unknown as BlockNode);
        break;
      case 'contentControlBlock':
        out.push({
          ...base,
          kind: 'contentControlBlock',
          children: pmToBlocks(node.content),
        } as unknown as BlockNode);
        break;
    }
  });
  return out;
}

interface Marked {
  readonly node: PMNode;
  readonly marks: readonly Mark[];
}

function pmInlineToAst(content: Fragment): InlineNode[] {
  const items: Marked[] = [];
  // ProseMirror keeps marks sorted by their rank in the schema, which is the
  // only surviving record of how the OOXML wrappers nested. `textMeta` is
  // bookkeeping for the text node itself, not a wrapper, so it is excluded
  // here — grouping on it would invent a nesting level that never existed.
  content.forEach((node) =>
    items.push({ node, marks: node.marks.filter((m) => m.type.name !== 'textMeta') }),
  );
  return regroup(items, 0);
}

/**
 * Rebuild the wrapper nesting by grouping adjacent nodes that share a mark.
 *
 * At each depth, a maximal run of neighbours carrying the same mark becomes one
 * wrapper, and the algorithm recurses inside it. Adjacency matters: two
 * separate hyperlinks with identical attributes must stay two hyperlinks, which
 * is why this groups consecutive items rather than collecting by mark identity.
 */
function regroup(items: readonly Marked[], depth: number): InlineNode[] {
  const out: InlineNode[] = [];
  let i = 0;

  while (i < items.length) {
    const item = items[i]!;
    const mark = item.marks[depth];

    if (mark === undefined) {
      out.push(leafToAst(item.node));
      i++;
      continue;
    }

    let j = i;
    while (j < items.length) {
      const next = items[j]!.marks[depth];
      if (next === undefined || !next.eq(mark)) break;
      j++;
    }

    out.push(wrapperToAst(mark, regroup(items.slice(i, j), depth + 1)));
    i = j;
  }

  return out;
}

function wrapperToAst(mark: Mark, children: InlineNode[]): InlineNode {
  const base = (mark.attrs['ooxml'] ?? {}) as Record<string, unknown>;
  const kind =
    mark.type.name === 'contentControl'
      ? 'contentControlInline'
      : mark.type.name === 'run'
        ? 'run'
        : mark.type.name;
  return { ...base, kind, children } as unknown as InlineNode;
}

function leafToAst(node: PMNode): InlineNode {
  if (node.type.name === 'text') return textContent(node);
  const base = (node.attrs['ooxml'] ?? {}) as Record<string, unknown>;
  // `emptyInline` parked a whole wrapper, children and all; it comes back as
  // itself rather than being rebuilt from marks it never had.
  return base as unknown as InlineNode;
}

/**
 * Rebuild a `w:t`: ProseMirror owns the string, `textMeta` owns the rest.
 *
 * `deleted` is the exception, and is derived rather than carried. Word writes
 * the text of a tracked deletion as `w:delText`, and that is not independent
 * state — it follows from sitting inside `w:del`, always. Carrying the flag
 * separately gives two sources for one fact, and they come apart the moment
 * anything creates a deletion: the editor marks a range deleted, the text
 * underneath still says `w:t`, and the export is a `w:del` full of live text
 * that Word reads as ordinary content. Deriving it means a deletion made by any
 * route is written correctly, and a rejected one comes back as plain text
 * because the mark is gone.
 */
function textContent(node: PMNode): InlineNode {
  const meta = node.marks.find((m) => m.type.name === 'textMeta');
  const { deleted: _derived, ...base } = (meta?.attrs['ooxml'] ?? {
    kind: 'text',
    id: '',
  }) as Record<string, unknown>;

  const inDeletion = node.marks.some((m) => m.type.name === 'del');
  return {
    ...base,
    text: node.text ?? '',
    ...(inDeletion ? { deleted: true } : {}),
  } as unknown as InlineNode;
}

export { runContentToPm };
export type { Run };

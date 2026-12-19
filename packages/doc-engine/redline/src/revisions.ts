/**
 * Tracked changes: what is in the document, and what accepting one means.
 *
 * Accept and reject are transforms over the tree, not edits to text, which is
 * what `ast.ts` shaped `InsMark`/`DelMark` for. Each of the four cases is one
 * structural move:
 *
 *   accept an insertion   unwrap `w:ins`, keeping its children
 *   accept a deletion     drop the `w:del` subtree
 *   reject an insertion   drop the `w:ins` subtree
 *   reject a deletion     unwrap `w:del`, and turn `w:delText` back into `w:t`
 *
 * That last clause is the one worth stating. Word writes the text of a
 * deletion as `w:delText`, and a rejected deletion whose text stays `delText`
 * is a paragraph that renders as struck-through forever — the revision is gone
 * from the markup but the text still says it was deleted. The import models
 * this as `TextContent.deleted`, so undoing it is a flag rather than surgery.
 *
 * Everything here is pure: the input is never modified and unchanged subtrees
 * come back by reference, which is what lets a caller tell what actually
 * changed — and, on a 969 KB contract, what keeps accepting one revision from
 * rebuilding the whole document.
 */

import type { BlockNode, InlineNode, Paragraph, Table, TableCell, TableRow } from '@agmx/ooxml-model';

export type RevisionKind =
  | 'ins'
  | 'del'
  | 'format'
  | 'paragraph-ins'
  | 'paragraph-del'
  | 'row-ins'
  | 'row-del'
  | 'cell-ins'
  | 'cell-del';

interface MarkRevisions {
  readonly markInserted?: { readonly revisionId: string; readonly author: string; readonly date?: string };
  readonly markDeleted?: { readonly revisionId: string; readonly author: string; readonly date?: string };
}

export interface RevisionSummary {
  /** `w:id` — Word's own, and what a caller passes back to accept or reject. */
  readonly revisionId: string;
  readonly kind: RevisionKind;
  readonly author: string;
  readonly date: string | undefined;
  /** The text inserted, or the text deleted. */
  readonly text: string;
  /** The block it sits in, for scrolling to it. */
  readonly blockId: string | undefined;
}

interface RevisionLike {
  readonly revisionId: string;
  readonly author: string;
  readonly date?: string;
}

interface RunPropsChangeLike {
  readonly revisionId: string;
  readonly author: string;
  readonly date?: string;
  readonly rPr?: Record<string, unknown>;
  /** `w:pPrChange` reuses this shape; the previous properties live here. */
  readonly pPr?: Record<string, unknown>;
}

interface Marked {
  readonly kind: string;
  readonly revisionId?: string;
  readonly author?: string;
  readonly date?: string;
  readonly children?: readonly InlineNode[];
  readonly text?: string;
  readonly deleted?: boolean;
}

const isRevision = (node: InlineNode): boolean => {
  const kind = (node as unknown as Marked).kind;
  return kind === 'ins' || kind === 'del';
};

/** Concatenated text of an inline subtree, deleted text included. */
function textOf(nodes: readonly InlineNode[]): string {
  let out = '';
  for (const node of nodes) {
    const n = node as unknown as Marked;
    if (n.kind === 'text' && typeof n.text === 'string') out += n.text;
    if (n.children !== undefined) out += textOf(n.children);
  }
  return out;
}

/** A row or cell's own text, for display — paragraphs only, one level deep. */
function blockText(blocks: readonly BlockNode[]): string {
  return blocks
    .map((b) => (b.kind === 'paragraph' ? textOf((b as Paragraph).children) : ''))
    .join(' ');
}

// ---------------------------------------------------------------------------
// Listing
// ---------------------------------------------------------------------------

/** Every tracked change in the body, in document order. */
export function listRevisions(blocks: readonly BlockNode[]): RevisionSummary[] {
  const out: RevisionSummary[] = [];

  const visitInline = (nodes: readonly InlineNode[], blockId: string | undefined): void => {
    for (const node of nodes) {
      const n = node as unknown as Marked;

      // A formatting change lives on the run's own properties rather than in a
      // wrapper, so it is found here rather than by kind. Reporting it beside
      // insertions and deletions is the point: to a reviewer "they made this
      // clause bold" is the same sort of change as "they reworded it", and one
      // that is invisible until someone compares the two files by eye.
      const change = (n as { rPr?: { rPrChange?: RunPropsChangeLike } }).rPr?.rPrChange;
      if (change !== undefined) {
        out.push({
          revisionId: change.revisionId,
          kind: 'format',
          author: change.author,
          date: change.date,
          text: textOf(n.children ?? []),
          blockId,
        });
      }

      if (n.kind === 'ins' || n.kind === 'del') {
        out.push({
          revisionId: n.revisionId ?? '',
          kind: n.kind,
          author: n.author ?? '',
          date: n.date,
          text: textOf(n.children ?? []),
          blockId,
        });
      }
      if (n.children !== undefined) visitInline(n.children, blockId);
    }
  };

  const visitBlocks = (list: readonly BlockNode[]): void => {
    for (const block of list) {
      if (block.kind === 'paragraph') {
        // The paragraph's own properties: its indent, its style, its numbering
        // level. Reported as `format` alongside run formatting, because to a
        // reviewer "they moved this clause a level deeper" is the same sort of
        // change as "they made it bold" - one they have to be able to refuse.
        const pChange = (block as Paragraph).pPr?.pPrChange as RunPropsChangeLike | undefined;
        if (pChange !== undefined) {
          out.push({
            revisionId: pChange.revisionId,
            kind: 'format',
            author: pChange.author,
            date: pChange.date,
            text: textOf(block.children),
            blockId: block.id,
          });
        }

        // The paragraph mark itself: a clause added or removed, as opposed to
        // words changed inside one. Reported with the text of the paragraph it
        // belongs to, because "this clause" is what a reviewer decides about.
        const mark = (block as Paragraph).pPr?.markRunProps as MarkRevisions | undefined;
        for (const [kind, revision] of [
          ['ins', mark?.markInserted],
          ['del', mark?.markDeleted],
        ] as const) {
          if (revision === undefined) continue;
          out.push({
            revisionId: revision.revisionId,
            kind: kind === 'ins' ? 'paragraph-ins' : 'paragraph-del',
            author: revision.author,
            date: revision.date,
            text: textOf(block.children),
            blockId: block.id,
          });
        }
        visitInline(block.children, block.id);
      }
      else if (block.kind === 'table') {
        for (const row of (block as Table).rows) {
          const trPr = row.trPr as
            | { rowInserted?: RevisionLike; rowDeleted?: RevisionLike }
            | undefined;
          const rowText = blockText(row.cells.flatMap((c) => c.children));

          // A change to the row's own properties - whether it may split across
          // a page, whether it repeats as a header. Reported as `format`,
          // beside run and paragraph formatting, for the same reason: to a
          // reviewer it is "they changed how this reads" and must be refusable.
          const rowChange = (row.trPr as { trPrChange?: RevisionLike } | undefined)?.trPrChange;
          if (rowChange !== undefined) {
            out.push({
              revisionId: rowChange.revisionId,
              kind: 'format',
              author: rowChange.author,
              date: rowChange.date,
              text: rowText,
              blockId: row.id,
            });
          }

          for (const [kind, revision] of [
            ['row-ins', trPr?.rowInserted],
            ['row-del', trPr?.rowDeleted],
          ] as const) {
            if (revision === undefined) continue;
            out.push({
              revisionId: revision.revisionId,
              kind,
              author: revision.author,
              date: revision.date,
              text: rowText,
              blockId: row.id,
            });
          }

          for (const cell of row.cells) {
            const tcPr = cell.tcPr as
              | { cellInserted?: RevisionLike; cellDeleted?: RevisionLike }
              | undefined;
            const cellChange = (cell.tcPr as { tcPrChange?: RevisionLike } | undefined)?.tcPrChange;
            if (cellChange !== undefined) {
              out.push({
                revisionId: cellChange.revisionId,
                kind: 'format',
                author: cellChange.author,
                date: cellChange.date,
                text: blockText(cell.children),
                blockId: cell.id,
              });
            }

            for (const [kind, revision] of [
              ['cell-ins', tcPr?.cellInserted],
              ['cell-del', tcPr?.cellDeleted],
            ] as const) {
              if (revision === undefined) continue;
              out.push({
                revisionId: revision.revisionId,
                kind,
                author: revision.author,
                date: revision.date,
                text: blockText(cell.children),
                blockId: cell.id,
              });
            }
            visitBlocks(cell.children);
          }
        }
      }
      else if (block.kind === 'contentControlBlock') visitBlocks(block.children);
    }
  };

  visitBlocks(blocks);
  return out;
}

// ---------------------------------------------------------------------------
// Accept and reject
// ---------------------------------------------------------------------------

export interface RevisionFilter {
  /** Only these `w:id`s. Omitted means every revision in the document. */
  readonly only?: ReadonlySet<string>;
  /** Only revisions by these authors. */
  readonly authors?: ReadonlySet<string>;
}

const selected = (node: Marked, filter: RevisionFilter | undefined): boolean => {
  if (filter === undefined) return true;
  if (filter.only !== undefined && !filter.only.has(node.revisionId ?? '')) return false;
  if (filter.authors !== undefined && !filter.authors.has(node.author ?? '')) return false;
  return true;
};

/** The run's properties without the record of how they got that way. */
function stripChange(rPr: Record<string, unknown>): Record<string, unknown> {
  const { rPrChange: _applied, ...rest } = rPr;
  return rest;
}

/** Clear `deleted`, so what was `w:delText` is written back as `w:t`. */
function undelete(nodes: readonly InlineNode[]): readonly InlineNode[] {
  let changed = false;
  const out = nodes.map((node) => {
    const n = node as unknown as Marked;
    if (n.kind === 'text' && n.deleted === true) {
      changed = true;
      const { deleted: _drop, ...rest } = node as unknown as Record<string, unknown>;
      return rest as unknown as InlineNode;
    }
    if (n.children !== undefined) {
      const kids = undelete(n.children);
      if (kids !== n.children) {
        changed = true;
        return { ...(node as object), children: kids } as unknown as InlineNode;
      }
    }
    return node;
  });
  return changed ? out : nodes;
}

function transformInline(
  nodes: readonly InlineNode[],
  accept: boolean,
  filter: RevisionFilter | undefined,
): readonly InlineNode[] {
  let changed = false;
  const out: InlineNode[] = [];

  for (const node of nodes) {
    const n = node as unknown as Marked;

    if (isRevision(node) && selected(n, filter)) {
      changed = true;
      const keep = accept ? n.kind === 'ins' : n.kind === 'del';
      if (!keep) continue; // the subtree goes: rejected insertion, accepted deletion

      // Unwrap, and for a rejected deletion put the text back to ordinary text.
      const inner = transformInline(n.children ?? [], accept, filter);
      out.push(...(n.kind === 'del' ? undelete(inner) : inner));
      continue;
    }

    // A run whose formatting was changed: accepting keeps what is there now and
    // drops the record; rejecting puts the previous properties back. `rPr` is
    // replaced wholesale rather than merged, because the record holds the old
    // state in full — merging would leave behind anything the change removed.
    const withChange = node as unknown as { rPr?: { rPrChange?: RunPropsChangeLike } };
    const change = withChange.rPr?.rPrChange;
    if (change !== undefined && selected({ ...change, kind: 'format' } as Marked, filter)) {
      changed = true;
      const restored = accept
        ? stripChange(withChange.rPr as Record<string, unknown>)
        : ((change.rPr ?? {}) as Record<string, unknown>);
      const kids =
        n.children === undefined ? undefined : transformInline(n.children, accept, filter);
      out.push({
        ...(node as object),
        ...(Object.keys(restored).length === 0 ? { rPr: undefined } : { rPr: restored }),
        ...(kids === undefined ? {} : { children: kids }),
      } as unknown as InlineNode);
      continue;
    }

    if (n.children !== undefined) {
      const kids = transformInline(n.children, accept, filter);
      if (kids !== n.children) {
        changed = true;
        out.push({ ...(node as object), children: kids } as unknown as InlineNode);
        continue;
      }
    }
    out.push(node);
  }

  return changed ? out : nodes;
}

/**
 * Was this whole paragraph one revision that is now being taken away?
 *
 * A paragraph added during negotiation is not just inserted text — the
 * paragraph itself is new, and rejecting the insertion has to remove the
 * paragraph, not leave an empty one behind. Word records that on the paragraph
 * mark (`w:pPr/w:rPr/w:ins`), which this engine currently preserves opaquely
 * rather than models, so the mark cannot be read.
 *
 * What can be read is the content: a paragraph whose children are *entirely*
 * one or more revisions of the kind being removed was wholly that revision, and
 * goes with it. That is the same answer the paragraph mark would give in every
 * case either can describe. A paragraph holding anything else — a stray run, a
 * bookmark — is kept, which is the safe direction: an extra empty paragraph is
 * visible and fixable, a silently deleted one is not.
 *
 * Without this the round-trip property fails outright: compare two versions,
 * reject everything, and the older document comes back with a blank line
 * wherever a clause had been added.
 */
function whollyRemoved(
  block: Paragraph,
  accept: boolean,
  filter: RevisionFilter | undefined,
): boolean {
  const removedKind: RevisionKind = accept ? 'del' : 'ins';
  if (block.children.length === 0) return false;
  return block.children.every((child) => {
    const n = child as unknown as Marked;
    return n.kind === removedKind && selected(n, filter);
  });
}

/**
 * Does applying this decision remove the paragraph's own mark?
 *
 * A paragraph mark is the thing that *ends* a paragraph, so removing one joins
 * the paragraph to the next. Accepting a deleted mark merges them, because the
 * author asked for the break to go; rejecting an inserted mark merges them too,
 * because the break was never agreed to. The other two cases simply drop the
 * record and leave the break alone.
 */
function markRemoved(
  block: Paragraph,
  accept: boolean,
  filter: RevisionFilter | undefined,
): boolean {
  const mark = block.pPr?.markRunProps as MarkRevisions | undefined;
  const revision = accept ? mark?.markDeleted : mark?.markInserted;
  return revision !== undefined && selected(revision as unknown as Marked, filter);
}

/** The paragraph without either revision on its mark. */
function withoutMarkRevisions(block: Paragraph, filter: RevisionFilter | undefined): Paragraph {
  const mark = block.pPr?.markRunProps as (MarkRevisions & Record<string, unknown>) | undefined;
  if (mark === undefined) return block;
  const keep: Record<string, unknown> = { ...mark };
  if (mark.markInserted !== undefined && selected(mark.markInserted as unknown as Marked, filter)) {
    delete keep['markInserted'];
  }
  if (mark.markDeleted !== undefined && selected(mark.markDeleted as unknown as Marked, filter)) {
    delete keep['markDeleted'];
  }
  const pPr = { ...block.pPr, markRunProps: keep };
  const { src: _dropped, ...rest } = block as Paragraph & { src?: unknown };
  return { ...rest, pPr } as Paragraph;
}

/**
 * Apply a decision to a `w:pPrChange`.
 *
 * The paragraph-level twin of the `rPrChange` case in `transformInline`, and it
 * works the same way: accepting keeps the properties as they are now and drops
 * the record, rejecting puts the previous ones back. `pPr` is replaced wholesale
 * rather than merged, because the record holds the old state in full - merging
 * would leave behind whatever the change removed.
 *
 * Two things survive a reject regardless, because they are not part of what a
 * paragraph-property change records: the paragraph mark's own `w:rPr` (which
 * carries its *own* revisions - see `markInserted`), and any nested change.
 */
function withoutParagraphPropsChange(
  block: Paragraph,
  accept: boolean,
  filter: RevisionFilter | undefined,
): Paragraph {
  const change = block.pPr?.pPrChange as RunPropsChangeLike | undefined;
  if (change === undefined) return block;
  if (!selected({ ...change, kind: 'format' } as unknown as Marked, filter)) return block;

  const current = block.pPr as Record<string, unknown>;
  const { pPrChange: _applied, ...withoutRecord } = current;
  const restored = accept ? withoutRecord : { ...((change.pPr ?? {}) as Record<string, unknown>) };

  // Carried across a reject: the mark's revisions are a separate decision.
  if (!accept && current['markRunProps'] !== undefined) {
    restored['markRunProps'] = current['markRunProps'];
  }

  const { src: _dropped, ...rest } = block as Paragraph & { src?: unknown };
  return { ...rest, pPr: restored } as Paragraph;
}

function transformBlocks(
  blocks: readonly BlockNode[],
  accept: boolean,
  filter: RevisionFilter | undefined,
): readonly BlockNode[] {
  let changed = false;
  const out: BlockNode[] = [];
  /** Content from paragraphs whose mark went, waiting to join the next one. */
  let pending: readonly InlineNode[] = [];

  for (const block of blocks) {
    if (block.kind === 'paragraph') {
      if (whollyRemoved(block, accept, filter)) {
        changed = true;
        continue;
      }
      const kids = transformInline(block.children, accept, filter);

      // Its mark is going, so this paragraph joins the next one: hold its
      // content and let the following paragraph take it. The *next*
      // paragraph's properties survive, which is what Word does — the mark
      // that remains is the one that decides how the joined text is styled.
      if (markRemoved(block, accept, filter)) {
        changed = true;
        pending = [...pending, ...kids];
        continue;
      }

      const carried = pending;
      pending = [];
      const cleaned = withoutParagraphPropsChange(withoutMarkRevisions(block, filter), accept, filter);
      const merged = carried.length === 0 ? kids : [...carried, ...kids];

      if (merged === block.children && cleaned === block) {
        out.push(block);
        continue;
      }
      changed = true;
      const { src: _dropped, ...rest } = cleaned as Paragraph & { src?: unknown };
      out.push({ ...rest, children: merged } as Paragraph);
      continue;
    }

    // A non-paragraph after a removed mark has nothing to merge into, so the
    // held content becomes a paragraph of its own rather than being dropped.
    if (pending.length > 0) {
      changed = true;
      out.push({ kind: 'paragraph', id: `${block.id}~merged`, children: pending } as Paragraph);
      pending = [];
    }
    const other = transformOther(block, accept, filter, () => (changed = true));
    if (other === null) {
      changed = true;
      continue;
    }
    out.push(other);
  }

  // A removed mark on the last paragraph has nothing following it to join.
  if (pending.length > 0) {
    changed = true;
    out.push({ kind: 'paragraph', id: 'merged~tail', children: pending } as Paragraph);
  }

  return changed ? out : blocks;
}

/**
 * Does applying this decision remove the row's own mark?
 *
 * The row-level twin of `markRemoved`. A row inserted or deleted as a whole is
 * recorded on `w:trPr`, not on anything inside it, so the row can be dropped
 * before its cells are ever walked for revisions of their own.
 */
function rowRemoved(
  row: TableRow,
  accept: boolean,
  filter: RevisionFilter | undefined,
): boolean {
  const trPr = row.trPr as
    | { rowInserted?: RevisionLike; rowDeleted?: RevisionLike }
    | undefined;
  const revision = accept ? trPr?.rowDeleted : trPr?.rowInserted;
  return revision !== undefined && selected(revision as unknown as Marked, filter);
}

/** The row without either revision on it, if it carried one that applies. */
function withoutRowRevision(row: TableRow, filter: RevisionFilter | undefined): TableRow {
  const trPr = row.trPr as
    | ({ rowInserted?: RevisionLike; rowDeleted?: RevisionLike } & Record<string, unknown>)
    | undefined;
  if (trPr === undefined) return row;
  const keep: Record<string, unknown> = { ...trPr };
  if (trPr.rowInserted !== undefined && selected(trPr.rowInserted as unknown as Marked, filter)) {
    delete keep['rowInserted'];
  }
  if (trPr.rowDeleted !== undefined && selected(trPr.rowDeleted as unknown as Marked, filter)) {
    delete keep['rowDeleted'];
  }
  if (keep === trPr) return row;
  return { ...row, trPr: keep } as TableRow;
}

/**
 * Apply a decision to a `w:trPrChange` or `w:tcPrChange`.
 *
 * The table-level twin of `withoutParagraphPropsChange`, and it works the same
 * way: accepting keeps the properties as they are now and drops the record,
 * rejecting puts the previous ones back wholesale rather than merging, because
 * the record holds the old state in full.
 *
 * The row's or cell's *own* insert/delete revisions survive a reject: whether
 * the row was added is a separate decision from whether its properties changed.
 */
function withoutPropsChange<T extends { [k: string]: unknown }>(
  props: T | undefined,
  changeKey: 'trPrChange' | 'tcPrChange',
  innerKey: 'trPr' | 'tcPr',
  keepKeys: readonly string[],
  accept: boolean,
  filter: RevisionFilter | undefined,
): T | undefined {
  if (props === undefined) return props;
  const change = props[changeKey] as (RevisionLike & { [k: string]: unknown }) | undefined;
  if (change === undefined) return props;
  if (!selected({ ...change, kind: 'format' } as unknown as Marked, filter)) return props;

  const { [changeKey]: _applied, ...withoutRecord } = props as Record<string, unknown>;
  const restored: Record<string, unknown> = accept
    ? withoutRecord
    : { ...((change[innerKey] ?? {}) as Record<string, unknown>) };

  // Carried across a reject: these are their own decisions, not part of what a
  // property change records.
  if (!accept) {
    for (const key of keepKeys) {
      if (props[key] !== undefined) restored[key] = props[key];
    }
  }
  return restored as T;
}

/**
 * Apply a decision to a block that is not a paragraph.
 *
 * Returns `null` when the block should be removed entirely. That happens to a
 * table whose every row was a tracked insertion now being rejected: dropping
 * the rows one at a time would leave `<w:tbl>` with no `<w:tr>` inside it,
 * which is invalid OOXML — `CT_Tbl` requires at least one row — and renders as
 * nothing at all. So the table goes with its last row rather than surviving as
 * debris nobody can see or select.
 *
 * **Known gap: does not descend into `contentControlBlock`.** A tracked change
 * inside a block-level content control's wrapped clauses survives accept/reject
 * untouched — safe (nothing is corrupted, the control and its content round-
 * trip as they were), but not correct. Real files hold zero block-level
 * `w:sdt` (`HANDOFF.md` §7.53), so there is nothing to regress-test this
 * against yet; doing it half-right without that evidence would be worse than
 * leaving it named, the same reasoning `TableCellProps.cellInserted` documents.
 */
function transformOther(
  block: BlockNode,
  accept: boolean,
  filter: RevisionFilter | undefined,
  markChanged: () => void,
): BlockNode | null {
  {
    if (block.kind === 'table') {
      const table = block as Table;
      let tableChanged = false;
      const rows: TableRow[] = [];
      for (const row of table.rows) {
        // A row inserted or deleted as a whole: accepting a deleted row drops
        // it, rejecting an inserted row drops it too — the mirror cases just
        // clear the record. Decided before descending into cells, the same
        // order `whollyRemoved` uses for a paragraph made entirely of one
        // revision.
        if (rowRemoved(row, accept, filter)) {
          tableChanged = true;
          continue;
        }
        const cleanedRow = withoutRowRevision(row, filter);
        const nextTrPr = withoutPropsChange(
          cleanedRow.trPr as Record<string, unknown> | undefined,
          'trPrChange',
          'trPr',
          ['rowInserted', 'rowDeleted'],
          accept,
          filter,
        );
        let rowChanged = cleanedRow !== row || nextTrPr !== cleanedRow.trPr;
        const cells: TableCell[] = cleanedRow.cells.map((cell) => {
          const nextTcPr = withoutPropsChange(
            cell.tcPr as Record<string, unknown> | undefined,
            'tcPrChange',
            'tcPr',
            ['cellInserted', 'cellDeleted'],
            accept,
            filter,
          );
          const kids = transformBlocks(cell.children, accept, filter);
          if (kids === cell.children && nextTcPr === cell.tcPr) return cell;
          rowChanged = true;
          const { src: _cellSrc, ...cellRest } = cell as TableCell & { src?: unknown };
          return { ...cellRest, children: kids, ...(nextTcPr === undefined ? {} : { tcPr: nextTcPr }) } as TableCell;
        });
        if (!rowChanged) {
          rows.push(row);
          continue;
        }
        tableChanged = true;
        const { src: _dropped, ...rest } = cleanedRow as TableRow & { src?: unknown };
        rows.push({ ...rest, cells, ...(nextTrPr === undefined ? {} : { trPr: nextTrPr }) } as TableRow);
      }
      if (!tableChanged) return block;
      markChanged();
      // Every row was removed, so there is no table left to speak of.
      if (rows.length === 0) return null;
      return { ...table, rows } as Table;
    }
    return block;
  }
}

/**
 * Accept revisions: insertions become ordinary text, deletions disappear.
 *
 * **A deleted paragraph mark does not merge paragraphs.** `w:del` inside
 * `w:pPr/w:rPr` means "this paragraph joins the next one when accepted", and
 * that is a different problem from unwrapping a run — which paragraph's
 * properties survive, what happens to a section break on the first. A paragraph
 * that is wholly a revision is still removed (see `whollyRemoved`); what is not
 * done is joining two paragraphs that both have content. Preserved on export
 * either way, so nothing is lost. Named rather than half-done: a merge that
 * silently picks the wrong `pPr` is worse than one that does not happen.
 */
export function acceptRevisions(
  blocks: readonly BlockNode[],
  filter?: RevisionFilter,
): readonly BlockNode[] {
  return transformBlocks(blocks, true, filter);
}

/** Reject revisions: insertions disappear, deletions come back as ordinary text. */
export function rejectRevisions(
  blocks: readonly BlockNode[],
  filter?: RevisionFilter,
): readonly BlockNode[] {
  return transformBlocks(blocks, false, filter);
}

/** The document as it would read with every change accepted, for comparison. */
export const finalText = (blocks: readonly BlockNode[]): string => plainText(acceptRevisions(blocks));

/** The document as it read before any change, for comparison. */
export const originalText = (blocks: readonly BlockNode[]): string =>
  plainText(rejectRevisions(blocks));

function plainText(blocks: readonly BlockNode[]): string {
  const parts: string[] = [];
  const visit = (list: readonly BlockNode[]): void => {
    for (const block of list) {
      if (block.kind === 'paragraph') parts.push(textOf(block.children));
      else if (block.kind === 'table') {
        for (const row of (block as Table).rows) for (const cell of row.cells) visit(cell.children);
      } else if (block.kind === 'contentControlBlock') visit(block.children);
    }
  };
  visit(blocks);
  return parts.join('\n');
}

/**
 * Table column geometry.
 *
 * Lives here rather than in the measurer because measurement and rendering have
 * to agree on it exactly. When they disagree the failure is silent and
 * confusing: the paginator reserves space for a table that draws at a different
 * height, so pages break in the wrong places and the content looks fine on each
 * page individually. One definition, used by both.
 */

import type { Table, TableCell, TableWidth, Twip } from '@agmx/ooxml-model';

/**
 * One cell-margin edge in twips, or undefined to fall back to Word's default.
 *
 * The edges are `CT_TblWidth`, so the number lives under `dxa` and only when
 * the type says so. `nil` means an explicit zero, which is not the same as
 * absent — absent means "use the default", and collapsing the two would silently
 * widen every cell that asked for no padding at all.
 */
export function cellMarginTwips(edge: TableWidth | undefined): number | undefined {
  if (edge === undefined) return undefined;
  if (edge.type === 'nil') return 0;
  return edge.dxa?.value;
}

/** Word's default cell padding, in twips (0.075in per side). */
export const DEFAULT_CELL_MARGIN = 108;

/** Floor for a usable text column, so degenerate grids cannot divide by zero. */
export const MIN_CELL_WIDTH = 120;

/**
 * Resolve column widths for a table, in twips.
 *
 * `w:tblGrid` is authoritative when present. It is expressed in absolute twips
 * that may not sum to the available width — Word tolerates that and scales — so
 * the grid is normalised to fit rather than trusted blindly, which keeps a table
 * declared for Letter from overflowing an A4 page.
 *
 * Falls back to equal division only when there is no grid at all.
 */
export function columnWidths(table: Table, availableWidth: Twip): number[] {
  const declared = table.grid.map((g) => g.value);
  const columnCount = declared.length > 0 ? declared.length : maxCellsInAnyRow(table);
  if (columnCount === 0) return [];

  if (declared.length === 0) {
    return new Array<number>(columnCount).fill(Math.floor(availableWidth / columnCount));
  }

  const total = declared.reduce((a, b) => a + b, 0);
  if (total <= 0) {
    return new Array<number>(columnCount).fill(Math.floor(availableWidth / columnCount));
  }

  // A table narrower than the page keeps its declared width — that is a
  // deliberate layout choice by the author, not something to stretch away.
  // Only over-wide grids are scaled down to fit.
  if (total <= availableWidth) return declared;

  const scale = availableWidth / total;
  return declared.map((w) => Math.max(MIN_CELL_WIDTH, Math.floor(w * scale)));
}

/** Usable text width inside a cell, after grid span, explicit width, and padding. */
export function cellTextWidth(
  cell: TableCell,
  table: Table,
  widths: readonly number[],
  columnIndex: number,
  availableWidth: Twip,
): number {
  const span = Math.max(1, cell.tcPr?.gridSpan ?? 1);

  let width = 0;
  for (let i = 0; i < span; i++) width += widths[columnIndex + i] ?? 0;

  const declared = cell.tcPr?.width;
  if (declared?.type === 'dxa' && declared.dxa !== undefined) width = declared.dxa.value;
  else if (declared?.type === 'pct' && declared.pct !== undefined) {
    width = (declared.pct.value / 5000) * availableWidth;
  }

  const margins = cell.tcPr?.margins ?? table.tblPr?.cellMargins;
  const padStart = cellMarginTwips(margins?.start) ?? DEFAULT_CELL_MARGIN;
  const padEnd = cellMarginTwips(margins?.end) ?? DEFAULT_CELL_MARGIN;

  return Math.max(MIN_CELL_WIDTH, width - padStart - padEnd);
}

function maxCellsInAnyRow(table: Table): number {
  let n = 0;
  for (const row of table.rows) {
    let cells = 0;
    for (const cell of row.cells) cells += Math.max(1, cell.tcPr?.gridSpan ?? 1);
    if (cells > n) n = cells;
  }
  return n;
}

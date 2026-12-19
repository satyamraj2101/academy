import { describe, expect, it } from 'vitest';
import type { Table, TableCell, Twip } from '@agmx/ooxml-model';
import { cellTextWidth, columnWidths, DEFAULT_CELL_MARGIN } from './table.js';

const twips = (n: number): Twip => n as Twip;

function makeTable(grid: number[], cells: TableCell[] = []): Table {
  return {
    kind: 'table',
    id: 'tbl1',
    grid: grid.map((w) => ({ value: twips(w) })),
    rows: [{ kind: 'tableRow', id: 'tr1', cells }],
  };
}

const cell = (tcPr?: TableCell['tcPr']): TableCell => ({
  kind: 'tableCell',
  id: 'tc',
  children: [],
  ...(tcPr === undefined ? {} : { tcPr }),
});

describe('columnWidths', () => {
  it('uses the declared grid rather than dividing evenly', () => {
    // The bug this exists to prevent: real contract tables are lopsided — a
    // narrow label column beside a wide clause column. Dividing the page evenly
    // made the wide column wrap far more than it really does, so rows measured
    // much taller than they drew and the paginator broke pages that were only
    // a tenth full.
    expect(columnWidths(makeTable([1000, 8000]), twips(9360))).toEqual([1000, 8000]);
  });

  it('leaves a table narrower than the page at its declared width', () => {
    // A narrow table is the author's choice, not something to stretch to fit.
    expect(columnWidths(makeTable([2000, 2000]), twips(9360))).toEqual([2000, 2000]);
  });

  it('scales an over-wide grid down to fit the page', () => {
    // A table laid out for Letter must not overflow an A4 page.
    const widths = columnWidths(makeTable([8000, 8000]), twips(9360));
    const total = widths.reduce((a, b) => a + b, 0);
    expect(total).toBeLessThanOrEqual(9360);
    expect(widths[0]).toBe(widths[1]);
  });

  it('falls back to equal division only when there is no grid', () => {
    const noGrid = makeTable([], [cell(), cell(), cell()]);
    expect(columnWidths(noGrid, twips(9000))).toEqual([3000, 3000, 3000]);
  });

  it('counts gridSpan when inferring column count without a grid', () => {
    const spanned = makeTable([], [cell({ gridSpan: 3 })]);
    expect(columnWidths(spanned, twips(9000))).toHaveLength(3);
  });

  it('survives a degenerate grid of zeroes without dividing by zero', () => {
    const widths = columnWidths(makeTable([0, 0]), twips(9000));
    expect(widths).toEqual([4500, 4500]);
  });

  it('returns nothing for a table with no columns at all', () => {
    expect(columnWidths(makeTable([]), twips(9000))).toEqual([]);
  });
});

describe('cellTextWidth', () => {
  const table = makeTable([2000, 3000, 4000]);
  const widths = columnWidths(table, twips(9360));

  it('subtracts default cell padding from the column width', () => {
    expect(cellTextWidth(cell(), table, widths, 0, twips(9360))).toBe(
      2000 - DEFAULT_CELL_MARGIN * 2,
    );
  });

  it('sums the columns a merged cell spans', () => {
    expect(cellTextWidth(cell({ gridSpan: 2 }), table, widths, 0, twips(9360))).toBe(
      5000 - DEFAULT_CELL_MARGIN * 2,
    );
  });

  it('lets an explicit dxa width override the grid', () => {
    const explicit = cell({ width: { type: 'dxa', dxa: { value: twips(1500) } } });
    expect(cellTextWidth(explicit, table, widths, 0, twips(9360))).toBe(
      1500 - DEFAULT_CELL_MARGIN * 2,
    );
  });

  it('resolves a percentage width against the available width', () => {
    // w:tcW type="pct" counts fiftieths of a percent, so 2500 is 50%.
    const pct = cell({ width: { type: 'pct', pct: { value: 2500 as never } } });
    expect(cellTextWidth(pct, table, widths, 0, twips(9360))).toBe(
      9360 / 2 - DEFAULT_CELL_MARGIN * 2,
    );
  });

  it('honours explicit cell margins over the default', () => {
    // Each edge is a CT_TblWidth, matching what real files write. This fixture
    // previously used a bare `{ value }`, which no document could ever produce
    // - the field was dead in the model, so nothing caught the mismatch.
    const padded = cell({
      margins: {
        start: { type: 'dxa', dxa: { value: twips(500) } },
        end: { type: 'dxa', dxa: { value: twips(500) } },
      },
    });
    expect(cellTextWidth(padded, table, widths, 0, twips(9360))).toBe(2000 - 1000);
  });

  it('treats an explicit nil margin as zero, not as absent', () => {
    const none = cell({ margins: { start: { type: 'nil' }, end: { type: 'nil' } } });
    expect(cellTextWidth(none, table, widths, 0, twips(9360))).toBe(2000);
  });

  it('never returns a width below the usable floor', () => {
    const tiny = makeTable([50]);
    const w = columnWidths(tiny, twips(9360));
    expect(cellTextWidth(cell(), tiny, w, 0, twips(9360))).toBeGreaterThan(0);
  });
});

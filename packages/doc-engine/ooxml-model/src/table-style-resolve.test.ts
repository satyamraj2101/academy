import { describe, expect, it } from 'vitest';
import type { Style, StyleRegistry, Table, TableCell, TableStyleOverlay, TblLook } from './ast.js';
import { resolveTableCellFormatting, type TableCellPosition } from './resolve.js';

function registry(styles: Style[]): StyleRegistry {
  return {
    docDefaults: {},
    styles: Object.fromEntries(styles.map((s) => [s.styleId, s])),
  };
}

function tableStyle(
  styleId: string,
  opts: {
    readonly basedOn?: string;
    readonly shading?: string;
    readonly rowBandSize?: number;
    readonly colBandSize?: number;
    readonly overlays?: readonly TableStyleOverlay[];
  } = {},
): Style {
  return {
    styleId,
    type: 'table',
    ...(opts.basedOn === undefined ? {} : { basedOn: opts.basedOn }),
    tblPr: {
      ...(opts.shading === undefined ? {} : { shading: { fill: opts.shading } }),
      ...(opts.rowBandSize === undefined ? {} : { rowBandSize: opts.rowBandSize }),
      ...(opts.colBandSize === undefined ? {} : { colBandSize: opts.colBandSize }),
    },
    ...(opts.overlays === undefined ? {} : { tblStylePr: opts.overlays }),
  };
}

function overlay(type: TableStyleOverlay['type'], fill: string): TableStyleOverlay {
  return { type, tcPr: { shading: { fill } } };
}

function table(styleId: string | undefined, tblLook: TblLook | undefined): Table {
  return {
    kind: 'table',
    id: 't1',
    grid: [],
    rows: [],
    tblPr: { ...(styleId === undefined ? {} : { styleId }), ...(tblLook === undefined ? {} : { tblLook }) },
  };
}

function cell(shading?: string): TableCell {
  return {
    kind: 'tableCell',
    id: 'c1',
    children: [],
    ...(shading === undefined ? {} : { tcPr: { shading: { fill: shading } } }),
  };
}

const pos = (overrides: Partial<TableCellPosition> = {}): TableCellPosition => ({
  rowIndex: 1,
  rowCount: 3,
  columnIndex: 1,
  columnCount: 3,
  ...overrides,
});

describe('resolveTableCellFormatting', () => {
  it('resolves nothing when the table names no style and the cell has no direct formatting', () => {
    const reg = registry([]);
    const result = resolveTableCellFormatting({ styles: reg }, table(undefined, undefined), cell(), pos());
    expect(result.shading).toBeUndefined();
  });

  it("applies the style's own base tblPr shading (wholeTable look) when nothing more specific overrides it", () => {
    const reg = registry([tableStyle('S1', { shading: 'DDDDDD' })]);
    const result = resolveTableCellFormatting({ styles: reg }, table('S1', {}), cell(), pos());
    expect(result.shading?.fill).toBe('DDDDDD');
  });

  it('direct cell shading always wins over the style', () => {
    const reg = registry([tableStyle('S1', { shading: 'DDDDDD' })]);
    const result = resolveTableCellFormatting({ styles: reg }, table('S1', {}), cell('FF0000'), pos());
    expect(result.shading?.fill).toBe('FF0000');
  });

  it('applies a firstRow overlay only when tblLook.firstRow is set AND the cell is in row 0', () => {
    const reg = registry([
      tableStyle('S1', { overlays: [overlay('firstRow', '4F81BD')] }),
    ]);
    const inFirstRow = pos({ rowIndex: 0 });
    const notFirstRow = pos({ rowIndex: 1 });

    expect(
      resolveTableCellFormatting({ styles: reg }, table('S1', { firstRow: true }), cell(), inFirstRow).shading?.fill,
    ).toBe('4F81BD');
    // Same row, but the table's own tblLook doesn't request the overlay.
    expect(
      resolveTableCellFormatting({ styles: reg }, table('S1', { firstRow: false }), cell(), inFirstRow).shading
        ?.fill,
    ).toBeUndefined();
    // tblLook requests it, but this cell isn't in the first row.
    expect(
      resolveTableCellFormatting({ styles: reg }, table('S1', { firstRow: true }), cell(), notFirstRow).shading
        ?.fill,
    ).toBeUndefined();
  });

  it('applies lastRow/firstCol/lastCol overlays symmetrically', () => {
    const reg = registry([
      tableStyle('S1', {
        overlays: [overlay('lastRow', 'A00000'), overlay('firstCol', 'B00000'), overlay('lastCol', 'C00000')],
      }),
    ]);
    const tblLook = { lastRow: true, firstColumn: true, lastColumn: true };

    expect(
      resolveTableCellFormatting({ styles: reg }, table('S1', tblLook), cell(), pos({ rowIndex: 2, rowCount: 3 }))
        .shading?.fill,
    ).toBe('A00000');
    expect(
      resolveTableCellFormatting(
        { styles: reg },
        table('S1', tblLook),
        cell(),
        pos({ rowIndex: 1, columnIndex: 0 }),
      ).shading?.fill,
    ).toBe('B00000');
    expect(
      resolveTableCellFormatting(
        { styles: reg },
        table('S1', tblLook),
        cell(),
        pos({ rowIndex: 1, columnIndex: 2, columnCount: 3 }),
      ).shading?.fill,
    ).toBe('C00000');
  });

  it('a corner cell (first row AND first column) resolves the nwCell overlay, not just firstRow or firstCol alone', () => {
    const reg = registry([
      tableStyle('S1', {
        overlays: [overlay('firstRow', 'ROW'), overlay('firstCol', 'COL'), overlay('nwCell', 'CORNER')],
      }),
    ]);
    const tblLook = { firstRow: true, firstColumn: true };
    const topLeft = pos({ rowIndex: 0, columnIndex: 0 });

    // Applied in ascending precedence with corners last, so the corner overlay wins.
    expect(resolveTableCellFormatting({ styles: reg }, table('S1', tblLook), cell(), topLeft).shading?.fill).toBe(
      'CORNER',
    );
  });

  it('bands rows in alternating pairs, respecting rowBandSize, and honors noHBand', () => {
    const reg = registry([
      tableStyle('S1', { overlays: [overlay('band1Horz', 'ODD'), overlay('band2Horz', 'EVEN')] }),
    ]);

    expect(
      resolveTableCellFormatting({ styles: reg }, table('S1', {}), cell(), pos({ rowIndex: 0 })).shading?.fill,
    ).toBe('ODD');
    expect(
      resolveTableCellFormatting({ styles: reg }, table('S1', {}), cell(), pos({ rowIndex: 1 })).shading?.fill,
    ).toBe('EVEN');
    expect(
      resolveTableCellFormatting({ styles: reg }, table('S1', { noHBand: true }), cell(), pos({ rowIndex: 1 }))
        .shading?.fill,
    ).toBeUndefined();
  });

  it('respects a custom rowBandSize (e.g. 2 rows per stripe)', () => {
    const reg = registry([
      tableStyle('S1', {
        rowBandSize: 2,
        overlays: [overlay('band1Horz', 'ODD'), overlay('band2Horz', 'EVEN')],
      }),
    ]);

    expect(
      resolveTableCellFormatting({ styles: reg }, table('S1', {}), cell(), pos({ rowIndex: 0 })).shading?.fill,
    ).toBe('ODD');
    expect(
      resolveTableCellFormatting({ styles: reg }, table('S1', {}), cell(), pos({ rowIndex: 1 })).shading?.fill,
    ).toBe('ODD');
    expect(
      resolveTableCellFormatting({ styles: reg }, table('S1', {}), cell(), pos({ rowIndex: 2 })).shading?.fill,
    ).toBe('EVEN');
  });

  it("a descendant style's overlay overrides its ancestor's, same precedence as every other style cascade in this file", () => {
    const reg = registry([
      tableStyle('Base', { overlays: [overlay('firstRow', 'BASE')] }),
      tableStyle('Child', { basedOn: 'Base', overlays: [overlay('firstRow', 'CHILD')] }),
    ]);
    const result = resolveTableCellFormatting(
      { styles: reg },
      table('Child', { firstRow: true }),
      cell(),
      pos({ rowIndex: 0 }),
    );
    expect(result.shading?.fill).toBe('CHILD');
  });
});

import { describe, expect, it } from 'vitest';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { schema } from '@agmx/pm-schema';
import { insertColumn, distributeColumns, splitTable, setTableBorders, insertTable, mergeCells, splitCells, deleteColumn, sortTable } from './tables';
import { twips, dxaWidth } from '@agmx/ooxml-model';
import { pmToAst } from '@agmx/pm-schema';
import { emitBodyXml } from '@agmx/ooxml-serialize';
import { rejectRevisions, acceptRevisions } from '@agmx/redline';

describe('insertColumn', () => {
  it('assigns a numeric gridSpan to the new cell, not an object', () => {
    // We construct a simple table where the first row has a cell with gridSpan 2.
    // ProseMirror table nodes usually require tr -> tc -> p.
    const doc = schema.node('doc', null, [
      schema.node('table', { ooxml: {} }, [
        schema.node('tableRow', { ooxml: {} }, [
          schema.node('tableCell', { ooxml: { tcPr: { gridSpan: 2 } } }, [
            schema.node('paragraph', null, [])
          ])
        ])
      ])
    ]);

    const state = EditorState.create({
      doc,
      // Select inside the first cell
      selection: TextSelection.create(doc, 4)
    });

    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => { trOut = tr; };

    // Call insertColumn
    insertColumn('left')(state, dispatch);

    expect(trOut).not.toBeNull();
    const newDoc = trOut!.doc;

    // The new cell should be inserted.
    const row = newDoc.firstChild!.firstChild!;
    expect(row.childCount).toBe(2);

    const newCell = row.child(1);

    // Verify the new cell's gridSpan is exactly 2 (a number), not an object.
    const newOoxml = (newCell.attrs['ooxml'] as Record<string, unknown>) || {};
    const newTcPr = (newOoxml['tcPr'] as Record<string, unknown>) || {};
    expect(typeof newTcPr['gridSpan']).toBe('number');
    expect(newTcPr['gridSpan']).toBe(2);
  });

  it('records cellInserted when tracked', () => {
    const doc = schema.node('doc', null, [
      schema.node('table', { ooxml: {} }, [
        schema.node('tableRow', { ooxml: {} }, [
          schema.node('tableCell', { ooxml: {} }, [schema.node('paragraph', null, [])])
        ])
      ])
    ]);

    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) });
    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => { trOut = tr; };

    const result = insertColumn('right', { author: 'x', date: '2020-01-01T00:00:00Z' })(state, dispatch);

    expect(result).toBe(true);
    expect(trOut).not.toBeNull();
    
    const newDoc = trOut!.doc;
    const row = newDoc.firstChild!.firstChild!;
    expect(row.childCount).toBe(2);
    
    // The newly inserted cell (at index 1) should have cellInserted
    const newCell = row.child(1);
    const newOoxml = (newCell.attrs['ooxml'] as Record<string, unknown>) || {};
    const newTcPr = (newOoxml['tcPr'] as Record<string, unknown>) || {};
    expect(newTcPr['cellInserted']).toMatchObject({
      author: 'x',
      date: '2020-01-01T00:00:00Z'
    });
  });
});

describe('deleteColumn', () => {
  it('marks cellDeleted and does not remove cell when tracked', () => {
    const doc = schema.node('doc', null, [
      schema.node('table', { ooxml: {} }, [
        schema.node('tableRow', { ooxml: {} }, [
          schema.node('tableCell', { ooxml: {} }, [schema.node('paragraph', null, [])]),
          schema.node('tableCell', { ooxml: {} }, [schema.node('paragraph', null, [])])
        ])
      ])
    ]);

    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) });
    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => { trOut = tr; };

    const result = deleteColumn({ author: 'x', date: '2020-01-01T00:00:00Z' })(state, dispatch);

    expect(result).toBe(true);
    expect(trOut).not.toBeNull();
    
    const newDoc = trOut!.doc;
    const row = newDoc.firstChild!.firstChild!;
    // Cell count should be unchanged because it's only marked deleted
    expect(row.childCount).toBe(2);
    
    // The first cell (at index 0) should be marked cellDeleted
    const deletedCell = row.child(0);
    const deletedOoxml = (deletedCell.attrs['ooxml'] as Record<string, unknown>) || {};
    const deletedTcPr = (deletedOoxml['tcPr'] as Record<string, unknown>) || {};
    expect(deletedTcPr['cellDeleted']).toMatchObject({
      author: 'x',
      date: '2020-01-01T00:00:00Z'
    });
  });

  it('accept/reject does not remove the cell or clear the record', () => {
    const doc = schema.node('doc', null, [
      schema.node('table', { ooxml: {} }, [
        schema.node('tableRow', { ooxml: {} }, [
          schema.node('tableCell', { ooxml: {} }, [schema.node('paragraph', null, [])]),
          schema.node('tableCell', { ooxml: {} }, [schema.node('paragraph', null, [])])
        ])
      ])
    ]);

    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) });
    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => { trOut = tr; };
    deleteColumn({ author: 'x', date: '2020-01-01T00:00:00Z' })(state, dispatch);

    // Convert ProseMirror doc to AST
    const astBlocks = pmToAst(trOut!.doc);
    
    // Run acceptRevisions
    const acceptedBlocks = acceptRevisions(astBlocks);
    
    const table = acceptedBlocks[0] as any;
    const row = table.rows[0];
    
    // Cell is still there
    expect(row.cells.length).toBe(2);
    // cellDeleted record is still there
    expect(row.cells[0].tcPr.cellDeleted).toMatchObject({ author: 'x' });
  });
});

describe('distributeColumns', () => {
  it('rewrites tblGrid and all tcW evenly across cells, respecting gridSpan, and emits valid XML', () => {
    const doc = schema.node('doc', null, [
      schema.node('table', { ooxml: { grid: [twips(5000), twips(1000), twips(3000)] } }, [
        schema.node('tableRow', { ooxml: {} }, [
          schema.node('tableCell', { ooxml: { tcPr: { gridSpan: 1, width: dxaWidth(5000) } } }, [schema.node('paragraph', null, [])]),
          schema.node('tableCell', { ooxml: { tcPr: { gridSpan: 2, width: dxaWidth(4000) } } }, [schema.node('paragraph', null, [])])
        ])
      ])
    ]);

    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 5) });
    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => { trOut = tr; };

    distributeColumns()(state, dispatch);

    expect(trOut).not.toBeNull();
    const newDoc = trOut!.doc;
    const table = newDoc.firstChild!;
    const grid = (table.attrs['ooxml'].grid as any[]);
    
    // Total was 9000. 3 columns = 3000 each.
    expect(grid[0].value).toBe(3000);
    expect(grid[1].value).toBe(3000);
    expect(grid[2].value).toBe(3000);
    
    const row = table.firstChild!;
    const cell1TcPr = row.child(0).attrs['ooxml'].tcPr;
    const cell2TcPr = row.child(1).attrs['ooxml'].tcPr;
    
    // Cell 1 has gridSpan 1 = 3000
    expect(cell1TcPr.width.dxa.value).toBe(3000);
    // Cell 2 has gridSpan 2 = 6000
    expect(cell2TcPr.width.dxa.value).toBe(6000);

    // Verify through the emitter
    const blocks = pmToAst(newDoc);
    const xml = emitBodyXml({ kind: 'body', id: 'b', children: blocks }, { preferSource: false });
    
    expect(xml).toContain('<w:gridCol w:w="3000"/>');
    expect(xml).toContain('<w:tcW w:w="3000" w:type="dxa"/>');
    expect(xml).toContain('<w:tcW w:w="6000" w:type="dxa"/>');
    expect(xml).not.toContain('NaN');
  });
});

describe('splitTable', () => {
  it('splits table into two tables separated by an empty paragraph', () => {
    const doc = schema.node('doc', null, [
      schema.node('table', { ooxml: {} }, [
        schema.node('tableRow', { ooxml: {} }, [schema.node('tableCell', { ooxml: {} }, [schema.node('paragraph', null, [])])]),
        schema.node('tableRow', { ooxml: {} }, [schema.node('tableCell', { ooxml: {} }, [schema.node('paragraph', null, [])])])
      ])
    ]);

    // Position 11 is inside the second row's empty paragraph
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 11) });
    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => { trOut = tr; };

    splitTable()(state, dispatch);

    expect(trOut).not.toBeNull();
    const newDoc = trOut!.doc;
    
    expect(newDoc.childCount).toBe(3);
    expect(newDoc.child(0).type.name).toBe('table');
    expect(newDoc.child(0).childCount).toBe(1); // first row
    
    expect(newDoc.child(1).type.name).toBe('paragraph');
    
    expect(newDoc.child(2).type.name).toBe('table');
    expect(newDoc.child(2).childCount).toBe(1); // second row
  });
});

describe('setTableBorders', () => {
  it('sets borders and emits valid XML without NaN', () => {
    const doc = schema.node('doc', null, [
      schema.node('table', { ooxml: { tblPr: {}, grid: [] } }, [
        schema.node('tableRow', { ooxml: {} }, [schema.node('tableCell', { ooxml: {} }, [schema.node('paragraph', null, [])])])
      ])
    ]);

    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) });
    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => { trOut = tr; };

    const borders = {
      top: { style: 'single', size: { value: 4 }, color: 'auto' },
      bottom: { style: 'single', size: { value: 4 }, color: 'auto' },
      start: { style: 'single', size: { value: 4 }, color: 'auto' },
      end: { style: 'single', size: { value: 4 }, color: 'auto' }
    };
    
    setTableBorders(borders)(state, dispatch);
    expect(trOut).not.toBeNull();
    
    const blocks = pmToAst(trOut!.doc);
    const xml = emitBodyXml({ kind: 'body', id: 'b', children: blocks }, { preferSource: false });
    
    expect(xml).toContain('<w:top w:val="single" w:sz="4" w:color="auto"/>');
    expect(xml).not.toContain('NaN');
  });
});

describe('insertTable', () => {
  it('inserts a fully modelled table after the current block with valid XML', () => {
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [
        schema.text('Hello')
      ])
    ]);
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 3) });
    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => { trOut = tr; };

    // We pass tracking information to check row inserted markup
    const ctx = {
      tracked: { author: 'Tester', date: '2026-07-30T00:00:00Z' }
    };
    
    insertTable(3, 2, ctx)(state, dispatch);

    expect(trOut).not.toBeNull();
    const newDoc = trOut!.doc;
    
    // Original paragraph is preserved, then table, then trailing paragraph
    expect(newDoc.childCount).toBe(3);
    expect(newDoc.child(0).type.name).toBe('paragraph');
    
    const table = newDoc.child(1);
    expect(table.type.name).toBe('table');
    expect(table.childCount).toBe(3); // 3 rows
    expect(table.child(0).childCount).toBe(2); // 2 cols
    
    // Last child is the empty trailing paragraph
    expect(newDoc.child(2).type.name).toBe('paragraph');

    // XML verification
    const blocks = pmToAst(newDoc);
    const xml = emitBodyXml({ kind: 'body', id: 'b', children: blocks }, { preferSource: false });

    // Output doesn't contain NaN
    expect(xml).not.toContain('NaN');
    // Output has exactly 2 gridCol for 2 columns
    expect(xml.match(/<w:gridCol/g)).toHaveLength(2);
    // Output has tcW
    expect(xml).toContain('<w:tcW');
    // Output has tblBorders
    expect(xml).toContain('<w:tblBorders');
    // No empty cells
    expect(xml).not.toMatch(/<w:tc>\s*<\/w:tc>/);
    
    // 12240 - 2880 = 9360. 9360 / 2 = 4680.
    expect(xml).toContain('w:w="4680"');
    
    // Tracking on means each row has w:ins
    expect(xml.match(/<w:ins /g)).toHaveLength(3); // 3 rows
    
    // Blanked guard against adjacent tables
    expect(xml).not.toMatch(/<\/w:tbl>\s*<w:tbl/);
    
    // Test the tracking chain: insert marks the rows, redline resolves them, table disappears
    expect(rejectRevisions(blocks).filter((b) => b.kind === 'table')).toHaveLength(0);
  });

  it('inserts a separating paragraph when called from inside an existing table', () => {
    // `grid` is required on `Table`, not optional - a table without one is not a
    // table, and the emitter is right to refuse it. The fixture has to be a
    // document the engine could actually have produced.
    const doc = schema.node('doc', null, [
      schema.node('table', { ooxml: { grid: [{ value: 2000 }] } }, [
        schema.node('tableRow', { ooxml: {} }, [
          schema.node('tableCell', { ooxml: {} }, [
            schema.node('paragraph', null, [schema.text('Inside table')])
          ])
        ])
      ])
    ]);
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 5) });
    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => { trOut = tr; };

    const ctx = {};
    insertTable(2, 2, ctx)(state, dispatch);

    expect(trOut).not.toBeNull();
    const newDoc = trOut!.doc;
    
    // Existing table, empty paragraph, new table, empty paragraph
    expect(newDoc.childCount).toBe(4);
    expect(newDoc.child(0).type.name).toBe('table');
    expect(newDoc.child(1).type.name).toBe('paragraph');
    expect(newDoc.child(2).type.name).toBe('table');
    expect(newDoc.child(3).type.name).toBe('paragraph');

    const blocks = pmToAst(newDoc);
    const xml = emitBodyXml({ kind: 'body', id: 'b', children: blocks }, { preferSource: false });
    
    // Ensures Word won't merge the tables on open
    expect(xml).not.toMatch(/<\/w:tbl>\s*<w:tbl/);
  });
});

describe('mergeCells', () => {
  it('horizontally merges adjacent cells and sums width', () => {
    const doc = schema.node('doc', null, [
      schema.node('table', { ooxml: { grid: [twips(1000), twips(1000)] } }, [
        schema.node('tableRow', { ooxml: {} }, [
          schema.node('tableCell', { ooxml: { id: 'tc1', tcPr: { width: dxaWidth(1000) } } }, [schema.node('paragraph', null, [schema.text('A')])]),
          schema.node('tableCell', { ooxml: { id: 'tc2', tcPr: { width: dxaWidth(1000) } } }, [schema.node('paragraph', null, [schema.text('B')])])
        ])
      ])
    ]);

    // Select across both cells (position 3 inside cell 1, to position 11 inside cell 2)
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 3, 11) });
    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => { trOut = tr; };

    mergeCells()(state, dispatch);

    expect(trOut).not.toBeNull();
    const newDoc = trOut!.doc;
    const row = newDoc.firstChild!.firstChild!;
    
    // Should be exactly 1 cell left
    expect(row.childCount).toBe(1);
    const cell = row.child(0);
    const tcPr = cell.attrs['ooxml'].tcPr;
    
    expect(tcPr.gridSpan).toBe(2);
    expect(tcPr.width.dxa.value).toBe(2000);
    
    // Verify contents are concatenated
    expect(cell.textContent).toBe('AB');
    
    const blocks = pmToAst(newDoc);
    const xml = emitBodyXml({ kind: 'body', id: 'b', children: blocks }, { preferSource: false });
    expect(xml).toContain('w:gridSpan w:val="2"');
    expect(xml).not.toContain('NaN');
  });

  it('vertically merges cells in the same column', () => {
    const doc = schema.node('doc', null, [
      schema.node('table', { ooxml: { grid: [twips(1000)] } }, [
        schema.node('tableRow', { ooxml: {} }, [schema.node('tableCell', { ooxml: { id: 'tc1', tcPr: { width: dxaWidth(1000) } } }, [schema.node('paragraph', null, [])])]),
        schema.node('tableRow', { ooxml: {} }, [schema.node('tableCell', { ooxml: { id: 'tc2', tcPr: { width: dxaWidth(1000) } } }, [schema.node('paragraph', null, [])])])
      ])
    ]);

    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 3, 11) });
    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => { trOut = tr; };

    mergeCells()(state, dispatch);

    expect(trOut).not.toBeNull();
    const newDoc = trOut!.doc;
    const table = newDoc.firstChild!;
    
    expect(table.childCount).toBe(2); // Still 2 rows
    
    const tcPr1 = table.child(0).child(0).attrs['ooxml'].tcPr;
    const tcPr2 = table.child(1).child(0).attrs['ooxml'].tcPr;
    
    expect(tcPr1.vMerge).toBe('restart');
    expect(tcPr2.vMerge).toBe('continue');
    
    const blocks = pmToAst(newDoc);
    const xml = emitBodyXml({ kind: 'body', id: 'b', children: blocks }, { preferSource: false });
    expect(xml).toContain('w:vMerge w:val="restart"');
    expect(xml).toContain('<w:vMerge/>');
    expect(xml).not.toContain('NaN');
  });

  it('executes without tracking failure when tracked is provided', () => {
    const doc = schema.node('doc', null, [
      schema.node('table', { ooxml: { grid: [twips(1000), twips(1000)] } }, [
        schema.node('tableRow', { ooxml: {} }, [
          schema.node('tableCell', { ooxml: { id: 'tc1', tcPr: { width: dxaWidth(1000) } } }, [schema.node('paragraph', null, [schema.text('A')])]),
          schema.node('tableCell', { ooxml: { id: 'tc2', tcPr: { width: dxaWidth(1000) } } }, [schema.node('paragraph', null, [schema.text('B')])])
        ])
      ])
    ]);

    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 3, 11) });
    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => { trOut = tr; };

    const result = mergeCells({ author: 'x', date: '2020-01-01T00:00:00Z' })(state, dispatch);

    expect(result).toBe(true);
    expect(trOut).not.toBeNull();
  });
});

describe('splitCells', () => {
  it('splits horizontally merged cell and assigns fresh ids', () => {
    const doc = schema.node('doc', null, [
      schema.node('table', { ooxml: { grid: [twips(1000), twips(1000)] } }, [
        schema.node('tableRow', { ooxml: {} }, [
          schema.node('tableCell', { ooxml: { tcPr: { gridSpan: 2, width: dxaWidth(2000) } } }, [schema.node('paragraph', null, [])])
        ])
      ])
    ]);

    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) });
    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => { trOut = tr; };

    splitCells()(state, dispatch);

    expect(trOut).not.toBeNull();
    const newDoc = trOut!.doc;
    const row = newDoc.firstChild!.firstChild!;
    
    expect(row.childCount).toBe(2);
    const cell1 = row.child(0);
    const cell2 = row.child(1);
    
    expect(cell1.attrs['ooxml'].tcPr.gridSpan).toBeUndefined();
    expect(cell2.attrs['ooxml'].tcPr.gridSpan).toBeUndefined();
    
    expect(cell1.attrs['ooxml'].tcPr.width.dxa.value).toBe(1000);
    expect(cell2.attrs['ooxml'].tcPr.width.dxa.value).toBe(1000);
    
    // Ensure fresh id
    expect(typeof cell2.attrs['ooxml'].id).toBe('string');
    expect(cell2.attrs['ooxml'].id.startsWith('~')).toBe(true);

    const blocks = pmToAst(newDoc);
    const xml = emitBodyXml({ kind: 'body', id: 'b', children: blocks }, { preferSource: false });
    expect(xml).not.toContain('w:gridSpan');
    expect(xml).not.toContain('NaN');
  });

  it('declines splitting a legacy hMerge cell', () => {
    const doc = schema.node('doc', null, [
      schema.node('table', { ooxml: { grid: [twips(1000)] } }, [
        schema.node('tableRow', { ooxml: {} }, [
          schema.node('tableCell', { ooxml: { tcPr: { hMerge: 'restart' } } }, [schema.node('paragraph', null, [])])
        ])
      ])
    ]);

    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) });
    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => { trOut = tr; };

    // Should return false and not dispatch
    expect(splitCells()(state, dispatch)).toBe(false);
    expect(trOut).toBeNull();
  });

  it('splits vertically merged cell starting from restart', () => {
    const doc = schema.node('doc', null, [
      schema.node('table', { ooxml: { grid: [twips(1000)] } }, [
        schema.node('tableRow', { ooxml: {} }, [schema.node('tableCell', { ooxml: { tcPr: { vMerge: 'restart' } } }, [schema.node('paragraph', null, [])])]),
        schema.node('tableRow', { ooxml: {} }, [schema.node('tableCell', { ooxml: { tcPr: { vMerge: 'continue' } } }, [schema.node('paragraph', null, [])])])
      ])
    ]);

    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) });
    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => { trOut = tr; };

    splitCells()(state, dispatch);

    expect(trOut).not.toBeNull();
    const newDoc = trOut!.doc;
    const table = newDoc.firstChild!;
    
    const tcPr1 = table.child(0).child(0).attrs['ooxml'].tcPr;
    const tcPr2 = table.child(1).child(0).attrs['ooxml'].tcPr;
    
    expect(tcPr1.vMerge).toBeUndefined();
    expect(tcPr2.vMerge).toBeUndefined();
  });

  it('declines splitting vertical merge if selection is on a continue cell', () => {
    const doc = schema.node('doc', null, [
      schema.node('table', { ooxml: { grid: [twips(1000)] } }, [
        schema.node('tableRow', { ooxml: {} }, [schema.node('tableCell', { ooxml: { tcPr: { vMerge: 'restart' } } }, [schema.node('paragraph', null, [])])]),
        schema.node('tableRow', { ooxml: {} }, [schema.node('tableCell', { ooxml: { tcPr: { vMerge: 'continue' } } }, [schema.node('paragraph', null, [])])])
      ])
    ]);

    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 12) }); // Inside continue cell
    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => { trOut = tr; };

    expect(splitCells()(state, dispatch)).toBe(false);
    expect(trOut).toBeNull();
  });

  it('executes without tracking failure when tracked is provided', () => {
    const doc = schema.node('doc', null, [
      schema.node('table', { ooxml: { grid: [twips(1000), twips(1000)] } }, [
        schema.node('tableRow', { ooxml: {} }, [
          schema.node('tableCell', { ooxml: { tcPr: { gridSpan: 2, width: dxaWidth(2000) } } }, [schema.node('paragraph', null, [])])
        ])
      ])
    ]);

    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) });
    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => { trOut = tr; };

    const result = splitCells({ author: 'x', date: '2020-01-01T00:00:00Z' })(state, dispatch);

    expect(result).toBe(true);
    expect(trOut).not.toBeNull();
  });
});

describe('sortTable', () => {
  it('reorders rows correctly (ascending, and a header row staying put if one exists)', () => {
    const doc = schema.node('doc', null, [
      schema.node('table', { ooxml: {} }, [
        schema.node('tableRow', { ooxml: { trPr: { isHeader: { value: true } } } }, [
          schema.node('tableCell', { ooxml: {} }, [schema.node('paragraph', null, [schema.text('Header')])])
        ]),
        schema.node('tableRow', { ooxml: {} }, [
          schema.node('tableCell', { ooxml: {} }, [schema.node('paragraph', null, [schema.text('Zebra')])])
        ]),
        schema.node('tableRow', { ooxml: {} }, [
          schema.node('tableCell', { ooxml: {} }, [schema.node('paragraph', null, [schema.text('Apple')])])
        ]),
        schema.node('tableRow', { ooxml: {} }, [
          schema.node('tableCell', { ooxml: {} }, [schema.node('paragraph', null, [schema.text('Mango')])])
        ])
      ])
    ]);

    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) });
    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => { trOut = tr; };

    const result = sortTable('asc')(state, dispatch);

    expect(result).toBe(true);
    expect(trOut).not.toBeNull();
    
    const newDoc = trOut!.doc;
    const table = newDoc.firstChild!;
    
    expect(table.childCount).toBe(4);
    expect(table.child(0).textContent).toBe('Header');
    expect(table.child(1).textContent).toBe('Apple');
    expect(table.child(2).textContent).toBe('Mango');
    expect(table.child(3).textContent).toBe('Zebra');
  });

  it('executes untracked, no revision recorded when tracked is provided', () => {
    const doc = schema.node('doc', null, [
      schema.node('table', { ooxml: {} }, [
        schema.node('tableRow', { ooxml: {} }, [
          schema.node('tableCell', { ooxml: {} }, [schema.node('paragraph', null, [schema.text('Beta')])])
        ]),
        schema.node('tableRow', { ooxml: {} }, [
          schema.node('tableCell', { ooxml: {} }, [schema.node('paragraph', null, [schema.text('Alpha')])])
        ])
      ])
    ]);

    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) });
    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => { trOut = tr; };

    // Execute with tracked
    const result = sortTable('asc', { author: 'x', date: '2020-01-01T00:00:00Z' })(state, dispatch);

    expect(result).toBe(true);
    expect(trOut).not.toBeNull();
    
    const newDoc = trOut!.doc;
    const table = newDoc.firstChild!;
    
    expect(table.childCount).toBe(2);
    expect(table.child(0).textContent).toBe('Alpha');
    expect(table.child(1).textContent).toBe('Beta');

    // No revision should be recorded on the rows
    for (let i = 0; i < table.childCount; i++) {
      const row = table.child(i);
      const ooxml = row.attrs['ooxml'] as Record<string, unknown> || {};
      const trPr = ooxml['trPr'] as Record<string, unknown> || {};
      expect(trPr['rowInserted']).toBeUndefined();
      expect(trPr['rowDeleted']).toBeUndefined();
    }
  });

  it('declines to sort and returns false when the table contains a vMerge chain', () => {
    const doc = schema.node('doc', null, [
      schema.node('table', { ooxml: {} }, [
        schema.node('tableRow', { ooxml: {} }, [
          schema.node('tableCell', { ooxml: { tcPr: { vMerge: 'restart' } } }, [schema.node('paragraph', null, [schema.text('A')])]),
          schema.node('tableCell', { ooxml: {} }, [schema.node('paragraph', null, [schema.text('3')])])
        ]),
        schema.node('tableRow', { ooxml: {} }, [
          schema.node('tableCell', { ooxml: { tcPr: { vMerge: 'continue' } } }, [schema.node('paragraph', null, [schema.text('A')])]),
          schema.node('tableCell', { ooxml: {} }, [schema.node('paragraph', null, [schema.text('2')])])
        ]),
        schema.node('tableRow', { ooxml: {} }, [
          schema.node('tableCell', { ooxml: { tcPr: { vMerge: 'continue' } } }, [schema.node('paragraph', null, [schema.text('A')])]),
          schema.node('tableCell', { ooxml: {} }, [schema.node('paragraph', null, [schema.text('1')])])
        ])
      ])
    ]);

    // Selection in the second column (colIdx 1), sorting by that column
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 9) });
    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => { trOut = tr; };

    const result = sortTable('asc')(state, dispatch);

    expect(result).toBe(false);
    expect(trOut).toBeNull();
  });
});

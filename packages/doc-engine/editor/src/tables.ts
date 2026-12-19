import type { Command, EditorState } from 'prosemirror-state';
import { Measured, Twip, dxaWidth, twips, editorId } from '@agmx/ooxml-model';
import type { Node } from 'prosemirror-model';
import type { TrackedBy } from './commands.js';
import { geometryFor } from '@agmx/layout';
import type { FeatureContext } from './editorFeatures.js';

type Props = Record<string, unknown>;

export function findTable(state: EditorState) {
  const $from = state.selection.$from;
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name === 'tableCell') {
      return {
        tableNode: $from.node(d - 2),
        tablePos: $from.before(d - 2),
        rowNode: $from.node(d - 1),
        rowPos: $from.before(d - 1),
        cellNode: $from.node(d),
        cellPos: $from.before(d),
        cellIndex: $from.index(d - 1),
        rowIndex: $from.index(d - 2),
      };
    }
  }
  return null;
}

export function hasVMerge(table: Node): boolean {
  for (let r = 0; r < table.childCount; r++) {
    const row = table.child(r);
    for (let c = 0; c < row.childCount; c++) {
      const cell = row.child(c);
      const tcPr = (cell.attrs['ooxml'] as Props)?.tcPr as Props | undefined;
      if (tcPr && tcPr['vMerge']) return true;
    }
  }
  return false;
}

function getGridSpan(cell: Node): number {
  const ooxml = (cell.attrs['ooxml'] ?? {}) as Props;
  const tcPr = (ooxml['tcPr'] ?? {}) as Props;
  return (tcPr['gridSpan'] as number | undefined) ?? 1;
}

export function insertRow(dir: 'above' | 'below', tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    const found = findTable(state);
    if (!found) return false;
    if (dispatch) {
      const emptyCells: Node[] = [];
      for (let i = 0; i < found.rowNode.childCount; i++) {
        const oldCell = found.rowNode.child(i);
        const oldOoxml = (oldCell.attrs['ooxml'] ?? {}) as Props;
        const tcPr = (oldOoxml['tcPr'] ?? {}) as Props;

        const emptyP = state.schema.nodes.paragraph!.create({ ooxml: { pPr: {} } }, []);
        emptyCells.push(oldCell.type.create({ ...oldCell.attrs, ooxml: { tcPr } }, [emptyP]));
      }

      // Build the row attrs — if tracked, add rowInserted; drop src since this is a new node
      let rowOoxml = (found.rowNode.attrs['ooxml'] ?? {}) as Props;
      const { src: _src, ...rowOoxmlNoSrc } = rowOoxml as Props & { src?: unknown };
      if (tracked !== undefined) {
        const trPr = { ...((rowOoxmlNoSrc['trPr'] ?? {}) as Props) };
        // Keep an existing record (first one holds state before this session)
        if (!trPr['rowInserted']) {
          trPr['rowInserted'] = {
            revisionId: `row${Date.now()}`,
            author: tracked.author,
            date: tracked.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
          };
        }
        rowOoxmlNoSrc['trPr'] = trPr;
      }

      const newRow = found.rowNode.type.create(
        { ...found.rowNode.attrs, ooxml: rowOoxmlNoSrc },
        emptyCells,
      );
      const insertPos = dir === 'above' ? found.rowPos : found.rowPos + found.rowNode.nodeSize;
      dispatch(state.tr.insert(insertPos, newRow).scrollIntoView());
    }
    return true;
  };
}

export function deleteRow(tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    const found = findTable(state);
    if (!found) return false;
    if (dispatch) {
      if (tracked !== undefined) {
        // Mark the row as deleted rather than removing it.
        // Set trPr.rowDeleted, keeping any existing record (the first one holds
        // the state before this session's changes, which is what rejecting restores).
        // Drop src — absence of src is the one signal a node was edited.
        const rowOoxml = (found.rowNode.attrs['ooxml'] ?? {}) as Props;
        const { src: _dropped, ...rest } = rowOoxml as Props & { src?: unknown };
        const trPr = { ...((rest['trPr'] ?? {}) as Props) };
        // Keep existing record — don't overwrite
        if (!trPr['rowDeleted']) {
          trPr['rowDeleted'] = {
            revisionId: `row${Date.now()}`,
            author: tracked.author,
            date: tracked.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
          };
        }
        const newRow = found.rowNode.type.create(
          { ...found.rowNode.attrs, ooxml: { ...rest, trPr } },
          found.rowNode.content,
        );
        dispatch(
          state.tr
            .replaceWith(found.rowPos, found.rowPos + found.rowNode.nodeSize, newRow)
            .scrollIntoView(),
        );
      } else {
        dispatch(state.tr.delete(found.rowPos, found.rowPos + found.rowNode.nodeSize).scrollIntoView());
      }
    }
    return true;
  };
}

export function insertColumn(dir: 'left' | 'right', tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    const found = findTable(state);
    if (!found) return false;

    if (dispatch) {
      let targetGridCol = 0;
      for (let i = 0; i < found.cellIndex; i++) {
        targetGridCol += getGridSpan(found.rowNode.child(i));
      }
      if (dir === 'right') {
        targetGridCol += getGridSpan(found.cellNode);
      }

      const tableOoxml = (found.tableNode.attrs['ooxml'] ?? {}) as Props;
      const grid = (tableOoxml['grid'] ?? []) as Props[];
      const newGrid = [...grid];
      newGrid.splice(targetGridCol, 0, { w: '1000', type: 'dxa' });

      const newTableAttrs = {
        ...found.tableNode.attrs,
        ooxml: { ...tableOoxml, grid: newGrid }
      };

      const newRows: Node[] = [];

      for (let r = 0; r < found.tableNode.childCount; r++) {
        const row = found.tableNode.child(r);
        const newCells: Node[] = [];
        let colIdx = 0;
        let inserted = false;

        for (let c = 0; c < row.childCount; c++) {
          const cell = row.child(c);
          const span = getGridSpan(cell);

          if (targetGridCol > colIdx && targetGridCol < colIdx + span) {
            const cellOoxml = (cell.attrs['ooxml'] ?? {}) as Props;
            const tcPr = { ...((cellOoxml['tcPr'] ?? {}) as Props) };
            tcPr.gridSpan = span + 1;
            const newCellAttrs = { ...cell.attrs, ooxml: { ...cellOoxml, tcPr } };
            newCells.push(cell.type.create(newCellAttrs, cell.content));
            inserted = true;
          } else {
            if (colIdx === targetGridCol && !inserted) {
              const emptyP = state.schema.nodes.paragraph!.create({ ooxml: { pPr: {} } }, []);
              const tcPr: Props = { tcW: { w: '1000', type: 'dxa' } };
              if (tracked !== undefined) {
                tcPr.cellInserted = {
                  revisionId: `cell${Date.now()}`,
                  author: tracked.author,
                  date: tracked.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
                };
              }
              const newCell = state.schema.nodes.tableCell!.create({ ooxml: { tcPr } }, [emptyP]);
              newCells.push(newCell);
              inserted = true;
            }
            newCells.push(cell);
          }

          colIdx += span;
        }

        if (colIdx === targetGridCol && !inserted) {
          const emptyP = state.schema.nodes.paragraph!.create({ ooxml: { pPr: {} } }, []);
          const tcPr: Props = { tcW: { w: '1000', type: 'dxa' } };
          if (tracked !== undefined) {
            tcPr.cellInserted = {
              revisionId: `cell${Date.now()}`,
              author: tracked.author,
              date: tracked.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
            };
          }
          const newCell = state.schema.nodes.tableCell!.create({ ooxml: { tcPr } }, [emptyP]);
          newCells.push(newCell);
        }

        newRows.push(row.type.create(row.attrs, newCells));
      }

      const newTable = found.tableNode.type.create(newTableAttrs, newRows);
      dispatch(state.tr.replaceWith(found.tablePos, found.tablePos + found.tableNode.nodeSize, newTable).scrollIntoView());
    }
    return true;
  };
}

export function deleteColumn(tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    const found = findTable(state);
    if (!found) return false;

    if (dispatch) {
      const targetGridCol = (() => {
        let col = 0;
        for (let i = 0; i < found.cellIndex; i++) {
          col += getGridSpan(found.rowNode.child(i));
        }
        return col;
      })();

      const spanToDelete = getGridSpan(found.cellNode);

      const tableOoxml = (found.tableNode.attrs['ooxml'] ?? {}) as Props;
      let newTableAttrs = found.tableNode.attrs;

      if (tracked === undefined) {
        const grid = (tableOoxml['grid'] ?? []) as Props[];
        const newGrid = [...grid];
        newGrid.splice(targetGridCol, spanToDelete);
        newTableAttrs = {
          ...found.tableNode.attrs,
          ooxml: { ...tableOoxml, grid: newGrid }
        };
      }

      const newRows: Node[] = [];

      for (let r = 0; r < found.tableNode.childCount; r++) {
        const row = found.tableNode.child(r);
        const newCells: Node[] = [];
        let colIdx = 0;

        for (let c = 0; c < row.childCount; c++) {
          const cell = row.child(c);
          const span = getGridSpan(cell);

          if (colIdx >= targetGridCol && colIdx < targetGridCol + spanToDelete) {
            // Delete this cell
            if (tracked !== undefined) {
              const cellOoxml = (cell.attrs['ooxml'] ?? {}) as Props;
              const { src: _dropped, ...rest } = cellOoxml as Props & { src?: unknown };
              const tcPr = { ...((rest['tcPr'] ?? {}) as Props) };
              if (!tcPr['cellDeleted']) {
                tcPr['cellDeleted'] = {
                  revisionId: `cell${Date.now()}`,
                  author: tracked.author,
                  date: tracked.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
                };
              }
              const newCellAttrs = { ...cell.attrs, ooxml: { ...rest, tcPr } };
              newCells.push(cell.type.create(newCellAttrs, cell.content));
            }
          } else if (colIdx < targetGridCol && colIdx + span > targetGridCol) {
            // Reduce span
            if (tracked !== undefined) {
              newCells.push(cell);
            } else {
              const cellOoxml = (cell.attrs['ooxml'] ?? {}) as Props;
              const tcPr = (cellOoxml['tcPr'] ?? {}) as Props;
              const newTcPr = { ...tcPr, gridSpan: span - spanToDelete };
              if (newTcPr.gridSpan <= 1) delete (newTcPr as Record<string, unknown>).gridSpan;
              const newCellAttrs = { ...cell.attrs, ooxml: { ...cellOoxml, tcPr: newTcPr } };
              newCells.push(cell.type.create(newCellAttrs, cell.content));
            }
          } else {
            newCells.push(cell);
          }

          colIdx += span;
        }

        newRows.push(row.type.create(row.attrs, newCells));
      }

      const newTable = found.tableNode.type.create(newTableAttrs, newRows);
      dispatch(state.tr.replaceWith(found.tablePos, found.tablePos + found.tableNode.nodeSize, newTable).scrollIntoView());
    }
    return true;
  };
}

export function setTableRowProp(key: string, value: unknown, tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    const found = findTable(state);
    if (!found) return false;
    if (dispatch) {
      const rowOoxml = (found.rowNode.attrs['ooxml'] ?? {}) as Props;
      const before = (rowOoxml['trPr'] as Props | undefined) ?? {};
      const trPr = { ...before };
      
      if (value === undefined) delete trPr[key];
      else trPr[key] = value;

      if (tracked !== undefined) {
        const { trPrChange: existingChange, ...beforeWithout } = before;
        trPr['trPrChange'] = existingChange ?? {
          revisionId: `fmt${Date.now()}`,
          author: tracked.author,
          date: tracked.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
          ...(Object.keys(beforeWithout).length === 0 ? {} : { trPr: beforeWithout }),
        };
      }

      const { src: _dropped, ...rest } = rowOoxml;
      dispatch(state.tr.setNodeMarkup(found.rowPos, undefined, { ...found.rowNode.attrs, ooxml: { ...rest, trPr } }));
    }
    return true;
  };
}

export function toggleTableRowProp(key: string, tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    const found = findTable(state);
    if (!found) return false;
    const rowOoxml = (found.rowNode.attrs['ooxml'] ?? {}) as Props;
    const trPr = (rowOoxml['trPr'] as Props | undefined) ?? {};
    const active = !!(trPr[key] as { value?: boolean } | undefined)?.value;
    return setTableRowProp(key, active ? undefined : { value: true }, tracked)(state, dispatch);
  };
}

export function isTableRowPropActive(state: EditorState, key: string): boolean {
  const found = findTable(state);
  if (!found) return false;
  const rowOoxml = (found.rowNode.attrs['ooxml'] ?? {}) as Props;
  const trPr = (rowOoxml['trPr'] as Props | undefined) ?? {};
  return !!(trPr[key] as { value?: boolean } | undefined)?.value;
}

export function setTableCellProp(key: string, value: unknown, tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    const found = findTable(state);
    if (!found) return false;
    if (dispatch) {
      const cellOoxml = (found.cellNode.attrs['ooxml'] ?? {}) as Props;
      const before = (cellOoxml['tcPr'] as Props | undefined) ?? {};
      const tcPr = { ...before };
      
      if (value === undefined) delete tcPr[key];
      else tcPr[key] = value;

      if (tracked !== undefined) {
        const { tcPrChange: existingChange, ...beforeWithout } = before;
        tcPr['tcPrChange'] = existingChange ?? {
          revisionId: `fmt${Date.now()}`,
          author: tracked.author,
          date: tracked.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
          ...(Object.keys(beforeWithout).length === 0 ? {} : { tcPr: beforeWithout }),
        };
      }

      const { src: _dropped, ...rest } = cellOoxml;
      dispatch(state.tr.setNodeMarkup(found.cellPos, undefined, { ...found.cellNode.attrs, ooxml: { ...rest, tcPr } }));
    }
    return true;
  };
}

export function setTableBorders(borders: any, _tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    const found = findTable(state);
    if (!found) return false;
    if (dispatch) {
      const tableOoxml = (found.tableNode.attrs['ooxml'] ?? {}) as Props;
      const tblPr = (tableOoxml['tblPr'] ?? {}) as Props;
      const newTblPr = { ...tblPr, borders };
      
      // Wait, do we track tblPrChange? No, the engine doesn't support tblPrChange yet
      // The user didn't mention tracking for borders, just preserving legacyEdgeNames.
      
      const { src: _dropped, ...rest } = tableOoxml;
      dispatch(state.tr.setNodeMarkup(found.tablePos, undefined, { ...found.tableNode.attrs, ooxml: { ...rest, tblPr: newTblPr } }));
    }
    return true;
  };
}

export function splitTable(): Command {
  return (state, dispatch) => {
    const found = findTable(state);
    if (!found) return false;
    
    // We cannot split at row 0 (the first row)
    if (found.cellIndex === 0 && found.rowNode === found.tableNode.child(0)) {
      // Actually we need to know the row index
    }
    // Let's properly calculate rowIndex
    let rowIndex = -1;
    for (let r = 0; r < found.tableNode.childCount; r++) {
      if (found.tableNode.child(r) === found.rowNode) {
        rowIndex = r;
        break;
      }
    }
    
    if (rowIndex <= 0) return false;
    
    if (dispatch) {
      const rows1: Node[] = [];
      const rows2: Node[] = [];
      for (let r = 0; r < found.tableNode.childCount; r++) {
        if (r < rowIndex) rows1.push(found.tableNode.child(r));
        else rows2.push(found.tableNode.child(r));
      }
      
      const table1 = found.tableNode.type.create(found.tableNode.attrs, rows1);
      const table2 = found.tableNode.type.create(found.tableNode.attrs, rows2);
      const emptyP = state.schema.nodes.paragraph!.create({ ooxml: { pPr: {} } }, []);
      
      const tr = state.tr;
      tr.replaceWith(found.tablePos, found.tablePos + found.tableNode.nodeSize, [table1, emptyP, table2]);
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}

export function distributeColumns(): Command {
  return (state, dispatch) => {
    const found = findTable(state);
    if (!found) return false;
    
    if (dispatch) {
      const tableOoxml = (found.tableNode.attrs['ooxml'] ?? {}) as Props;
      const grid = (tableOoxml['grid'] ?? []) as Measured<Twip>[];
      const total = grid.reduce((sum, col) => sum + (col.value ?? 0), 0);
      if (grid.length === 0 || total <= 0) return false;
      
      const each = Math.floor(total / grid.length);
      const newGrid = grid.map(() => twips(each));
      
      const newRows: Node[] = [];
      for (let r = 0; r < found.tableNode.childCount; r++) {
        const row = found.tableNode.child(r);
        const newCells: Node[] = [];
        
        for (let c = 0; c < row.childCount; c++) {
          const cell = row.child(c);
          const cellOoxml = (cell.attrs['ooxml'] ?? {}) as Props;
          const tcPr = { ...((cellOoxml['tcPr'] ?? {}) as Props) };
          const gridSpan = typeof tcPr['gridSpan'] === 'number' ? tcPr['gridSpan'] : 1;
          
          if (tcPr['width']) {
            tcPr['width'] = dxaWidth(each * gridSpan);
          }
          
          const newCellAttrs = { ...cell.attrs, ooxml: { ...cellOoxml, tcPr } };
          newCells.push(cell.type.create(newCellAttrs, cell.content));
        }
        newRows.push(row.type.create(row.attrs, newCells));
      }
      
      const newTableAttrs = {
        ...found.tableNode.attrs,
        ooxml: { ...tableOoxml, grid: newGrid }
      };
      const newTable = found.tableNode.type.create(newTableAttrs, newRows);
      
      dispatch(state.tr.replaceWith(found.tablePos, found.tablePos + found.tableNode.nodeSize, newTable).scrollIntoView());
    }
    return true;
  };
}

export function insertTable(rows: number, cols: number, ctx: FeatureContext): Command {
  return (state, dispatch) => {
    if (dispatch) {
      const geom = geometryFor(ctx.doc?.section);
      const total = geom.contentWidth;
      const each = Math.floor(total / cols);
      
      const border = { style: 'single', size: { value: 4 }, color: 'auto' };
      // Legacy edge names (left/right instead of start/end) are preferred for broader consumer compatibility.
      const borders = {
        top: border, bottom: border, left: border, right: border, insideH: border, insideV: border, legacyEdgeNames: true
      };
      
      const trPr: Record<string, unknown> = {};
      if (ctx.tracked) {
        trPr['rowInserted'] = {
          revisionId: `row${Date.now()}`,
          author: ctx.tracked.author,
          date: ctx.tracked.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
        };
      }
      
      const { schema, tr } = state;
      const emptyP = schema.nodes.paragraph!.create({ ooxml: { pPr: {} } }, []);
      const grid = Array.from({ length: cols }).map(() => twips(each));
      
      const tableRows = Array.from({ length: rows }).map(() => {
        const cells = Array.from({ length: cols }).map(() => 
          schema.nodes.tableCell!.create({ ooxml: { tcPr: { width: dxaWidth(each) } } }, [emptyP])
        );
        return schema.nodes.tableRow!.create({ ooxml: { trPr } }, cells);
      });
      
      const table = schema.nodes.table!.create({ ooxml: { tblPr: { borders }, grid } }, tableRows);
      
      const $from = state.selection.$from;
      if ($from.depth >= 1) {
        // If we are currently inside a table, we must insert a separating paragraph before the new table,
        // otherwise Word will merge the two adjacent <w:tbl> elements into one on open.
        const blockNode = $from.node(1);
        const insertPos = $from.after(1);
        if (blockNode && blockNode.type.name === 'table') {
          tr.insert(insertPos, [emptyP, table, emptyP]);
        } else {
          tr.insert(insertPos, [table, emptyP]);
        }
      } else {
        tr.replaceSelectionWith(table).insert(tr.selection.to, emptyP);
      }
      
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}

function getTcW(cell: Node): number {
  const ooxml = (cell.attrs['ooxml'] ?? {}) as Props;
  const tcPr = (ooxml['tcPr'] ?? {}) as Props;
  const tcW = tcPr['width'] as { type?: string; dxa?: { value: number } } | undefined;
  if (tcW?.type === 'dxa' && tcW.dxa?.value !== undefined) {
    return tcW.dxa.value;
  }
  return 0;
}

export function mergeCells(_tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    
    const $from = state.selection.$from;
    const $to = state.selection.$to;
    
    const tableFrom = findTable(state);
    if (!tableFrom) return false;
    
    if ($to.pos > tableFrom.tablePos + tableFrom.tableNode.nodeSize) return false;

    const selectedCells: { rowIdx: number; colIdx: number; cell: Node; pos: number }[] = [];
    
    let currentRowIdx = 0;
    tableFrom.tableNode.forEach((row, rowOffset) => {
      let currentColIdx = 0;
      row.forEach((cell, cellOffset) => {
        const cellPos = tableFrom.tablePos + 1 + rowOffset + 1 + cellOffset;
        const cellEnd = cellPos + cell.nodeSize;
        if (cellEnd > $from.pos && cellPos < $to.pos) {
          selectedCells.push({ rowIdx: currentRowIdx, colIdx: currentColIdx, cell, pos: cellPos });
        }
        currentColIdx += getGridSpan(cell);
      });
      currentRowIdx++;
    });

    if (selectedCells.length < 2) return false;

    const rowIndices = Array.from(new Set(selectedCells.map(c => c.rowIdx)));
    const startColIdx = Math.min(...selectedCells.map(c => c.colIdx));
    
    const isHorizontal = rowIndices.length === 1;
    const isVertical = rowIndices.length > 1 && new Set(selectedCells.map(c => c.colIdx)).size === 1;

    if (!isHorizontal && !isVertical) return false;

    if (dispatch) {
      if (isHorizontal) {
        const rowIdx = rowIndices[0];
        let totalSpan = 0;
        let totalWidth = 0;
        const mergedContent: Node[] = [];
        
        for (const c of selectedCells) {
          totalSpan += getGridSpan(c.cell);
          totalWidth += getTcW(c.cell);
          c.cell.forEach((node) => {
            mergedContent.push(node);
          });
        }
        
        if (mergedContent.length === 0) {
          mergedContent.push(state.schema.nodes.paragraph!.create({ ooxml: { id: editorId('p'), pPr: {} } }, []));
        }

        const newRows: Node[] = [];
        let rIdx = 0;
        tableFrom.tableNode.forEach((row) => {
          if (rIdx !== rowIdx) {
            newRows.push(row);
            rIdx++;
            return;
          }
          
          const newCells: Node[] = [];
          let currentColIdx = 0;
          row.forEach((cell) => {
            const span = getGridSpan(cell);
            if (currentColIdx === startColIdx) {
              const cellOoxml = (cell.attrs['ooxml'] ?? {}) as Props;
              const tcPr = (cellOoxml['tcPr'] ?? {}) as Props;
              const newTcPr = { ...tcPr, gridSpan: totalSpan } as Props;
              if (totalWidth > 0) {
                newTcPr['width'] = dxaWidth(totalWidth);
              }
              const newCellAttrs = { ...cell.attrs, ooxml: { ...cellOoxml, tcPr: newTcPr } };
              newCells.push(cell.type.create(newCellAttrs, mergedContent));
            } else if (currentColIdx > startColIdx && currentColIdx < startColIdx + totalSpan) {
              // Delete the other cells covered by the merge
            } else {
              newCells.push(cell);
            }
            currentColIdx += span;
          });
          newRows.push(row.type.create(row.attrs, newCells));
        });
        
        const newTable = tableFrom.tableNode.type.create(tableFrom.tableNode.attrs, newRows);
        dispatch(state.tr.replaceWith(tableFrom.tablePos, tableFrom.tablePos + tableFrom.tableNode.nodeSize, newTable).scrollIntoView());
      } else if (isVertical) {
        const newRows: Node[] = [];
        const startRowIdx = Math.min(...rowIndices);
        const endRowIdx = Math.max(...rowIndices);

        let rIdx = 0;
        tableFrom.tableNode.forEach((row) => {
          if (rIdx < startRowIdx || rIdx > endRowIdx) {
            newRows.push(row);
            rIdx++;
            return;
          }
          const newCells: Node[] = [];
          let currentColIdx = 0;
          row.forEach((cell) => {
            const span = getGridSpan(cell);
            if (currentColIdx === startColIdx) {
              const cellOoxml = (cell.attrs['ooxml'] ?? {}) as Props;
              const tcPr = (cellOoxml['tcPr'] ?? {}) as Props;
              const newTcPr = { ...tcPr, vMerge: rIdx === startRowIdx ? 'restart' : 'continue' };
              const newCellAttrs = { ...cell.attrs, ooxml: { ...cellOoxml, tcPr: newTcPr } };
              newCells.push(cell.type.create(newCellAttrs, cell.content));
            } else {
              newCells.push(cell);
            }
            currentColIdx += span;
          });
          newRows.push(row.type.create(row.attrs, newCells));
          rIdx++;
        });
        const newTable = tableFrom.tableNode.type.create(tableFrom.tableNode.attrs, newRows);
        dispatch(state.tr.replaceWith(tableFrom.tablePos, tableFrom.tablePos + tableFrom.tableNode.nodeSize, newTable).scrollIntoView());
      }
    }
    return true;
  };
}

export function splitCells(_tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    const found = findTable(state);
    if (!found) return false;

    const cellOoxml = (found.cellNode.attrs['ooxml'] ?? {}) as Props;
    const tcPr = (cellOoxml['tcPr'] ?? {}) as Props;
    
    const hMerge = tcPr['hMerge'];
    const vMerge = tcPr['vMerge'];
    const gridSpan = tcPr['gridSpan'] as number | undefined;

    if (hMerge !== undefined) return false;

    const isHorizontalSplit = gridSpan !== undefined && gridSpan > 1;
    const isVerticalSplit = vMerge === 'restart';

    if (vMerge === 'continue') return false;

    if (!isHorizontalSplit && !isVerticalSplit) return false;

    if (dispatch) {
      if (isHorizontalSplit) {
        const newRows: Node[] = [];
        let rIdx = 0;
        found.tableNode.forEach((row) => {
          if (rIdx !== found.rowIndex) {
            newRows.push(row);
            rIdx++;
            return;
          }
          const newCells: Node[] = [];
          row.forEach((cell, cIdx) => {
            if (cIdx === found.cellIndex) {
              const currentTcW = getTcW(cell);
              const newWidth = Math.floor(currentTcW / gridSpan);
              
              const newTcPr = { ...tcPr };
              delete (newTcPr as any).gridSpan;
              if (newWidth > 0) {
                newTcPr['width'] = dxaWidth(newWidth);
              }
              const newCellAttrs = { ...cell.attrs, ooxml: { ...cellOoxml, tcPr: newTcPr } };
              newCells.push(cell.type.create(newCellAttrs, cell.content));

              for (let i = 1; i < gridSpan; i++) {
                const emptyP = state.schema.nodes.paragraph!.create({ ooxml: { id: editorId('p'), pPr: {} } }, []);
                const emptyCellAttrs = {
                  ...newCellAttrs,
                  ooxml: { ...cellOoxml, id: editorId('tc'), tcPr: newTcPr }
                };
                newCells.push(cell.type.create(emptyCellAttrs, [emptyP]));
              }
            } else {
              newCells.push(cell);
            }
          });
          newRows.push(row.type.create(row.attrs, newCells));
          rIdx++;
        });
        const newTable = found.tableNode.type.create(found.tableNode.attrs, newRows);
        dispatch(state.tr.replaceWith(found.tablePos, found.tablePos + found.tableNode.nodeSize, newTable).scrollIntoView());
      } else if (isVerticalSplit) {
        const newRows: Node[] = [];
        let clearing = false;
        let startColIdx = 0;

        for (let i = 0; i < found.cellIndex; i++) {
          startColIdx += getGridSpan(found.rowNode.child(i));
        }

        let rIdx = 0;
        found.tableNode.forEach((row) => {
          if (rIdx === found.rowIndex) {
            clearing = true;
          }

          if (!clearing) {
            newRows.push(row);
            rIdx++;
            return;
          }

          const newCells: Node[] = [];
          let currentColIdx = 0;
          let handledInRow = false;
          
          row.forEach((cell) => {
            const span = getGridSpan(cell);
            if (currentColIdx === startColIdx) {
              const cOoxml = (cell.attrs['ooxml'] ?? {}) as Props;
              const cTcPr = (cOoxml['tcPr'] ?? {}) as Props;
              
              if (rIdx === found.rowIndex) {
                const newTcPr = { ...cTcPr };
                delete (newTcPr as any).vMerge;
                newCells.push(cell.type.create({ ...cell.attrs, ooxml: { ...cOoxml, tcPr: newTcPr } }, cell.content));
                handledInRow = true;
              } else if (cTcPr['vMerge'] === 'continue') {
                const newTcPr = { ...cTcPr };
                delete (newTcPr as any).vMerge;
                newCells.push(cell.type.create({ ...cell.attrs, ooxml: { ...cOoxml, tcPr: newTcPr } }, cell.content));
                handledInRow = true;
              } else {
                clearing = false;
                newCells.push(cell);
              }
            } else {
              newCells.push(cell);
            }
            currentColIdx += span;
          });
          
          if (clearing && !handledInRow) {
            clearing = false;
          }
          
          newRows.push(row.type.create(row.attrs, newCells));
          rIdx++;
        });
        const newTable = found.tableNode.type.create(found.tableNode.attrs, newRows);
        dispatch(state.tr.replaceWith(found.tablePos, found.tablePos + found.tableNode.nodeSize, newTable).scrollIntoView());
      }
    }
    return true;
  };
}

export function sortTable(dir: 'asc' | 'desc', _tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    const found = findTable(state);
    if (!found) return false;
    if (hasVMerge(found.tableNode)) return false;

    if (dispatch) {
      const targetGridCol = (() => {
        let col = 0;
        for (let i = 0; i < found.cellIndex; i++) {
          col += getGridSpan(found.rowNode.child(i));
        }
        return col;
      })();

      const rows: Node[] = [];
      for (let i = 0; i < found.tableNode.childCount; i++) {
        rows.push(found.tableNode.child(i));
      }

      const headerRows: Node[] = [];
      const dataRows: Node[] = [];

      for (const row of rows) {
        const ooxml = (row.attrs['ooxml'] ?? {}) as Props;
        const trPr = (ooxml['trPr'] ?? {}) as Props;
        const isHeader = trPr['isHeader'] && (trPr['isHeader'] as any).value !== false;
        
        if (isHeader) {
          headerRows.push(row);
        } else {
          dataRows.push(row);
        }
      }

      dataRows.sort((a, b) => {
        const getText = (row: Node) => {
          let colIdx = 0;
          for (let i = 0; i < row.childCount; i++) {
            const cell = row.child(i);
            const span = getGridSpan(cell);
            if (colIdx <= targetGridCol && colIdx + span > targetGridCol) {
              return cell.textContent;
            }
            colIdx += span;
          }
          return "";
        };

        const aText = getText(a);
        const bText = getText(b);

        const cmp = aText.localeCompare(bText, undefined, { numeric: true });
        return dir === 'asc' ? cmp : -cmp;
      });

      const newTable = found.tableNode.type.create(
        found.tableNode.attrs,
        [...headerRows, ...dataRows]
      );

      dispatch(state.tr.replaceWith(found.tablePos, found.tablePos + found.tableNode.nodeSize, newTable).scrollIntoView());
    }
    return true;
  };
}

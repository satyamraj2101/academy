/**
 * Constructors for the property shapes editing commands write.
 *
 * These exist because four consecutive features hand-built a shape the emitter
 * does not read, and every one of them type-checked, passed its tests and
 * silently produced nothing — or, once, `w:w="NaN"`. The shapes are easy to get
 * wrong for a reason worth naming: the AST reaches the emitter through an
 * untyped attrs bag (`pmToAst` spreads whatever `ooxml` holds), so TypeScript
 * cannot object to a misspelt field or a wrong nesting on that path.
 *
 * A command that says `dxaWidth(1440)` cannot make those mistakes. A command
 * that says `{ type: 'dxa', w: '1440' }` compiles, exports nothing, and is only
 * caught by opening the saved file.
 *
 * **Use these rather than object literals in anything that writes to the AST.**
 */

import type { Measured, Twip } from './units.js';
import { twip, pct50 } from './units.js';
import type { CellMargins, TableWidth } from './ast.js';

/**
 * A twips measurement, as `w:tblGrid`'s columns and every `Measured<Twip>`
 * field want it. Note the shape is `{ value }` — *not* a bare number, and not
 * the `{ type, dxa }` of a `TableWidth`, which is the confusion that produced
 * `<w:gridCol w:w="NaN"/>`.
 */
export const twips = (n: number): Measured<Twip> => ({ value: twip(Math.round(n)) });

/** A `CT_TblWidth` in twips — `w:tcW`, `w:tblW`, and each cell-margin edge. */
export const dxaWidth = (n: number): TableWidth => ({ type: 'dxa', dxa: twips(n) });

/** A `CT_TblWidth` as a percentage of the table, in fiftieths of a percent. */
export const pctWidth = (percent: number): TableWidth => ({
  type: 'pct',
  pct: { value: pct50(Math.round(percent * 50)) },
});

/**
 * An explicit zero width. Distinct from omitting the property: `nil` means
 * "none here", absent means "inherit the default".
 */
export const nilWidth = (): TableWidth => ({ type: 'nil' });

/**
 * Uniform cell margins in twips.
 *
 * `legacy` writes the edges back as `w:left`/`w:right` rather than
 * `w:start`/`w:end`. Pass whatever the margins you are replacing already used —
 * rewriting one spelling as the other changes the file to say the same thing
 * differently, which is the rule `Indent` and `Borders` follow too.
 */
export function uniformCellMargins(n: number, legacy = false): CellMargins {
  const edge = dxaWidth(n);
  return {
    top: edge,
    start: edge,
    bottom: edge,
    end: edge,
    ...(legacy ? { legacyEdgeNames: true } : {}),
  };
}

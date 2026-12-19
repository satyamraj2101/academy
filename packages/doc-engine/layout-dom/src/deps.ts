/**
 * Re-export of everything the measurer needs from its two dependencies.
 *
 * Keeps the import list at the top of `dom-measurer.ts` to one line and makes
 * the package's true surface area obvious at a glance.
 */
export {
  halfPointsToCssPx,
  paragraphLineBoxSize,
  paragraphStrutFontFamily,
  resolveParagraph,
  resolveRun,
  twipsToCssPx,
} from '@agmx/ooxml-model';
export type {
  BlockNode,
  ListLabel,
  Paragraph,
  ResolvedParagraphProps,
  ResolvedRunProps,
  Run,
  RunProps,
  Table,
  TableRow,
  Twip,
} from '@agmx/ooxml-model';
export { cellMarginTwips, cellTextWidth, columnWidths } from '@agmx/layout';
export type {
  MeasureContext,
  MeasuredLine,
  MeasuredParagraph,
  MeasuredRow,
  Measurer,
} from '@agmx/layout';

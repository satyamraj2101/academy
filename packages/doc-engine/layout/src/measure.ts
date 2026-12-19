/**
 * The measurement seam.
 *
 * This interface is the single most important decision in the layout package,
 * and it is a decision about *what we do not build*.
 *
 * Line breaking, font shaping, kerning, and bidi reordering are decades of
 * engineering and are not feasible to reimplement. The browser already does all
 * of them, correctly, for free. Page composition — deciding where pages break,
 * honouring keep-with-next, widow and orphan control, splitting table rows — is
 * comparatively tractable, and it is the part Word-fidelity actually depends on.
 *
 * So the split is: the browser measures, we compose. Everything on the
 * composition side lives behind this interface and is pure, which means the
 * whole pagination algorithm is unit-testable in Node against recorded metrics —
 * no browser, no flake, and a pagination regression becomes an ordinary failing
 * test rather than a screenshot someone has to squint at.
 *
 * It also keeps the Canvas/WASM option open. If DOM measurement proves too slow
 * on long documents, that becomes a second implementation of this interface
 * rather than a rewrite of everything above it.
 */

import type {
  BlockNode,
  ListLabel,
  Paragraph,
  ResolveContext,
  TableRow,
  Table,
  Twip,
} from '@agmx/ooxml-model';

/**
 * The fallback size and family when nothing in the document resolves one.
 *
 * Exported rather than left as inline literals in `paginate.ts` because the
 * studio's own renderer (`PageView.tsx`) needs the identical values for its
 * font-size and line-height CSS — a paragraph measured against one default and
 * rendered against another is exactly the measurer/renderer parity gap
 * HANDOFF.md §7.1-7.3 and §7.7 are about.
 */
export const DEFAULT_FONT_SIZE_HALF_POINTS = 22;
export const DEFAULT_FONT_FAMILY = 'Calibri';

/** Resolved context a measurer needs that the node itself does not carry. */
export interface MeasureContext {
  /** Width available for content, after margins and indents. */
  readonly availableWidth: Twip;
  /** Default font size when nothing else resolves, in half-points. */
  readonly defaultFontSizeHalfPoints: number;
  readonly defaultFontFamily: string;
  /**
   * Styles and numbering, when they have been loaded.
   *
   * Measurement has to see resolved properties, not authored ones. A Heading1
   * paragraph carries no direct formatting at all — its 16pt bold comes entirely
   * from the style — so measuring the authored properties sizes every heading as
   * body text and puts every page break in the wrong place.
   */
  readonly resolve?: ResolveContext;
  /**
   * Precomputed list labels by paragraph id.
   *
   * The label occupies real space on the first line, so a clause numbered
   * `7.2(b)` wraps differently from an unnumbered one.
   */
  readonly listLabels?: ReadonlyMap<string, ListLabel>;
}

/** One laid-out line within a paragraph. */
export interface MeasuredLine {
  /** Line height including leading, in twips. */
  readonly height: Twip;
  /**
   * Character offsets into the paragraph's flattened text, so a page break
   * between lines can be mapped back to a position in the document.
   */
  readonly startOffset: number;
  readonly endOffset: number;
}

export interface MeasuredParagraph {
  readonly lines: readonly MeasuredLine[];
  /** `w:spacing/@w:before`, resolved. */
  readonly spaceBefore: Twip;
  readonly spaceAfter: Twip;
  /** Total height including spacing, for the common no-split case. */
  readonly totalHeight: Twip;
}

export interface MeasuredRow {
  readonly height: Twip;
  /** Per-cell content heights, needed to decide whether a row can split. */
  readonly cellHeights: readonly Twip[];
}

export interface Measurer {
  measureParagraph(paragraph: Paragraph, ctx: MeasureContext): MeasuredParagraph;
  measureRow(row: TableRow, table: Table, ctx: MeasureContext): MeasuredRow;
}

/**
 * Stacked height of a run of block content, in twips.
 *
 * Used for header and footer bodies, which are ordinary blocks that simply
 * live outside the text area — their height decides how much room is left for
 * the body, so it has to be measured rather than assumed.
 *
 * Unmodelled blocks contribute nothing, the same honest answer the paginator
 * gives them: a height we cannot lay out is not a height we should invent.
 */
export function measureBlocks(
  blocks: readonly BlockNode[],
  measurer: Measurer,
  ctx: MeasureContext,
): number {
  let height = 0;
  for (const block of blocks) {
    if (block.kind === 'paragraph') {
      height += measurer.measureParagraph(block, ctx).totalHeight;
    } else if (block.kind === 'table') {
      for (const row of block.rows) height += measurer.measureRow(row, block, ctx).height;
    } else if (block.kind === 'contentControlBlock') {
      height += measureBlocks(block.children, measurer, ctx);
    }
  }
  return height;
}

/**
 * A deterministic measurer for tests.
 *
 * Uses a fixed line height and a fixed characters-per-line, so paragraph heights
 * follow directly from text length. Crude on purpose: the point of testing the
 * paginator is to check *composition* decisions — where it breaks, what it keeps
 * together — not to re-check the browser's text metrics.
 */
export interface FixtureMetrics {
  readonly lineHeight: number;
  readonly charsPerLine: number;
  readonly rowHeight: number;
}

export const DEFAULT_FIXTURE_METRICS: FixtureMetrics = {
  lineHeight: 240, // 12pt in twips
  charsPerLine: 80,
  rowHeight: 400,
};

export function createFixtureMeasurer(
  metrics: FixtureMetrics = DEFAULT_FIXTURE_METRICS,
): Measurer {
  return {
    measureParagraph(paragraph): MeasuredParagraph {
      const text = flattenText(paragraph);
      const lineCount = Math.max(1, Math.ceil(text.length / metrics.charsPerLine));

      const spacing = paragraph.pPr?.spacing;
      const spaceBefore = (spacing?.before?.value ?? 0) as Twip;
      const spaceAfter = (spacing?.after?.value ?? 0) as Twip;

      const lines: MeasuredLine[] = [];
      for (let i = 0; i < lineCount; i++) {
        lines.push({
          height: metrics.lineHeight as Twip,
          startOffset: i * metrics.charsPerLine,
          endOffset: Math.min((i + 1) * metrics.charsPerLine, text.length),
        });
      }

      return {
        lines,
        spaceBefore,
        spaceAfter,
        totalHeight: (lineCount * metrics.lineHeight + spaceBefore + spaceAfter) as Twip,
      };
    },

    measureRow(row): MeasuredRow {
      const explicit = row.trPr?.height?.value.value;
      const height = (explicit ?? metrics.rowHeight) as Twip;
      return { height, cellHeights: row.cells.map(() => height) };
    },
  };
}

/** Concatenated text of a paragraph, used for line-count estimation. */
export function flattenText(paragraph: Paragraph): string {
  let out = '';
  const visitInline = (nodes: readonly { kind: string }[]): void => {
    for (const n of nodes) {
      const node = n as Record<string, unknown> & { kind: string };
      if (node.kind === 'run') {
        for (const c of (node['children'] ?? []) as Array<{ kind: string; text?: string }>) {
          if (c.kind === 'text') out += c.text ?? '';
        }
      } else if (Array.isArray(node['children'])) {
        visitInline(node['children'] as Array<{ kind: string }>);
      }
    }
  };
  visitInline(paragraph.children);
  return out;
}

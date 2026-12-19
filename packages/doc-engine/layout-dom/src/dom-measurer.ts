/**
 * Browser implementation of `Measurer`.
 *
 * The approach the plan settled on for the spike: render a paragraph into a
 * hidden container at the real content width, then read its line boxes back with
 * `Range.getClientRects()`.
 *
 * That single call buys browser-grade line breaking, font shaping, kerning, and
 * bidi reordering — the parts genuinely infeasible to reimplement — while page
 * composition stays ours, in `@agmx/layout`, where Word-fidelity actually lives.
 *
 * Cost control matters here, because this is the part that degrades on long
 * documents. Two measures: a metrics cache keyed by text plus resolved run
 * properties (contracts repeat formatting relentlessly, so the hit rate is
 * high), and a single reused offscreen host rather than one element per
 * paragraph.
 */

import {
  cellMarginTwips,
  cellTextWidth,
  columnWidths,
  halfPointsToCssPx,
  paragraphLineBoxSize,
  paragraphStrutFontFamily,
  resolveParagraph,
  resolveRun,
  twipsToCssPx,
  type MeasureContext,
  type MeasuredParagraph,
  type MeasuredRow,
  type Measurer,
  type Paragraph,
  type Run,
  type RunProps,
  type Table,
  type TableRow,
  type Twip,
  type MeasuredLine,
  type BlockNode,
  type ResolvedParagraphProps,
  type ResolvedRunProps,
} from './deps.js';
import { lineHeightPx, naturalLineHeightRatio } from './font-metrics.js';

/** CSS pixels back to twips. Inverse of `twipsToCssPx`; see the units module. */
const CSS_PX_PER_INCH = 96;
const TWIPS_PER_INCH = 1440;
const pxToTwips = (px: number): Twip => Math.round((px / CSS_PX_PER_INCH) * TWIPS_PER_INCH) as Twip;

export interface DomMeasurerOptions {
  /** Document to build the offscreen host in. Defaults to `window.document`. */
  readonly doc?: Document;
  /** Cap on cached paragraph measurements. */
  readonly cacheLimit?: number;
}

export class DomMeasurer implements Measurer {
  readonly #doc: Document;
  readonly #host: HTMLElement;
  readonly #cache = new Map<string, MeasuredParagraph>();
  readonly #cacheLimit: number;

  constructor(options: DomMeasurerOptions = {}) {
    this.#doc = options.doc ?? globalThis.document;
    this.#cacheLimit = options.cacheLimit ?? 5000;

    const host = this.#doc.createElement('div');
    // Offscreen rather than `display:none`: a hidden element has no layout, so
    // getClientRects would return nothing at all.
    host.setAttribute('data-agmx-measure', '');
    host.style.cssText = [
      'position:absolute',
      'left:-99999px',
      'top:0',
      'visibility:hidden',
      'contain:layout style',
      'white-space:pre-wrap',
      'word-wrap:break-word',
    ].join(';');
    this.#doc.body.appendChild(host);
    this.#host = host;
  }

  dispose(): void {
    this.#host.remove();
    this.#cache.clear();
  }

  measureParagraph(paragraph: Paragraph, ctx: MeasureContext): MeasuredParagraph {
    const key = cacheKey(paragraph, ctx);
    const hit = this.#cache.get(key);
    if (hit !== undefined) return hit;

    // Resolved, not authored. A Heading1 carries no direct formatting at all —
    // its size, weight and spacing come entirely from the style — so measuring
    // the authored properties sizes every heading as body text.
    const pPr: ResolvedParagraphProps | undefined =
      ctx.resolve === undefined ? paragraph.pPr : resolveParagraph(ctx.resolve, paragraph);

    const spacing = pPr?.spacing;
    const indent = pPr?.indent;
    const indentStart = indent?.start?.value ?? 0;
    const indentEnd = indent?.end?.value ?? 0;
    const firstLine = indent?.firstLine?.value ?? 0;
    const hanging = indent?.hanging?.value ?? 0;

    const width = Math.max(1, ctx.availableWidth - indentStart - indentEnd) as Twip;

    const fontFamily = strutFontFamily(paragraph, ctx);
    this.#host.style.width = `${twipsToCssPx(width)}px`;
    this.#host.style.fontFamily = fontFamily;
    // The host's own size is the floor every line inherits, so it has to be the
    // paragraph's smallest run rather than a document-wide default — see
    // `paragraphLineBoxSize`. A fixed default silently inflates every line in
    // any paragraph set smaller than it.
    const fontSizePx = halfPointsToCssPx(strutSize(paragraph, ctx) as never);
    this.#host.style.fontSize = `${fontSizePx}px`;
    this.#host.style.textIndent = `${twipsToCssPx((firstLine - hanging) as Twip)}px`;

    // See `font-metrics.ts` / HANDOFF.md §7.7: a CSS unitless line-height
    // multiplies the em size, Word multiplies the font's own natural line
    // height, and the two agree only by coincidence (Arial, roughly). Probing
    // the real ratio and computing an explicit px value is what makes this
    // match Word rather than approximate it — which requires probing the
    // *paragraph's own* font (see `strutFontFamily`), not a document-wide
    // guess: a document set in Arial (ratio ≈1.15) probed against a fixed
    // Calibri default (ratio ≈1.22) runs every line ~6% too tall.
    const ratio = naturalLineHeightRatio(this.#doc, fontFamily, fontSizePx);
    this.#host.style.lineHeight = `${lineHeightPx(
      {
        ...(spacing?.line?.value === undefined ? {} : { value: spacing.line.value }),
        ...(spacing?.lineRule === undefined ? {} : { rule: spacing.lineRule }),
      },
      ratio,
      fontSizePx,
    )}px`;

    this.#host.textContent = '';

    // The list label occupies real space on the first line, so a clause numbered
    // `7.2(b)` wraps differently from an unnumbered one.
    const label = ctx.listLabels?.get(paragraph.id);
    const { text } = renderRuns(this.#doc, this.#host, paragraph, ctx, label?.text);

    const lines = readLineBoxes(this.#doc, this.#host, text.length);

    // A text box's content (`wps:txbx`/`w:txbxContent`) renders as a block
    // inside the run that carries its drawing, not as part of this line's
    // horizontal flow, so it cannot be measured via getClientRects the way
    // ordinary run text is. Folding its height in as one more "line" - after
    // whatever text already came before it - is what makes the paragraph's
    // own totalHeight (what the paginator actually reserves space for) true
    // to what the DOM will really render. Skipping this is exactly what let
    // a text box's real content render on top of whatever paragraph came
    // after it: the paginator believed the host paragraph took no more room
    // than its ordinary text.
    const textBoxHeight = this.#measureTextBoxes(paragraph.children, ctx);
    if (textBoxHeight > 0) {
      lines.push({
        height: textBoxHeight as Twip,
        startOffset: text.length,
        endOffset: text.length,
      });
    }

    const spaceBefore = (spacing?.before?.value ?? 0) as Twip;
    const spaceAfter = (spacing?.after?.value ?? 0) as Twip;
    const linesHeight = lines.reduce((n, l) => n + l.height, 0);

    const result: MeasuredParagraph = {
      lines,
      spaceBefore,
      spaceAfter,
      totalHeight: (linesHeight + spaceBefore + spaceAfter) as Twip,
    };

    if (this.#cache.size >= this.#cacheLimit) {
      // Cheap eviction: drop the oldest insertion. Contracts reuse formatting
      // heavily, so even a naive policy keeps the hit rate high.
      const oldest = this.#cache.keys().next().value;
      if (oldest !== undefined) this.#cache.delete(oldest);
    }
    this.#cache.set(key, result);
    return result;
  }

  measureRow(row: TableRow, table: Table, ctx: MeasureContext): MeasuredRow {
    // Cell widths come from `w:tblGrid`, not from dividing the page evenly.
    //
    // Even division looks like a reasonable simplification and is badly wrong in
    // practice: real contract tables are lopsided — a narrow label column beside
    // a wide clause column. Giving every column the same width makes the wide
    // one wrap to many more lines than it really does, so rows measure far
    // taller than they render and the paginator breaks the page while it is
    // still nearly empty. On the corpus that produced pages 12% full.
    const widths = columnWidths(table, ctx.availableWidth);

    const cellHeights: Twip[] = [];
    let column = 0;

    for (const cell of row.cells) {
      const inner = cellTextWidth(
        cell,
        table,
        widths,
        column,
        ctx.availableWidth,
      ) as Twip;
      column += Math.max(1, cell.tcPr?.gridSpan ?? 1);

      const margins = cell.tcPr?.margins ?? table.tblPr?.cellMargins;
      let height = this.#measureBlocks(cell.children, { ...ctx, availableWidth: inner }, 0);
      height += (cellMarginTwips(margins?.top) ?? 0) + (cellMarginTwips(margins?.bottom) ?? 0);
      cellHeights.push(height as Twip);
    }

    // A row is as tall as its tallest cell, but never shorter than an explicit
    // `w:trHeight` with hRule="exact" or "atLeast".
    const explicit = row.trPr?.height;
    const content = Math.max(0, ...cellHeights);
    const height =
      explicit?.rule === 'exact'
        ? explicit.value.value
        : Math.max(content, explicit?.value.value ?? 0);

    return { height: (height || 240) as Twip, cellHeights };
  }

  /**
   * Total height of block content inside a cell, including nested tables.
   *
   * Nested tables are not exotic — documents routinely use an outer table purely
   * for page layout and put the real content in tables inside it. Measuring only
   * the paragraphs and skipping those made such a cell measure as empty while it
   * rendered at full height, so the paginator placed a table that overflowed its
   * page six times over. Any cell child that occupies space has to be counted.
   *
   * `depth` guards against a document whose nesting is pathological or cyclic;
   * beyond the limit the content is ignored rather than hanging the tab.
   */
  #measureBlocks(blocks: readonly BlockNode[], ctx: MeasureContext, depth: number): number {
    if (depth > MAX_NESTING_DEPTH) return 0;

    let height = 0;
    for (const block of blocks) {
      switch (block.kind) {
        case 'paragraph':
          height += this.measureParagraph(block, ctx).totalHeight;
          break;
        case 'table': {
          const widths = columnWidths(block, ctx.availableWidth);
          for (const row of block.rows) {
            let tallest = 0;
            let column = 0;
            for (const cell of row.cells) {
              const inner = cellTextWidth(
                cell,
                block,
                widths,
                column,
                ctx.availableWidth,
              ) as Twip;
              column += Math.max(1, cell.tcPr?.gridSpan ?? 1);
              tallest = Math.max(
                tallest,
                this.#measureBlocks(cell.children, { ...ctx, availableWidth: inner }, depth + 1),
              );
            }
            const explicit = row.trPr?.height;
            height +=
              explicit?.rule === 'exact'
                ? explicit.value.value
                : Math.max(tallest, explicit?.value.value ?? 0) || 240;
          }
          break;
        }
        case 'contentControlBlock':
          // Selectable as a unit in Word, invisible to layout: the control
          // itself has no geometry of its own, so its wrapped clauses measure
          // exactly as if the wrapper were not there.
          height += this.#measureBlocks(block.children, ctx, depth + 1);
          break;
        case 'rawBlock':
          // Unmodelled block content contributes no measured height, which is
          // the honest answer for something we cannot lay out.
          break;
      }
    }
    return height;
  }

  /**
   * Total height of any text boxes reachable from a run of inline content.
   *
   * Generic child-walk, same shape as `renderRuns`' and `cacheKey`'s: a
   * text-box-carrying drawing can be nested inside a run, and a run inside a
   * hyperlink, field, or content control, so this has to look under whatever
   * wrapper is present rather than assuming "drawing" is always a direct
   * child of the paragraph's runs.
   */
  #measureTextBoxes(nodes: readonly { kind: string }[], ctx: MeasureContext): number {
    let height = 0;
    for (const node of nodes) {
      const n = node as {
        kind: string;
        anchored?: boolean;
        textBoxContent?: readonly BlockNode[];
        children?: readonly { kind: string }[];
      };
      if (n.kind === 'drawing') {
        // An anchored (`wp:anchor`) drawing floats out of the flow entirely —
        // the paginator places it at its own coordinates — so charging its
        // height to the anchor paragraph would reserve space twice and push
        // the real text down by the size of a shape that is not there.
        // Only an inline (`wp:inline`) text box occupies flow height.
        if (n.anchored !== true && n.textBoxContent !== undefined) {
          height += this.#measureBlocks(n.textBoxContent, ctx, 0);
        }
        continue;
      }
      if (n.children !== undefined) height += this.#measureTextBoxes(n.children, ctx);
    }
    return height;
  }
}

/** Deeper than any real document nests tables; beyond this we stop descending. */
const MAX_NESTING_DEPTH = 12;

/**
 * The size the measurement host takes, which every line box inherits as a floor.
 *
 * Without a style registry there is nothing to resolve against, so the caller's
 * default stands in.
 */
function strutSize(paragraph: Paragraph, ctx: MeasureContext): number {
  if (ctx.resolve === undefined) return ctx.defaultFontSizeHalfPoints;
  return paragraphLineBoxSize(ctx.resolve, paragraph, ctx.defaultFontSizeHalfPoints);
}

/**
 * The font family paired with `strutSize`'s size, for the line-height ratio
 * probe. Without a style registry there is nothing to resolve against, so
 * the caller's default stands in — same fallback as `strutSize`.
 */
function strutFontFamily(paragraph: Paragraph, ctx: MeasureContext): string {
  if (ctx.resolve === undefined) return ctx.defaultFontFamily;
  return paragraphStrutFontFamily(ctx.resolve, paragraph, ctx.defaultFontFamily);
}

// ---------------------------------------------------------------------------
// Rendering into the measurement host
// ---------------------------------------------------------------------------

/**
 * Build the paragraph's inline content as real DOM so the browser can break it.
 *
 * Deleted text is included: tracked deletions still occupy space until the
 * change is accepted, exactly as Word shows them.
 */
function renderRuns(
  doc: Document,
  host: HTMLElement,
  paragraph: Paragraph,
  ctx: MeasureContext,
  labelText?: string,
): { text: string } {
  let text = '';

  if (labelText !== undefined && labelText !== '') {
    const marker = doc.createElement('span');
    // A tab suffix is Word's default, so approximate the gap rather than
    // butting the label against the text and under-measuring the line.
    marker.textContent = `${labelText}  `;
    host.appendChild(marker);
    text += `${labelText}  `;
  }

  const emitRun = (run: Run): void => {
    const span = doc.createElement('span');
    const rPr: ResolvedRunProps | undefined =
      ctx.resolve === undefined ? run.rPr : resolveRun(ctx.resolve, paragraph, run);
    applyRunStyle(span, rPr, ctx);
    for (const content of run.children) {
      switch (content.kind) {
        case 'text':
          span.appendChild(doc.createTextNode(content.text));
          text += content.text;
          break;
        case 'tab':
          span.appendChild(doc.createTextNode('\t'));
          text += '\t';
          break;
        case 'break':
          span.appendChild(doc.createElement('br'));
          text += '\n';
          break;
        default:
          // Drawings and unmodelled run content: no measured contribution yet.
          break;
      }
    }
    host.appendChild(span);
  };

  const walk = (nodes: readonly { kind: string }[]): void => {
    for (const node of nodes) {
      const n = node as { kind: string; children?: readonly { kind: string }[] };
      if (n.kind === 'run') emitRun(node as Run);
      else if (n.children !== undefined) walk(n.children);
    }
  };
  walk(paragraph.children);

  // An empty paragraph still occupies one line.
  if (text === '') {
    host.appendChild(doc.createTextNode('​'));
    text = '​';
  }
  return { text };
}

function applyRunStyle(
  span: HTMLElement,
  rPr: ResolvedRunProps | RunProps | undefined,
  ctx: MeasureContext,
): void {
  const size = rPr?.size?.value ?? ctx.defaultFontSizeHalfPoints;
  span.style.fontSize = `${halfPointsToCssPx(size as never)}px`;
  if (rPr?.fonts?.ascii !== undefined) span.style.fontFamily = rPr.fonts.ascii;
  if (rPr?.bold?.value === true) span.style.fontWeight = 'bold';
  if (rPr?.italic?.value === true) span.style.fontStyle = 'italic';
  if (rPr?.caps?.value === true) span.style.textTransform = 'uppercase';
  if (rPr?.smallCaps?.value === true) span.style.fontVariant = 'small-caps';
  const spacingTwips = rPr?.spacing?.value;
  if (spacingTwips !== undefined) {
    span.style.letterSpacing = `${twipsToCssPx(spacingTwips as Twip)}px`;
  }
}

/**
 * Read line boxes back out of the laid-out host.
 *
 * `Range.getClientRects()` returns one rectangle per line box, which is exactly
 * the browser telling us where it decided to break. Rectangles are grouped by
 * their top edge because a line containing several styled runs yields several
 * rectangles sharing that edge.
 */
/**
 * Cluster per-run rectangles into physical lines.
 *
 * A line mixing run sizes — a bold 10.5pt heading fragment next to 8.5pt
 * italic detail text, both baseline-aligned on one visual line, is an
 * ordinary resume header line, not an edge case — produces one `getClientRects`
 * rectangle per run, and the smaller run's rectangle sits at a measurably
 * different `top` than the larger one's: smaller text is vertically centred on
 * the shared baseline, not top-aligned with it. A fixed pixel tolerance on
 * `top` alone breaks down as soon as the size difference is large enough to
 * exceed it, which silently counts one real line as two and, compounded across
 * a page, is exactly the kind of error that pushes a document one-page-in-Word
 * onto a second page here.
 *
 * The robust test is vertical overlap, not proximity: rectangles sharing a
 * baseline overlap in their [top, bottom) range regardless of how different
 * their sizes are, because that is what sharing a baseline means geometrically.
 *
 * But *any* overlap is too weak a test, and assuming otherwise cost a great
 * deal. These are glyph rectangles — ascent plus descent — not line boxes, and
 * a line box shorter than the font's natural height is completely ordinary:
 * `w:line="240" lineRule="auto"` gives Calibri a 1.0x line box around rects
 * about 1.2x its size. Consecutive lines then overlap by that difference, every
 * line chains into its neighbour, and a 97-line paragraph collapses into one
 * "line" 24,000 twips tall. Nothing can break inside a single line, so such a
 * paragraph could not be split, overflowed its page, and abandoned the rest of
 * it — eleven times over in one corpus file.
 *
 * So the rectangles must overlap *substantially*, not merely touch. Runs on one
 * line overlap almost completely — the smaller sits inside the larger's span —
 * while consecutive lines overlap only by the sliver that line-height clips.
 * Half the shorter rectangle separates the two comfortably: same-line overlap
 * is near 100%, consecutive-line overlap around 15%.
 *
 * Merging is transitive — a rect can bridge two previously-separate clusters
 * into one — so this rebuilds the row list on every rect rather than mutating a
 * single matched entry in place.
 */
const SAME_LINE_OVERLAP = 0.5;

export function groupIntoLines(
  rects: readonly { top: number; bottom: number }[],
): Array<{ top: number; bottom: number }> {
  let rows: Array<{ top: number; bottom: number }> = [];

  const sharesLine = (
    a: { top: number; bottom: number },
    b: { top: number; bottom: number },
  ): boolean => {
    const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (overlap <= 0) return false;
    // A zero-height rect has no proportion to take, so any overlap counts.
    const shorter = Math.min(a.bottom - a.top, b.bottom - b.top);
    return shorter <= 0 || overlap >= shorter * SAME_LINE_OVERLAP;
  };

  for (const rect of rects) {
    const overlapping: Array<{ top: number; bottom: number }> = [];
    const remaining: Array<{ top: number; bottom: number }> = [];
    for (const row of rows) {
      if (sharesLine(rect, row)) overlapping.push(row);
      else remaining.push(row);
    }

    const top = Math.min(rect.top, ...overlapping.map((r) => r.top));
    const bottom = Math.max(rect.bottom, ...overlapping.map((r) => r.bottom));
    remaining.push({ top, bottom });
    rows = remaining;
  }

  return rows;
}

function readLineBoxes(doc: Document, host: HTMLElement, textLength: number): MeasuredLine[] {
  const range = doc.createRange();
  range.selectNodeContents(host);
  const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0 || r.height > 0);

  if (rects.length === 0) {
    const fallback = host.getBoundingClientRect().height || 16;
    return [{ height: pxToTwips(fallback), startOffset: 0, endOffset: textLength }];
  }

  const rows = groupIntoLines(rects);
  rows.sort((a, b) => a.top - b.top);

  // Client rects follow the *font* — ascent plus descent — but a page advances
  // by the *line box*, which is what `line-height` sets. The two differ for
  // every paragraph whose line-height is not the font's natural height, and
  // `w:line="240" lineRule="auto"` (plain single spacing, the commonest setting
  // there is) is exactly such a case: Calibri's rects are about 1.2x its size
  // while the line box is 1.0x.
  //
  // Taking the rects as line heights therefore over-measured almost every
  // paragraph by ~8%. That sounds survivable and is not: on a document whose
  // page structure comes from explicit breaks, each run of content sits just
  // under a page, and 8% is the difference between fitting and spilling one
  // line onto a page of its own. It turned a 24-page document into 35.
  //
  // The host's own laid-out height is the ground truth here — it is the height
  // the renderer will reproduce, because it *is* the browser laying the
  // paragraph out. Distributing it across the lines in proportion to their
  // rects keeps a line of mixed run sizes taller than its neighbours while
  // making the total exactly right.
  const laidOut = host.getBoundingClientRect().height;
  const rectTotal = rows.reduce((n, r) => n + Math.max(0, r.bottom - r.top), 0);
  const scale = rectTotal > 0 && laidOut > 0 ? laidOut / rectTotal : 1;

  const perLine = Math.max(1, Math.ceil(textLength / rows.length));
  return rows.map((row, i) => ({
    height: pxToTwips(Math.max(1, (row.bottom - row.top) * scale)),
    startOffset: Math.min(i * perLine, textLength),
    endOffset: Math.min((i + 1) * perLine, textLength),
  }));
}

// ---------------------------------------------------------------------------
// Cache key
// ---------------------------------------------------------------------------

/**
 * Identify a paragraph by everything that affects its measurement, and nothing
 * else. Two paragraphs with the same text, formatting, and width measure the
 * same, whatever their node ids — which is what makes the cache useful across a
 * contract that repeats a clause style hundreds of times.
 */
function cacheKey(paragraph: Paragraph, ctx: MeasureContext): string {
  const parts: string[] = [
    String(ctx.availableWidth),
    // The strut is part of what was measured, so two paragraphs that differ
    // only in their smallest run — size or family — must not share a cache
    // entry. Family matters here too now: it feeds the line-height ratio.
    String(strutSize(paragraph, ctx)),
    strutFontFamily(paragraph, ctx),
  ];

  const pPr =
    ctx.resolve === undefined ? paragraph.pPr : resolveParagraph(ctx.resolve, paragraph);

  // The label is part of the measured content, so it belongs in the key.
  const label = ctx.listLabels?.get(paragraph.id);
  if (label !== undefined) parts.push(`lbl:${label.text}`);

  if (pPr !== undefined) {
    const s = pPr.spacing;
    const i = pPr.indent;
    parts.push(
      `sp:${s?.before?.value ?? ''},${s?.after?.value ?? ''},${s?.line?.value ?? ''},${s?.lineRule ?? ''}`,
      `in:${i?.start?.value ?? ''},${i?.end?.value ?? ''},${i?.firstLine?.value ?? ''},${i?.hanging?.value ?? ''}`,
      `st:${pPr.styleId ?? ''}`,
    );
  }

  const walk = (nodes: readonly { kind: string }[]): void => {
    for (const node of nodes) {
      const n = node as {
        kind: string;
        rPr?: RunProps;
        children?: readonly { kind: string; text?: string }[];
      };
      if (n.kind === 'run') {
        // Resolved, so two runs with identical text but different styles do not
        // collide in the cache and measure as the same height.
        const r =
          ctx.resolve === undefined
            ? n.rPr
            : resolveRun(ctx.resolve, paragraph, node as unknown as Run);
        parts.push(
          `r:${r?.size?.value ?? ''},${r?.fonts?.ascii ?? ''},${r?.bold?.value === true ? 1 : 0}`,
          `${r?.italic?.value === true ? 1 : 0},${r?.caps?.value === true ? 1 : 0}`,
        );
        for (const c of n.children ?? []) {
          if (c.kind === 'text') parts.push(c.text ?? '');
          else if (c.kind === 'tab') parts.push('\t');
          else if (c.kind === 'break') parts.push('\n');
        }
      } else if (n.children !== undefined) {
        walk(n.children as readonly { kind: string }[]);
      }
    }
  };
  walk(paragraph.children);

  return parts.join('');
}

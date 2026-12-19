/**
 * Page composition.
 *
 * Given measured blocks and a section's page geometry, decide where pages break.
 * This is the part of layout that Word-fidelity actually turns on, and the part
 * a naive "render into a scrolling div" approach never does at all.
 *
 * Pure by construction — no DOM, no globals — so every rule below is an ordinary
 * unit test against recorded metrics.
 */

import type {
  BlockNode,
  DrawingAnchorAxis,
  DrawingContent,
  FloatingTableProps,
  ListLabel,
  Paragraph,
  ResolveContext,
  SectionProperties,
  Table,
  TableCell,
  TableRow,
  Twip,
} from '@agmx/ooxml-model';

import { emuToTwips, resolveParagraph, type ResolvedParagraphProps } from '@agmx/ooxml-model';
import {
  measureBlocks,
  DEFAULT_FONT_FAMILY,
  DEFAULT_FONT_SIZE_HALF_POINTS,
  type MeasureContext,
  type MeasuredRow,
  type Measurer,
} from './measure.js';
import { splitSections, startsNewPage, type DocumentSection } from './sections.js';
import { cellMarginTwips, cellTextWidth, columnWidths } from './table.js';

/**
 * A block-level content control has no geometry of its own — Word treats it as
 * a selection boundary around ordinary blocks, not a layout unit — so it is
 * transparent to pagination: unwrapped into its children, recursively, before
 * placement. `DomMeasurer` already treats it the same way for measurement; if
 * this didn't, a control's wrapped clauses would silently fail to place at all,
 * since nothing below matches a placement rule for their wrapper's own kind.
 */
function flattenContentControls(blocks: readonly BlockNode[]): readonly BlockNode[] {
  const out: BlockNode[] = [];
  for (const block of blocks) {
    if (block.kind === 'contentControlBlock') out.push(...flattenContentControls(block.children));
    else out.push(block);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Output model
// ---------------------------------------------------------------------------

/** A block, or part of one, placed on a page. */
export interface PlacedBlock {
  readonly nodeId: string;
  /**
   * `'drawing'` is not a block kind — a floating drawing (`wp:anchor`) is
   * inline content that leaves the flow entirely, so it is placed like a
   * block while its id resolves against the document's drawings rather than
   * its top-level blocks.
   */
  readonly kind: BlockNode['kind'] | 'drawing';
  /** Offset from the top of the content area. */
  readonly y: Twip;
  readonly height: Twip;
  /**
   * Which lines of the paragraph landed here. Absent when the whole block did.
   * A paragraph split across pages appears once per page with disjoint ranges.
   */
  readonly lineRange?: { readonly start: number; readonly end: number };
  /** Which table rows landed here, for a split table. */
  readonly rowRange?: { readonly start: number; readonly end: number };
  /**
   * One band of a row that is itself taller than the space available.
   *
   * Word breaks such a row at a line boundary and continues it on the next
   * page, keeping the columns aligned. The break is a single cut across the
   * whole row, so every cell's window starts at the same height; what differs
   * is where each window *ends*, since a cell whose content ran out earlier
   * contributes nothing below that point.
   */
  readonly rowSplit?: {
    readonly rowIndex: number;
    readonly cells: readonly { readonly offset: Twip; readonly height: Twip }[];
  };
  /** True when this is the tail of a block that began on an earlier page. */
  readonly continued?: boolean;
  /**
   * Present for a floating table (`w:tblpPr`): position it at these fixed
   * coordinates instead of the normal stacked flow. `y` here is then a
   * best-effort placement, not the real flow offset — see `placeFloatingTable`.
   */
  readonly floating?: { readonly x: Twip; readonly y: Twip; readonly width?: Twip };
}

export interface Page {
  readonly index: number;
  readonly widthTwips: Twip;
  readonly heightTwips: Twip;
  readonly margins: {
    readonly top: Twip;
    readonly right: Twip;
    readonly bottom: Twip;
    readonly left: Twip;
  };
  readonly blocks: readonly PlacedBlock[];
  /**
   * Distance from the top edge of the page to the header, and from the bottom
   * edge to the footer (`w:pgMar/@w:header` and `@w:footer`).
   *
   * Deliberately not the same as the top and bottom margins: the header sits
   * *inside* the margin band, above where body text starts. Positioning it at
   * the top margin instead puts it on the first line of the document.
   */
  readonly headerDistance: Twip;
  readonly footerDistance: Twip;
  /**
   * Which section this page belongs to.
   *
   * Headers and footers are declared per section, so the renderer needs to get
   * from a page back to the section whose refs apply to it.
   */
  readonly sectionIndex: number;
  /** Content height actually used, for diagnostics and the fidelity report. */
  readonly usedHeight: Twip;
  /**
   * Content on this page exceeds the content box.
   *
   * Only happens when a single indivisible unit is taller than a whole page —
   * in practice a table row we cannot yet split. Placing it anyway is what makes
   * pagination terminate, so this is a deliberate, reported compromise rather
   * than a silent one: the page really does look wrong, and a preview that hides
   * that is worse than one that admits it.
   */
  readonly overflows?: boolean;
}

export interface LayoutResult {
  readonly pages: readonly Page[];
  /** The sections the body was split into, in document order. */
  readonly sections: readonly DocumentSection[];
  /** Blocks the paginator could not place at all. Should always be empty. */
  readonly overflow: readonly string[];
  /**
   * Blocks force-placed beyond the page bottom because they could not be split.
   *
   * The known gap this reports is table rows taller than a page. Word splits
   * those across pages at line boundaries within each cell, keeping columns
   * aligned; we do not do that yet, and it is required for the Phase 2
   * acceptance criterion of break positions matching Word.
   */
  readonly oversized: readonly OversizedBlock[];
}

export interface OversizedBlock {
  readonly nodeId: string;
  readonly kind: BlockNode['kind'];
  readonly pageIndex: number;
  /** How much taller than the content box, in twips. */
  readonly excess: Twip;
  readonly reason: 'unsplittable-row' | 'unsplittable-line';
}

// ---------------------------------------------------------------------------
// Page geometry
// ---------------------------------------------------------------------------

/** US Letter, the default when a section declares nothing. */
const DEFAULT_PAGE = {
  width: 12240 as Twip,
  height: 15840 as Twip,
  top: 1440 as Twip,
  right: 1440 as Twip,
  bottom: 1440 as Twip,
  left: 1440 as Twip,
};

export interface PageGeometry {
  readonly width: Twip;
  readonly height: Twip;
  readonly top: Twip;
  readonly right: Twip;
  readonly bottom: Twip;
  readonly left: Twip;
  readonly headerDistance: Twip;
  readonly footerDistance: Twip;
  /** Height available for body content. */
  readonly contentHeight: Twip;
  readonly contentWidth: Twip;
}

/**
 * How much room the header and footer actually need on a given page.
 *
 * A header lives inside the top margin band, between `w:pgMar/@w:header` and
 * the start of the text — but nothing forces it to fit there. When it does not,
 * Word starts the body text below it rather than letting the two collide, so a
 * tall header effectively grows the margin for that page. Ignoring this draws
 * the header straight through the first lines of body text.
 */
export interface PageInsets {
  readonly headerHeight?: number;
  readonly footerHeight?: number;
}

export function geometryFor(
  section: SectionProperties | undefined,
  insets?: PageInsets,
): PageGeometry {
  const size = section?.pageSize;
  const margins = section?.pageMargins;

  let width = size?.width?.value ?? DEFAULT_PAGE.width;
  let height = size?.height?.value ?? DEFAULT_PAGE.height;

  // `w:orient` is advisory: Word swaps the stored dimensions itself, so a file
  // can legitimately carry landscape orientation with width already > height.
  // Only swap when the declared orientation disagrees with the dimensions.
  if (size?.orientation === 'landscape' && height > width) {
    [width, height] = [height, width];
  }

  const top = margins?.top?.value ?? DEFAULT_PAGE.top;
  const right = margins?.right?.value ?? DEFAULT_PAGE.right;
  const bottom = margins?.bottom?.value ?? DEFAULT_PAGE.bottom;
  const left = margins?.left?.value ?? DEFAULT_PAGE.left;
  // Word's defaults are 0.5in for both when a document does not say.
  const headerDistance = margins?.header?.value ?? 720;
  const footerDistance = margins?.footer?.value ?? 720;

  // The margin is a floor, not the answer: a header taller than the band
  // between `@w:header` and the text pushes the text down instead of
  // overlapping it, and the same holds for a footer rising from the bottom.
  const effectiveTop = Math.max(top, headerDistance + (insets?.headerHeight ?? 0));
  const effectiveBottom = Math.max(bottom, footerDistance + (insets?.footerHeight ?? 0));

  return {
    width: width as Twip,
    height: height as Twip,
    top: effectiveTop as Twip,
    right: right as Twip,
    bottom: effectiveBottom as Twip,
    left: left as Twip,
    headerDistance: headerDistance as Twip,
    footerDistance: footerDistance as Twip,
    contentHeight: Math.max(0, height - effectiveTop - effectiveBottom) as Twip,
    contentWidth: Math.max(0, width - left - right) as Twip,
  };
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export interface PaginateOptions {
  /**
   * Minimum lines of a paragraph allowed alone at the bottom of a page (orphan)
   * or the top of the next (widow). Word's own default is 2, applied when
   * `w:widowControl` is on — which it is unless a document turns it off.
   */
  readonly widowOrphanLines?: number;
  /** Guard against a pathological document producing unbounded pages. */
  readonly maxPages?: number;
  /** Styles and numbering, so measurement sees resolved properties. */
  readonly resolve?: ResolveContext;
  /** Precomputed list labels by paragraph id. */
  readonly listLabels?: ReadonlyMap<string, ListLabel>;
  /**
   * The header and footer bodies that apply to one page, so their measured
   * height can push the body text clear of them.
   *
   * Asked per page rather than per section because the variant in force
   * changes within a section — a title page, or an even/odd pair — and those
   * variants routinely differ in height. Which variant applies is the
   * caller's rule to apply (`w:titlePg`, `w:evenAndOddHeaders`); this only
   * needs the answer. Left unset, headers are assumed to fit their band.
   */
  readonly headerFooterFor?: (
    section: DocumentSection,
    pageIndexInSection: number,
  ) => { readonly header?: readonly BlockNode[]; readonly footer?: readonly BlockNode[] };
}

const DEFAULTS = { widowOrphanLines: 2, maxPages: 2000 };

// ---------------------------------------------------------------------------
// The paginator
// ---------------------------------------------------------------------------

interface Cursor {
  pages: Page[];
  current: PlacedBlock[];
  y: number;
}

/**
 * A page left open at the end of a section, for the next one to keep filling.
 *
 * This is what makes `w:type="continuous"` mean anything: such a section
 * continues down the page the previous one was on. It carries its geometry and
 * owning section with it, because the page is already open — its size, margins
 * and header were settled when it began, and a section joining midway cannot
 * retroactively change them.
 */
interface OpenPage {
  blocks: PlacedBlock[];
  y: number;
  geom: PageGeometry;
  /** The section that opened the page, whose geometry it is drawn at. */
  sectionIndex: number;
}

/**
 * Can `next` carry on down the page `current` leaves open?
 *
 * Only when it says so *and* the two are the same size of paper. A sheet cannot
 * be two sizes at once, so a continuous section that changes the page dimensions
 * gets a new page after all — Word resolves it the same way rather than drawing
 * one section at the other's size.
 *
 * Margins deliberately do **not** disqualify it. Changing them across a
 * continuous break is ordinary — it is how a document narrows the text column
 * partway down — and the shared page simply keeps the margins it was opened
 * with, the new ones taking effect on the pages the joining section opens for
 * itself. Treating a margin change as grounds for a page break costs a page
 * every time, which on the Rainsoft agreement was two of them.
 */
function continuesOnSamePage(
  current: SectionProperties | undefined,
  next: SectionProperties | undefined,
): boolean {
  if (startsNewPage(next)) return false;
  const a = geometryFor(current);
  const b = geometryFor(next);
  return a.width === b.width && a.height === b.height;
}

/**
 * Lay out a body across pages.
 *
 * Splits into sections first: a section owns page geometry and its own header
 * and footer set, so laying a multi-section document out as one applies the
 * wrong page size and the wrong headers to most of it.
 */
export function paginate(
  blocks: readonly BlockNode[],
  finalSection: SectionProperties | undefined,
  measurer: Measurer,
  options: PaginateOptions = {},
): LayoutResult {
  const sections = splitSections(blocks, finalSection);

  const pages: Page[] = [];
  const overflow: string[] = [];
  const oversized: OversizedBlock[] = [];

  // A `continuous` section carries on where the previous one left off, so the
  // page still being filled is handed from one section to the next rather than
  // each being laid out in isolation. Getting this wrong is expensive: every
  // section break then starts a page, and a contract that changes column layout
  // six times gains six near-empty pages.
  let open: OpenPage | undefined;

  for (const [i, section] of sections.entries()) {
    const next = sections[i + 1];
    const handOver = next !== undefined && continuesOnSamePage(section.properties, next.properties);

    const result = paginateSection(section, measurer, options, pages.length, open, handOver);
    pages.push(...result.pages);
    overflow.push(...result.overflow);
    oversized.push(...result.oversized);
    open = result.open;
  }

  // Re-index after concatenation so page numbers run across the document.
  return {
    pages: pages.map((p, index) => (p.index === index ? p : { ...p, index })),
    sections,
    overflow,
    oversized,
  };
}

/**
 * Lay out one section.
 *
 * `carry` is a page the previous section left open, which this one continues
 * filling. `handOver` says the *next* section will continue on this one's last
 * page, so it is returned open instead of being flushed.
 */
function paginateSection(
  documentSection: DocumentSection,
  measurer: Measurer,
  options: PaginateOptions,
  pageOffset: number,
  carry: OpenPage | undefined,
  handOver: boolean,
): {
  pages: Page[];
  overflow: string[];
  oversized: OversizedBlock[];
  open?: OpenPage;
} {
  const blocks = flattenContentControls(documentSection.blocks);
  const section = documentSection.properties;
  const widowOrphan = options.widowOrphanLines ?? DEFAULTS.widowOrphanLines;
  const maxPages = options.maxPages ?? DEFAULTS.maxPages;

  // Page width never depends on the header, so the measurement context can be
  // built from the unadjusted geometry — and has to be, since measuring the
  // header is what produces the adjustment.
  const base = geometryFor(section);
  const ctx: MeasureContext = {
    availableWidth: base.contentWidth,
    defaultFontSizeHalfPoints: DEFAULT_FONT_SIZE_HALF_POINTS,
    defaultFontFamily: DEFAULT_FONT_FAMILY,
    ...(options.resolve === undefined ? {} : { resolve: options.resolve }),
    ...(options.listLabels === undefined ? {} : { listLabels: options.listLabels }),
  };

  /**
   * Geometry for one page of this section.
   *
   * Recomputed per page because the header in force can change within a
   * section — a title page, an even/odd pair — and a taller variant takes
   * more room from the body than a shorter one.
   */
  const geometryForPage = (pageIndexInSection: number): PageGeometry => {
    const parts = options.headerFooterFor?.(documentSection, pageIndexInSection);
    if (parts === undefined) return base;
    const headerHeight = parts.header === undefined ? 0 : measureBlocks(parts.header, measurer, ctx);
    const footerHeight = parts.footer === undefined ? 0 : measureBlocks(parts.footer, measurer, ctx);
    if (headerHeight === 0 && footerHeight === 0) return base;
    return geometryFor(section, { headerHeight, footerHeight });
  };

  // Which page of *this* section we are on, for header/footer selection. A
  // carried page is not one of them — it belongs to the section that opened it
  // — so counting starts one earlier and reaches 0 when that page is flushed.
  let sectionPageIndex = carry === undefined ? 0 : -1;

  // Reassigned as each page begins; every read below is of the page being
  // filled right now, which is what makes the per-page adjustment work. A
  // carried page keeps the geometry it was opened with: it is already on paper.
  let geom = carry?.geom ?? geometryForPage(0);

  // The page belongs to whoever opened it, which is also whose size it is drawn
  // at, so a page shared by two sections is reported under the first.
  let owner = carry?.sectionIndex ?? documentSection.index;

  const cursor: Cursor = {
    pages: [],
    current: carry?.blocks ?? [],
    y: carry?.y ?? 0,
  };
  const overflow: string[] = [];
  const oversized: OversizedBlock[] = [];

  const flushPage = (): void => {
    const excess = cursor.y - geom.contentHeight;
    cursor.pages.push({
      index: pageOffset + cursor.pages.length,
      widthTwips: geom.width,
      heightTwips: geom.height,
      margins: { top: geom.top, right: geom.right, bottom: geom.bottom, left: geom.left },
      headerDistance: geom.headerDistance,
      footerDistance: geom.footerDistance,
      sectionIndex: owner,
      blocks: cursor.current,
      usedHeight: cursor.y as Twip,
      ...(excess > 0 ? { overflows: true } : {}),
    });
    cursor.current = [];
    cursor.y = 0;
    owner = documentSection.index;
    sectionPageIndex++;
    geom = geometryForPage(sectionPageIndex);
  };

  /** Record a unit we had to force-place because it could not be divided. */
  const recordOversized = (
    nodeId: string,
    kind: BlockNode['kind'],
    height: number,
    reason: OversizedBlock['reason'],
  ): void => {
    const excess = height - geom.contentHeight;
    if (excess > 0) {
      oversized.push({
        nodeId,
        kind,
        pageIndex: pageOffset + cursor.pages.length,
        excess: excess as Twip,
        reason,
      });
    }
  };

  const remaining = (): number => geom.contentHeight - cursor.y;

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (block === undefined) continue;
    if (cursor.pages.length >= maxPages) {
      overflow.push(block.id);
      continue;
    }

    switch (block.kind) {
      case 'paragraph':
        placeParagraph(block, blocks, i);
        // A manual page break (`w:br w:type="page"`) is a run inside the
        // paragraph, not a paragraph property, so it cannot be caught by the
        // `pageBreakBefore` check placeParagraph already does. Word always
        // starts a new page here; missing it is why cover pages, checklists,
        // and section-opener content silently end up sharing a page with
        // whatever follows the break, overlapping it. Only forcing the break
        // when content actually follows in this section avoids emitting a
        // pointless blank page when the break is the last thing in a section.
        if (hasHardPageBreak(block) && i < blocks.length - 1) flushPage();
        break;
      case 'table':
        placeTable(block);
        break;
      case 'rawBlock':
        // Unmodelled block content occupies no measured space. It still holds a
        // position so export order is preserved; it simply does not affect
        // where pages break, which is the honest behaviour for something we
        // cannot lay out.
        cursor.current.push({
          nodeId: block.id,
          kind: 'rawBlock',
          y: cursor.y as Twip,
          height: 0 as Twip,
        });
        break;
      case 'contentControlBlock':
        // Never reached: flattenContentControls() unwraps these into `blocks`
        // before this loop runs. Listed for exhaustiveness, not behaviour.
        break;
    }
  }

  // Hand the still-open page to the next section rather than closing it. Even
  // an empty one is handed on: a continuous section that contributes nothing
  // must not cost a page, which is the whole point.
  if (handOver) {
    return {
      pages: cursor.pages,
      overflow,
      oversized,
      open: { blocks: cursor.current, y: cursor.y, geom, sectionIndex: owner },
    };
  }

  // A section with no content still contributes a page when it starts one —
  // that is how a document produces a deliberately blank page. A section
  // continuing onto a carried page never does: the page already exists.
  const wouldBeBlank = cursor.pages.length === 0 && carry === undefined && startsNewPage(section);
  if (cursor.current.length > 0 || wouldBeBlank) {
    flushPage();
  }
  return { pages: cursor.pages, overflow, oversized };

  // --- placement ---------------------------------------------------------

  function placeParagraph(
    paragraph: Paragraph,
    all: readonly BlockNode[],
    index: number,
  ): void {
    // An explicit page break before this paragraph wins over everything else.
    const pPr = resolvedParagraphProps(ctx, paragraph);

    if (pPr?.pageBreakBefore?.value === true && cursor.current.length > 0) {
      flushPage();
    }

    const measured = measurer.measureParagraph(paragraph, ctx);
    const lines = measured.lines;

    // keep-with-next: the paragraph must not be the last thing on a page while
    // the following block starts the next one. Contract headings depend on this
    // — a clause title stranded at a page foot reads as a formatting error.
    const keepNext = pPr?.keepNext?.value === true;
    const keepLines = pPr?.keepLines?.value === true;

    // Fast path: it fits whole.
    if (measured.totalHeight <= remaining()) {
      const placed: PlacedBlock = {
        nodeId: paragraph.id,
        kind: 'paragraph',
        y: cursor.y as Twip,
        height: measured.totalHeight,
      };

      if (keepNext && wouldStrand(all, index, measured)) {
        flushPage();
        cursor.current.push({ ...placed, y: cursor.y as Twip });
      } else {
        cursor.current.push(placed);
      }
      placeAnchoredDrawings(paragraph, cursor.y);
      cursor.y += measured.totalHeight;
      return;
    }

    // It does not fit. `w:keepLines` forbids splitting it at all, so move the
    // whole paragraph to the next page — unless it is taller than a page, in
    // which case splitting is the only option that terminates.
    if (keepLines && measured.totalHeight <= geom.contentHeight) {
      flushPage();
      cursor.current.push({
        nodeId: paragraph.id,
        kind: 'paragraph',
        y: 0 as Twip,
        height: measured.totalHeight,
      });
      placeAnchoredDrawings(paragraph, 0);
      cursor.y = measured.totalHeight;
      return;
    }

    splitParagraphAcrossPages(paragraph, measured.lines, measured.spaceBefore, measured.spaceAfter);

    function splitParagraphAcrossPages(
      p: Paragraph,
      allLines: typeof lines,
      before: Twip,
      after: Twip,
    ): void {
      let lineIndex = 0;
      let first = true;
      // Anchored drawings belong to the paragraph as a whole, so they are
      // emitted once, against wherever its first fragment actually lands.
      // Tracked separately from `first`, which also goes false on the
      // "nothing fits here, move to the next page" path before anything is
      // placed at all.
      let floatsPlaced = false;

      while (lineIndex < allLines.length) {
        const budget = remaining() - (first ? before : 0);
        let taken = 0;
        let used = 0;

        while (lineIndex + taken < allLines.length) {
          const line = allLines[lineIndex + taken];
          if (line === undefined) break;
          if (used + line.height > budget) break;
          used += line.height;
          taken++;
        }

        const linesLeft = allLines.length - lineIndex - taken;

        // Widow and orphan control. Leaving one line behind at a page break is
        // the single most visible pagination defect, so refuse both cases:
        // too few lines placed here (orphan), or too few carried over (widow).
        if (taken > 0 && taken < widowOrphan && cursor.current.length > 0) {
          flushPage();
          first = true;
          continue;
        }
        if (linesLeft > 0 && linesLeft < widowOrphan && taken >= widowOrphan) {
          const giveBack = widowOrphan - linesLeft;
          taken = Math.max(widowOrphan, taken - giveBack);
          used = 0;
          for (let k = 0; k < taken; k++) used += allLines[lineIndex + k]?.height ?? 0;
        }

        if (taken === 0) {
          // Nothing fits in what remains. Start a fresh page — unless we are
          // already at the top of one, in which case a single line is taller
          // than the page and forcing it through is the only way to terminate.
          //
          // `first` stays `true` across this retry — nothing has actually
          // been placed for this paragraph yet, so its next placement (now
          // on the fresh page) is still its genuine first fragment, the same
          // way the widow-control branch just above already resets `first
          // = true` after its own flush-and-retry. This one used to set
          // `first = false` here instead, which — since `first` also gates
          // `continued` on the placed block below (`...(first ? {} : {
          // continued: true })`) — wrongly marked an untouched paragraph's
          // real first placement as a *continuation*, which is what
          // suppresses its list bullet/number in `PageView.tsx` (`data-
          // continued` → no marker). A short list item that simply doesn't
          // fit in the sliver of room left at the bottom of a page and
          // moves whole to the next one is not a continuation of anything.
          if (cursor.current.length > 0 || cursor.y > 0) {
            flushPage();
            continue;
          }
          taken = 1;
          used = allLines[lineIndex]?.height ?? 0;
          recordOversized(p.id, 'paragraph', used, 'unsplittable-line');
        }

        const isTail = lineIndex + taken >= allLines.length;
        const height = (used + (first ? before : 0) + (isTail ? after : 0)) as Twip;

        cursor.current.push({
          nodeId: p.id,
          kind: 'paragraph',
          y: cursor.y as Twip,
          height,
          lineRange: { start: lineIndex, end: lineIndex + taken },
          ...(first ? {} : { continued: true }),
        });
        if (!floatsPlaced) {
          placeAnchoredDrawings(p, cursor.y);
          floatsPlaced = true;
        }
        cursor.y += height;
        lineIndex += taken;
        first = false;

        if (lineIndex < allLines.length) flushPage();
      }
    }
  }

  /**
   * Would placing this paragraph leave it alone at the bottom of the page while
   * the block it must stay with begins the next one?
   */
  function wouldStrand(
    all: readonly BlockNode[],
    index: number,
    measured: { totalHeight: Twip },
  ): boolean {
    const next = all[index + 1];
    if (next === undefined) return false;
    const after = geom.contentHeight - (cursor.y + measured.totalHeight);
    // A conservative probe: if less than two default lines remain, the next
    // block almost certainly starts on the following page.
    return after < 480 && cursor.current.length > 0;
  }

  function placeTable(table: Table): void {
    const floating = table.tblPr?.floating;
    if (floating !== undefined) {
      placeFloatingTable(table, floating);
      return;
    }

    const rows = table.rows;
    const widths = columnWidths(table, geom.contentWidth);
    let rowIndex = 0;

    while (rowIndex < rows.length) {
      const startRow = rowIndex;
      let used = 0;

      // Take as many whole rows as the remaining space allows.
      while (rowIndex < rows.length) {
        const row = rows[rowIndex];
        if (row === undefined) break;
        const measured = measurer.measureRow(row, table, ctx);
        if (used + measured.height > remaining()) break;
        used += measured.height;
        rowIndex++;
      }

      if (rowIndex > startRow) {
        cursor.current.push({
          nodeId: table.id,
          kind: 'table',
          y: cursor.y as Twip,
          height: used as Twip,
          rowRange: { start: startRow, end: rowIndex },
          ...(startRow > 0 ? { continued: true } : {}),
        });
        cursor.y += used;
      }

      if (rowIndex >= rows.length) break;

      // The next row does not fit in what is left of the page.
      const row = rows[rowIndex];
      if (row === undefined) break;
      const measured = measurer.measureRow(row, table, ctx);

      // A row that does not fit here is broken across the boundary, not moved
      // whole. Word does this by default (`w:cantSplit` is what turns it off),
      // and on the corpus it is the single largest source of wasted space:
      // measured across the 969 KB contract, tables moving whole rather than
      // starting in the room left behind accounted for 31,258 twips — about
      // 3.6 pages of the file's overrun, and 97% of all space lost to blocks
      // that did not fit.
      //
      // The floor stops the opposite defect. Breaking into whatever scrap is
      // left strands a line or two of a row at the foot of a page, which reads
      // as a rendering fault rather than a page break; below it the row moves
      // whole as before. Two default lines is the same threshold `wouldStrand`
      // uses for the paragraph case.
      const usableRemainder = remaining() >= MIN_ROW_SPLIT_REMAINDER;
      if (
        row.trPr?.cantSplit?.value !== true &&
        (measured.height > geom.contentHeight || usableRemainder) &&
        splitRowAcrossPages(table, rowIndex, widths, measured)
      ) {
        rowIndex++;
        continue;
      }

      // `w:cantSplit`, or a row whose height comes from `w:trHeight` and so
      // offers nowhere to break: it has to move whole to the next page.
      if (cursor.current.length > 0 || cursor.y > 0) {
        flushPage();
        continue;
      }

      // Taller than a whole empty page and not breakable. Placing it anyway is
      // what makes this loop terminate; the alternative is looping forever
      // looking for a page it will never fit on. Reported, not hidden.
      const forced = measured.height;
      recordOversized(table.id, 'table', forced, 'unsplittable-row');
      cursor.current.push({
        nodeId: table.id,
        kind: 'table',
        y: cursor.y as Twip,
        height: forced as Twip,
        rowRange: { start: rowIndex, end: rowIndex + 1 },
        ...(rowIndex > 0 ? { continued: true } : {}),
      });
      cursor.y += forced;
      rowIndex++;

      if (rowIndex < rows.length) flushPage();
    }
  }

  /**
   * Break one row across as many pages as its content needs.
   *
   * A row breaks at **one horizontal cut shared by every cell**, because that
   * is the only thing a page boundary can be: the cells of a row are laid out
   * from a common top, so a single y-position slices all of them at once. Each
   * cell then shows the part of its own content between this cut and the last,
   * and a cell whose content ended earlier simply contributes nothing further
   * and leaves white space — which is what Word draws.
   *
   * Letting each cell instead choose its own advance, and taking the band
   * height to be the largest of them, is wrong in a way that is easy to miss:
   * whenever the cell driving the height changes from one page to the next,
   * those per-page maxima sum to more than the row is tall. On a real contract
   * that manufactured 25,000 twips — three pages of height that no content
   * occupies. Sharing the cut makes the bands sum to exactly the row height by
   * construction.
   *
   * The cut may not fall past any still-unfinished cell's last legal break
   * point, or that cell would be sliced through the middle of a line.
   *
   * Without any of this a row taller than a page had nowhere to go: it was
   * placed whole and allowed to overflow, and the page before it was abandoned
   * with most of its height unused.
   */
  function splitRowAcrossPages(
    table: Table,
    rowIndex: number,
    widths: readonly number[],
    measured: MeasuredRow,
  ): boolean {
    const row = table.rows[rowIndex];
    if (row === undefined) return false;

    const plans: CellBreakPlan[] = [];
    let column = 0;
    for (const [i, cell] of row.cells.entries()) {
      plans.push(
        cellBreakPlan(cell, table, widths, column, ctx, measurer, measured.cellHeights[i] ?? 0),
      );
      column += Math.max(1, cell.tcPr?.gridSpan ?? 1);
    }

    const total = Math.max(0, ...plans.map((plan) => plan.total));
    if (total <= 0) return false;
    if (measured.height > total) return false;

    // A row can only be broken where its content offers a break. When the
    // height comes from `w:trHeight` instead — an explicit tall row holding
    // little or nothing — there is nowhere to break, and inventing a boundary
    // the document never asked for would draw bands of empty space. Such rows
    // still report as oversized rather than being silently mangled.
    //
    // This asks the content walk, not the measured heights: a measurer is free
    // to report a cell as tall as its row without that height being content
    // anything can be cut between.
    if (!plans.some((plan) => plan.stops.some((stop) => stop > 0 && stop < total))) return false;

    /** The shared cut, as a height from the top of the row. */
    let offset = 0;
    /** How far each cell has actually been drawn — at or just below the cut. */
    const drawn = plans.map(() => 0);

    // Bounded because every iteration either advances the cut past one of the
    // finitely many break points or flushes a page, and pages are capped.
    let guard = 0;
    while (offset < total && guard++ < MAX_ROW_BANDS) {
      // Take the whole of what is left. Requiring the cut itself to be a legal
      // break in every crossing cell sounds safer and is not: one column whose
      // nearest break sits just below the cut drags the entire row back with
      // it, and the row advances by a line onto an otherwise blank page. On a
      // real contract that produced pages holding 50 twips of 8,488.
      const cut = Math.min(total, offset + remaining());

      if (cut <= offset) {
        // Nothing fits in what is left. A fresh page usually solves it; at the
        // top of an empty page it means a single line is taller than the page,
        // so force the nearest break through to keep the loop moving.
        if (cursor.current.length > 0 || cursor.y > 0) {
          flushPage();
          continue;
        }
        const forced = Math.min(
          total,
          ...plans
            .filter((plan) => plan.total > offset)
            .map((plan) => plan.stops.find((stop) => stop > offset) ?? plan.total),
        );
        if (forced <= offset) return true;
        recordOversized(table.id, 'table', forced - offset, 'unsplittable-row');
        placeBand(offset, forced);
        offset = forced;
        if (offset < total) flushPage();
        continue;
      }

      placeBand(offset, cut);
      offset = cut;

      if (offset < total) flushPage();
    }
    return true;

    /**
     * Emit one band spanning `[from, to)` of the row.
     *
     * The band's own height is the cut, which is what keeps the bands summing
     * to exactly the row height. Each cell, though, is drawn only as far as its
     * own last break point at or before the cut, so no column is sliced through
     * a line. A column whose break falls a little short simply leaves a sliver
     * of white space and catches up in the next band — the same thing Word
     * leaves when one column's lines do not align with another's.
     */
    function placeBand(from: number, to: number): void {
      const cells = plans.map((plan, i) => {
        const start = drawn[i] ?? 0;
        let end = start;
        if (start < plan.total) {
          for (const stop of plan.stops) {
            if (stop > start && stop <= to) end = stop;
          }
        }
        drawn[i] = end;
        return { offset: start as Twip, height: Math.max(0, end - start) as Twip };
      });

      cursor.current.push({
        nodeId: table.id,
        kind: 'table',
        y: cursor.y as Twip,
        height: (to - from) as Twip,
        rowRange: { start: rowIndex, end: rowIndex + 1 },
        rowSplit: { rowIndex, cells },
        ...(from > 0 ? { continued: true } : {}),
      });
      cursor.y += to - from;
    }
  }

  /**
   * Place a floating table (`w:tblpPr`) without letting it consume flow height.
   *
   * This is the fix for the failure mode that matters: an in-flow table
   * consumes vertical space and can force a page break; a floating one does
   * neither in real Word — it sits at fixed coordinates while the surrounding
   * text flows past it. Measuring it as a normal block was dragging every page
   * break after it out of position for the rest of the document, which turns
   * one misplaced box into damage across the whole file.
   *
   * The position computed here is a best-effort approximation, not a real
   * text-wrap layout: `vertAnchor="text"` is anchored to the current flow
   * position rather than to the specific paragraph OOXML says it should track,
   * and named alignment keywords (`tblpXSpec`/`tblpYSpec`) resolve against the
   * content box rather than distinguishing margin/page/text reference frames.
   * Close enough to land on the right page in the right neighbourhood; not a
   * substitute for the floating-layout engine a pixel-accurate wrap would need.
   */
  function placeFloatingTable(table: Table, floating: FloatingTableProps): void {
    const widths = columnWidths(table, geom.contentWidth);
    const naturalWidth = widths.reduce((a, b) => a + b, 0);

    const x = resolveFloatX(floating, naturalWidth, geom.contentWidth);
    const y = resolveFloatY(floating, cursor.y, geom.contentHeight);

    cursor.current.push({
      nodeId: table.id,
      kind: 'table',
      y: cursor.y as Twip,
      height: 0 as Twip,
      floating: {
        x: x as Twip,
        y: y as Twip,
        ...(naturalWidth > 0 ? { width: naturalWidth as Twip } : {}),
      },
    });
  }

  /**
   * Place any floating drawings (`wp:anchor`) this paragraph carries.
   *
   * A floating drawing leaves the flow completely: it is anchored to this
   * paragraph but drawn at coordinates of its own, and it contributes no
   * height here — the anchor paragraph keeps only its own text's height, as
   * Word does. Rendering these in flow instead is what put a cover page's
   * title shape on top of the checklist beside it: the title is a text box
   * whose anchor says "top of the content box", but drawn inline it landed
   * wherever its otherwise-empty anchor paragraph happened to sit.
   *
   * `anchorY` is that paragraph's flow offset, which is the reference the
   * `paragraph`/`line` frames are measured from — the whole reason this is
   * called from the placement paths rather than computed up front.
   */
  function placeAnchoredDrawings(paragraph: Paragraph, anchorY: number): void {
    for (const drawing of anchoredDrawings(paragraph)) {
      const anchor = drawing.anchor;
      if (anchor === undefined) continue;

      const width = drawing.extent === undefined ? undefined : emuToTwips(drawing.extent.cx.value);
      const height = drawing.extent === undefined ? 0 : emuToTwips(drawing.extent.cy.value);

      cursor.current.push({
        nodeId: drawing.id,
        kind: 'drawing',
        y: cursor.y as Twip,
        height: 0 as Twip,
        floating: {
          x: resolveAnchorX(anchor.horizontal, width ?? 0, geom) as Twip,
          y: resolveAnchorY(anchor.vertical, height, anchorY, geom) as Twip,
          ...(width === undefined ? {} : { width: width as Twip }),
        },
      });
    }
  }
}

/**
 * Floating drawings reachable from a paragraph's inline content.
 *
 * Generic child-walk, the same shape the measurer and serialiser use: a
 * drawing sits inside a run, and a run can sit inside a hyperlink, field, or
 * content control, so this cannot assume any particular nesting.
 */
function anchoredDrawings(paragraph: Paragraph): DrawingContent[] {
  const found: DrawingContent[] = [];
  const walk = (nodes: readonly { kind: string }[]): void => {
    for (const node of nodes) {
      const n = node as { kind: string; anchored?: boolean; children?: readonly { kind: string }[] };
      if (n.kind === 'drawing') {
        if (n.anchored === true) found.push(node as unknown as DrawingContent);
        continue;
      }
      if (n.children !== undefined) walk(n.children);
    }
  };
  walk(paragraph.children);
  return found;
}

/**
 * Horizontal placement of a floating drawing, in content-box coordinates.
 *
 * Everything the paginator emits is relative to the content box, so a
 * `page`-relative offset — measured from the paper edge — has the left margin
 * subtracted out rather than being taken at face value.
 *
 * Exported for header/footer rendering (`apps/studio`'s `PageView.tsx`):
 * header/footer bodies never go through this file's own placement loop (see
 * `placeAnchoredDrawings`'s doc comment — that only ever walks the main
 * document section's blocks), so a renderer drawing a header- or
 * footer-anchored drawing needs this same math against its own coordinate
 * frame rather than a second, drifting implementation of it.
 */
export function resolveAnchorX(
  axis: DrawingAnchorAxis | undefined,
  objectWidth: number,
  geom: PageGeometry,
): number {
  if (axis === undefined) return 0;
  const pageFrame = axis.relativeFrom === 'page';
  if (axis.offset !== undefined) return pageFrame ? axis.offset - geom.left : axis.offset;

  const frameLeft = pageFrame ? -geom.left : 0;
  const frameWidth = pageFrame ? geom.width : geom.contentWidth;
  switch (axis.align) {
    case 'right':
    case 'outside':
      return frameLeft + Math.max(0, frameWidth - objectWidth);
    case 'center':
      return frameLeft + Math.max(0, (frameWidth - objectWidth) / 2);
    default:
      return frameLeft;
  }
}

/** Vertical placement of a floating drawing, in content-box coordinates. */
export function resolveAnchorY(
  axis: DrawingAnchorAxis | undefined,
  objectHeight: number,
  anchorY: number,
  geom: PageGeometry,
): number {
  // Without an anchor to go on, sitting at the paragraph is the honest answer.
  if (axis === undefined) return anchorY;

  // `paragraph`, `line` and `text` all track the flow, which is exactly what
  // makes tracking the anchor paragraph necessary rather than optional.
  const flowFrame =
    axis.relativeFrom === 'paragraph' || axis.relativeFrom === 'line' || axis.relativeFrom === 'text';
  const pageFrame = axis.relativeFrom === 'page';

  if (axis.offset !== undefined) {
    if (flowFrame) return anchorY + axis.offset;
    return pageFrame ? axis.offset - geom.top : axis.offset;
  }
  if (flowFrame) return anchorY;

  const frameTop = pageFrame ? -geom.top : 0;
  const frameHeight = pageFrame ? geom.height : geom.contentHeight;
  switch (axis.align) {
    case 'bottom':
      return frameTop + Math.max(0, frameHeight - objectHeight);
    case 'center':
      return frameTop + Math.max(0, (frameHeight - objectHeight) / 2);
    default:
      return frameTop;
  }
}

/** Deeper than any real row splits; a guard against a pathological document. */
const MAX_ROW_BANDS = 200;

/**
 * Least room worth starting a row in, in twips — two default lines.
 *
 * Below this a row moves whole to the next page instead of leaving a sliver of
 * itself at the foot of this one.
 */
const MIN_ROW_SPLIT_REMAINDER = 480;

interface CellBreakPlan {
  /**
   * Heights at which this cell may be cut, ascending. Every entry is the end
   * of a line, a paragraph, or a nested row — never mid-line, because Word
   * breaks a row between lines and a cut through one reads as corruption.
   */
  readonly stops: readonly number[];
  /** Full content height including the cell's own margins. */
  readonly total: number;
}

/**
 * Where a cell's content may legally be cut when its row spans pages.
 *
 * Measured at the cell's own text width, not the page's: a narrow label column
 * wraps far more than a wide clause column beside it, and using the page width
 * here would place breaks that do not exist in the rendered cell.
 *
 * `measuredHeight` — what the measurer says this cell is — is authoritative for
 * the total, and this walk supplies only the break positions inside it. Deriving
 * the total here as well invited the two to disagree: the walk accumulates
 * paragraph spacing and nested rows in its own way, and a measurer that arrives
 * at a different number for the same cell would have the paginator reserve one
 * height while the renderer painted another. Same class of silent divergence the
 * `Measurer` seam exists to prevent — so there is one source for the height and
 * a separate one for where it may be cut.
 */
function cellBreakPlan(
  cell: TableCell,
  table: Table,
  widths: readonly number[],
  columnIndex: number,
  ctx: MeasureContext,
  measurer: Measurer,
  measuredHeight: number,
): CellBreakPlan {
  const inner = cellTextWidth(cell, table, widths, columnIndex, ctx.availableWidth) as Twip;
  const cellCtx: MeasureContext = { ...ctx, availableWidth: inner };
  const margins = cell.tcPr?.margins ?? table.tblPr?.cellMargins;

  const stops: number[] = [];
  let cum = cellMarginTwips(margins?.top) ?? 0;

  for (const block of cell.children) {
    if (block.kind === 'paragraph') {
      const measured = measurer.measureParagraph(block, cellCtx);
      cum += measured.spaceBefore;
      for (const line of measured.lines) {
        cum += line.height;
        stops.push(cum);
      }
      cum += measured.spaceAfter;
      stops.push(cum);
    } else if (block.kind === 'table') {
      // A nested table breaks between its rows, not inside them: splitting a
      // row of a row is a depth this does not need and Word rarely produces.
      for (const nested of block.rows) {
        cum += measurer.measureRow(nested, block, cellCtx).height;
        stops.push(cum);
      }
    }
  }

  cum += cellMarginTwips(margins?.bottom) ?? 0;
  stops.push(cum);

  // Keep only the break positions that fall inside the measured cell, and make
  // its end the last one. A walk that ran past the measured height would
  // otherwise offer cuts in space the cell does not occupy.
  const total = Math.max(0, measuredHeight);
  const inside = stops.filter((stop) => stop > 0 && stop < total);
  inside.push(total);
  return { stops: inside, total };
}

/** Horizontal offset from the content box's left edge, in twips. */
function resolveFloatX(f: FloatingTableProps, tableWidth: number, contentWidth: number): number {
  if (f.tblpX !== undefined) return f.tblpX.value;
  switch (f.tblpXSpec) {
    case 'right':
    case 'outside':
      return Math.max(0, contentWidth - tableWidth);
    case 'center':
      return Math.max(0, (contentWidth - tableWidth) / 2);
    case 'left':
    case 'inside':
    default:
      return 0;
  }
}

/**
 * Vertical offset from the content box's top edge, in twips.
 *
 * `vertAnchor="text"` (by far the common case) is anchored to wherever the
 * flow cursor currently sits, which approximates "the paragraph this float is
 * attached to" without tracking that paragraph specifically.
 */
function resolveFloatY(f: FloatingTableProps, flowY: number, contentHeight: number): number {
  if (f.tblpY !== undefined) {
    return f.vertAnchor === 'text' ? flowY + f.tblpY.value : f.tblpY.value;
  }
  switch (f.tblpYSpec) {
    case 'bottom':
    case 'outside':
      return contentHeight;
    case 'center':
      return contentHeight / 2;
    case 'top':
    case 'inside':
    case 'inline':
    default:
      return flowY;
  }
}

/** Rows that repeat as headers when a table splits across pages. */
export function headerRows(table: Table): readonly TableRow[] {
  const out: TableRow[] = [];
  for (const row of table.rows) {
    if (row.trPr?.isHeader?.value !== true) break;
    out.push(row);
  }
  return out;
}

/**
 * A paragraph's effective properties, resolved when styles are available.
 *
 * `w:keepNext` and `w:pageBreakBefore` are routinely set on a *style* rather
 * than on the paragraph — that is the whole point of a Heading style. Reading
 * only the authored properties silently ignores them for every well-authored
 * document, which is precisely the documents that care.
 */
function resolvedParagraphProps(
  ctx: MeasureContext,
  paragraph: Paragraph,
): ResolvedParagraphProps | undefined {
  if (ctx.resolve === undefined) return paragraph.pPr;
  return resolveParagraph(ctx.resolve, paragraph);
}

/**
 * Does this paragraph contain a manual page break (`w:br w:type="page"`)?
 *
 * The break is an inline node buried inside a run (or, via a hyperlink,
 * field, or content control, nested deeper still), so this has to walk the
 * same generic "descend into whatever has children" shape the measurer and
 * serializer already use for inline content rather than special-case each
 * wrapper kind.
 */
function hasHardPageBreak(paragraph: Paragraph): boolean {
  const walk = (nodes: readonly { kind: string }[]): boolean =>
    nodes.some((node) => {
      const n = node as { kind: string; breakType?: string; children?: readonly { kind: string }[] };
      if (n.kind === 'break') return n.breakType === 'page';
      return n.children !== undefined && walk(n.children);
    });
  return walk(paragraph.children);
}

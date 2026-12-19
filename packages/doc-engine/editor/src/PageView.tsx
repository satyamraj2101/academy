/**
 * Paginated renderer.
 *
 * Draws discrete pages at real geometry rather than one long scrolling column.
 * That distinction is the product requirement, not a stylistic one: a contract
 * reviewer needs to see where page 7 ends, because that is what the counterparty
 * will see and what the signature block has to land on.
 *
 * The renderer only *draws* — every break position here was decided by
 * `@agmx/layout` against measurements from `@agmx/layout-dom`.
 */

import type { JSX } from 'react';
import type {
  BlockNode,
  BorderEdge,
  ChartModel,
  DiagramModel,
  DrawingContent,
  Emu,
  Endnote,
  FieldAction,
  FieldContext,
  Footnote,
  HeaderFooterPart,
  ListLabel,
  OleObjectContent,
  Paragraph,
  ResolveContext,
  ResolvedRunProps,
  Run,
  Table,
  Twip,
} from '@agmx/ooxml-model';
import {
  computeEndnoteNumbers,
  computeFootnoteNumbers,
  eighthPoint,
  eighthPointsToCssPx,
  emuToCssPx,
  emuToTwips,
  flattenRunContent,
  halfPointsToCssPx,
  paragraphLineBoxSize,
  paragraphStrutFontFamily,
  hasFields,
  planFields,
  resolveParagraph,
  resolveRun,
  resolveTableCellFormatting,
  twipsToCssPx,
} from '@agmx/ooxml-model';
import { mediaKeyFor, pickHeaderFooter } from '@agmx/ooxml-parse';
import type { ProvenanceEntry, ProvenanceMap } from '@agmx/embed';

import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react';
import {
  cellTextWidth,
  columnWidths,
  cellMarginTwips,
  DEFAULT_CELL_MARGIN,
  DEFAULT_FONT_FAMILY,
  DEFAULT_FONT_SIZE_HALF_POINTS,
  resolveAnchorX,
  resolveAnchorY,
  resolveSectionBands,
  type DocumentSection,
  type Page,
  type PageGeometry,
  type PlacedBlock,
} from '@agmx/layout';
import { lineHeightPx, naturalLineHeightRatio } from '@agmx/layout-dom';

/**
 * Styles and list labels for the document being drawn.
 *
 * Passed through React context rather than threaded as props: every node in the
 * tree needs it, and nothing below decides it.
 */
export interface RenderCtx {
  readonly resolve: ResolveContext;
  readonly listLabels: ReadonlyMap<string, ListLabel>;
  readonly media: ReadonlyMap<string, string>;
  /** Relationship id (`DrawingContent.chartRelId`) -> parsed chart. */
  readonly charts: ReadonlyMap<string, ChartModel>;
  /** Relationship id (`DrawingContent.diagramDataRelId`) -> parsed SmartArt fallback. */
  readonly diagrams: ReadonlyMap<string, DiagramModel>;
  /**
   * Relationship id of the header or footer being drawn, if any.
   *
   * Relationship ids are scoped to the declaring part, so a header's `rId4` and
   * the document's `rId4` are different images.
   */
  readonly ownerRelId?: string;
  /**
   * Field values for the page currently being drawn — page number, total pages,
   * pages in this section. `PAGE` in a footer is the most common field in any
   * contract, and it has to reflect *our* pagination, not whatever page Word's
   * cached result happened to say when the file was last saved.
   */
  readonly fieldContext: FieldContext;
  /**
   * Comment ids covering each block, so commented text can be marked where it
   * sits rather than only listed in the rail. A range that began in an earlier
   * paragraph still covers this one, which is why this is keyed by block and
   * not derived from the markers in the paragraph alone.
   */
  readonly commentsByBlock?: ReadonlyMap<string, readonly string[]>;
  readonly selectedComment?: string | null;
  /**
   * Hue of the selected comment's author, so the highlighted text is tinted the
   * same colour as the leader line reaching it and the card it belongs to.
   * Three things carrying one colour is what makes the link read instantly.
   */
  readonly selectedCommentHue?: number;
  readonly onSelectComment?: (commentId: string, blockId: string | undefined) => void;
  /**
   * The tracked change currently selected in the revisions rail.
   *
   * A redline is only readable if the entry in the rail and the words it
   * changes are visibly the same thing — the note and the clause, joined. So
   * the revision is marked where it sits, exactly as a comment is.
   */
  readonly selectedRevision?: string | null;
  readonly onSelectRevision?: (revisionId: string, blockId: string | undefined) => void;
  /**
   * `PROJECT-PLAN.md` Phase C item 3 — every resolved-output node id traced
   * back to the template construct that produced it (`@agmx/resolution`'s
   * `resolveDocument`). Absent when the document being drawn is not a
   * resolved one (the ordinary preview shows the template as authored, with
   * nothing to explain). Powers the hover title on a paragraph/table/
   * resolved field — the same mechanism `DESIGN.md` §9 describes as also
   * routing a comment made on an absence, once Phase D exists to do that.
   */
  readonly provenance?: ProvenanceMap;
  /** Footnote id -> display number (1-based, document order). */
  readonly footnoteNumbers: ReadonlyMap<string, number>;
  /** Footnote id -> the footnote itself, for rendering its body at the bottom of a page. */
  readonly footnotesById: ReadonlyMap<string, Footnote>;
  /** Endnote id -> display number — a separate sequence from footnotes. */
  readonly endnoteNumbers: ReadonlyMap<string, number>;
  readonly endnotesById: ReadonlyMap<string, Endnote>;
}

/**
 * Exported so `pageBreakDecorations.ts` can reuse `HeaderFooterBody`'s exact
 * rendering logic for the live editing surface's page-break widgets (issue
 * #57) instead of a second, drifting copy of header/footer resolution.
 */
export const RenderContext = createContext<RenderCtx>({
  resolve: { styles: { docDefaults: {}, styles: {} } },
  listLabels: new Map(),
  media: new Map(),
  charts: new Map(),
  diagrams: new Map(),
  fieldContext: {},
  footnoteNumbers: new Map(),
  footnotesById: new Map(),
  endnoteNumbers: new Map(),
  endnotesById: new Map(),
});

/**
 * Which comments cover each run of a paragraph.
 *
 * The markers are siblings of the runs, so this is a scan rather than a tree
 * walk: open on a start, close on an end, and record the open set for every run
 * in between. `covering` seeds the set with ranges that began in an earlier
 * block and have not closed yet — without it, the second and later paragraphs
 * of a multi-paragraph comment would show no highlight at all.
 */
function commentRunsIn(
  paragraph: Paragraph,
  covering: readonly string[],
): ReadonlyMap<string, readonly string[]> {
  const startsHere = new Set<string>();
  const scan = (nodes: readonly { kind: string }[]): void => {
    for (const node of nodes) {
      const n = node as { kind: string; commentId?: string; children?: readonly { kind: string }[] };
      if (n.kind === 'commentRangeStart' && n.commentId !== undefined) startsHere.add(n.commentId);
      else if (n.children !== undefined) scan(n.children);
    }
  };
  scan(paragraph.children);

  const open = new Set(covering.filter((id) => !startsHere.has(id)));
  const out = new Map<string, readonly string[]>();

  const walk = (nodes: readonly { kind: string }[]): void => {
    for (const node of nodes) {
      const n = node as {
        kind: string;
        id?: string;
        commentId?: string;
        children?: readonly { kind: string }[];
      };
      if (n.kind === 'commentRangeStart') {
        if (n.commentId !== undefined) open.add(n.commentId);
        continue;
      }
      if (n.kind === 'commentRangeEnd') {
        if (n.commentId !== undefined) open.delete(n.commentId);
        continue;
      }
      if (n.kind === 'run') {
        if (open.size > 0 && n.id !== undefined) out.set(n.id, [...open]);
        continue;
      }
      if (n.children !== undefined) walk(n.children);
    }
  };
  walk(paragraph.children);
  return out;
}

/** Shared empty map, so an uncommented paragraph allocates nothing. */
const EMPTY_COMMENT_RUNS: ReadonlyMap<string, readonly string[]> = new Map();

/**
 * Hover-to-explain's actual text (`PROJECT-PLAN.md` Phase C item 3) — "where
 * did this come from," answered from the same `ProvenanceMap` a future
 * comment-on-an-absence would route through (`DESIGN.md` §9).
 */
function provenanceTitle(entry: ProvenanceEntry): string {
  switch (entry.kind) {
    case 'condition':
      return `Included by conditional region "${entry.tag}"`;
    case 'variant':
      return `Selected by variant table "${entry.tag}"`;
    case 'field':
      return `Resolved value of field "${entry.tag}"`;
  }
}

const px = (t: number): number => twipsToCssPx(t as Twip);

export function PageView({
  pages,
  blocks,
  zoom,
  resolve,
  listLabels,
  media,
  charts = new Map(),
  diagrams = new Map(),
  headersFooters,
  sections,
  evenAndOddHeaders,
  commentsByBlock,
  selectedComment = null,
  selectedCommentHue,
  onSelectComment,
  selectedRevision = null,
  onSelectRevision,
  provenance,
  footnotes = [],
  endnotes = [],
}: {
  pages: readonly Page[];
  blocks: readonly BlockNode[];
  zoom: number;
  resolve: ResolveContext;
  listLabels: ReadonlyMap<string, ListLabel>;
  media: ReadonlyMap<string, string>;
  charts?: ReadonlyMap<string, ChartModel>;
  diagrams?: ReadonlyMap<string, DiagramModel>;
  headersFooters: ReadonlyMap<string, HeaderFooterPart>;
  sections: readonly DocumentSection[];
  evenAndOddHeaders: boolean;
  commentsByBlock?: ReadonlyMap<string, readonly string[]>;
  selectedComment?: string | null;
  selectedCommentHue?: number;
  onSelectComment?: (commentId: string, blockId: string | undefined) => void;
  selectedRevision?: string | null;
  onSelectRevision?: (revisionId: string, blockId: string | undefined) => void;
  provenance?: ProvenanceMap;
  /** `word/footnotes.xml`'s real entries — `w:type="normal"` (or absent). Word's own separator/continuationNotice entries are excluded upstream by `computeFootnoteNumbers`/lookup, not here. */
  footnotes?: readonly Footnote[];
  endnotes?: readonly Endnote[];
}): JSX.Element {
  // Word's separator/continuationSeparator/continuationNotice entries exist in
  // every real footnotes.xml even with zero authored footnotes — never real
  // content, so excluded from both the marker numbering and the lookup a page
  // uses to find what to render at its bottom.
  const footnotesById = new Map(footnotes.filter((f) => f.type === 'normal').map((f) => [f.footnoteId, f]));
  const endnotesById = new Map(endnotes.filter((e) => e.type === 'normal').map((e) => [e.endnoteId, e]));
  const footnoteNumbers = computeFootnoteNumbers(blocks);
  const endnoteNumbers = computeEndnoteNumbers(blocks);
  // Content-control wrappers are transparent to the paginator
  // (`paginate.ts`'s `flattenContentControls`) — a `PlacedBlock.nodeId` in
  // `page.blocks` can therefore be one of a wrapper's *children*, never the
  // wrapper itself, so this index has to see through the same wrappers or
  // the lookup below silently returns nothing for anything they contain.
  const byId = new Map<string, BlockNode>();
  const indexBlock = (b: BlockNode): void => {
    byId.set(b.id, b);
    if (b.kind === 'contentControlBlock') for (const child of b.children) indexBlock(child);
  };
  for (const b of blocks) indexBlock(b);

  // Floating drawings are placed by the paginator like blocks but are inline
  // content, so they resolve out of their own index rather than the top-level
  // block map.
  const drawingById = new Map<string, DrawingContent>();
  collectDrawings(blocks, drawingById);

  const lookup = (relId: string): HeaderFooterPart | undefined => headersFooters.get(relId);

  /**
   * Header and footer refs belong to the page's own section, not the document.
   *
   * A thirteen-section agreement declares them per section, and the final
   * section frequently declares none at all — so reading them from one section
   * leaves most of the document bare.
   *
   * Page parity for the even/odd rule is counted within the section, because
   * that is how Word numbers pages when a section restarts numbering.
   */
  // Refs resolved with inheritance: a section that declares none carries the
  // previous section's forward (ECMA-376 17.10.5).
  const bands = resolveSectionBands(sections);

  const bandsFor = (page: Page) => {
    const band = bands[page.sectionIndex];
    const firstPageOfSection =
      pages.find((p) => p.sectionIndex === page.sectionIndex)?.index ?? page.index;

    const opts = {
      // Parity counted within the section, because that is how Word numbers
      // pages when a section restarts numbering.
      pageIndex: page.index - firstPageOfSection,
      titlePage: band?.titlePage === true,
      evenAndOddHeaders,
    };
    return {
      header: pickHeaderFooter(band?.headerRefs, lookup, opts),
      footer: pickHeaderFooter(band?.footerRefs, lookup, opts),
    };
  };

  // Pages per section, for the SECTIONPAGES field. A restarted page-number
  // scheme in a later section reports against its own section's page count,
  // not the document's.
  const pagesPerSection = new Map<number, number>();
  for (const p of pages) {
    pagesPerSection.set(p.sectionIndex, (pagesPerSection.get(p.sectionIndex) ?? 0) + 1);
  }

  return (
    <RenderContext.Provider
      value={{
        resolve,
        listLabels,
        media,
        charts,
        diagrams,
        fieldContext: {},
        ...(commentsByBlock === undefined ? {} : { commentsByBlock }),
        selectedComment,
        ...(selectedCommentHue === undefined ? {} : { selectedCommentHue }),
        ...(onSelectComment === undefined ? {} : { onSelectComment }),
        selectedRevision,
        ...(onSelectRevision === undefined ? {} : { onSelectRevision }),
        ...(provenance === undefined ? {} : { provenance }),
        footnoteNumbers,
        footnotesById,
        endnoteNumbers,
        endnotesById,
      }}
    >
      <div className="pages" style={{ zoom }}>
        {pages.map((page) => {
          const bands = bandsFor(page);
          return (
            <PageSheet
              key={page.index}
              page={page}
              byId={byId}
              drawingById={drawingById}
              header={bands.header}
              footer={bands.footer}
              fieldContext={{
                pageNumber: page.index + 1,
                pageCount: pages.length,
                ...(pagesPerSection.get(page.sectionIndex) === undefined
                  ? {}
                  : { sectionPageCount: pagesPerSection.get(page.sectionIndex) as number }),
              }}
            />
          );
        })}
      </div>
    </RenderContext.Provider>
  );
}

function PageSheet({
  page,
  byId,
  drawingById,
  header,
  footer,
  fieldContext,
}: {
  page: Page;
  byId: Map<string, BlockNode>;
  drawingById: Map<string, DrawingContent>;
  header: HeaderFooterPart | undefined;
  footer: HeaderFooterPart | undefined;
  fieldContext: FieldContext;
}): JSX.Element {
  const contentWidth = (page.widthTwips - page.margins.left - page.margins.right) as Twip;
  const outer = useContext(RenderContext);

  // The coordinate frame a header/footer-anchored drawing resolves against.
  // Rendered as a direct child of `.page` (not `.content`, which is offset by
  // the body's margins) so a `relativeFrom="page"` offset — by far the common
  // case for a running header's own decoration — lands at the real page
  // position without a second margin subtraction.
  const pageGeom: PageGeometry = {
    width: page.widthTwips,
    height: page.heightTwips,
    top: 0 as Twip,
    right: 0 as Twip,
    bottom: 0 as Twip,
    left: 0 as Twip,
    headerDistance: 0 as Twip,
    footerDistance: 0 as Twip,
    contentWidth: page.widthTwips,
    contentHeight: page.heightTwips,
  };

  const renderAnchoredDrawing = (
    drawing: DrawingContent,
    key: string,
    ownerRelId: string,
  ): JSX.Element | null => {
    const anchor = drawing.anchor;
    if (anchor === undefined) return null;
    const width = drawing.extent === undefined ? undefined : emuToTwips(drawing.extent.cx.value);
    const height = drawing.extent === undefined ? 0 : emuToTwips(drawing.extent.cy.value);
    return (
      <div
        key={key}
        className="placed floating drawing-anchor"
        style={{
          position: 'absolute',
          top: px(resolveAnchorY(anchor.vertical, height, 0, pageGeom)),
          left: px(resolveAnchorX(anchor.horizontal, width ?? 0, pageGeom)),
          ...(width === undefined ? {} : { width: px(width) }),
          ...(anchor.behindDoc === true ? { zIndex: 0 } : {}),
        }}
      >
        {/* A drawing's media resolves against `ownerRelId` — the header's or
            footer's own relationship id, not the body's — the same scoping
            `HeaderFooterBody` already applies to its inline content, since
            relationship ids are only unique within the part that declares
            them (a header's `rId1` and the body's `rId1` are different
            media). */}
        <RenderContext.Provider value={{ ...outer, ownerRelId }}>
          <DrawingView drawing={drawing} />
        </RenderContext.Provider>
      </div>
    );
  };

  return (
    <RenderContext.Provider value={{ ...outer, fieldContext }}>
    <div className="page-wrap">
      <div
        className="page"
        data-overflows={page.overflows === true ? 'true' : undefined}
        style={{ width: px(page.widthTwips), height: px(page.heightTwips) }}
      >
        {/* Headers and footers live in the margins, at the distance the section
            declares from the page edge — not at the top of the text area. */}
        {header !== undefined && (
          <div
            className="hf header"
            style={{
              top: px(page.headerDistance),
              left: px(page.margins.left),
              right: px(page.margins.right),
            }}
          >
            <HeaderFooterBody part={header} contentWidth={contentWidth} />
          </div>
        )}
        {header !== undefined &&
          headerFooterAnchoredDrawings(header).map((d, i) =>
            renderAnchoredDrawing(d, `hdr-${d.id}-${i}`, header.relId),
          )}
        {footer !== undefined && (
          <div
            className="hf footer"
            style={{
              bottom: px(page.footerDistance),
              left: px(page.margins.left),
              right: px(page.margins.right),
            }}
          >
            <HeaderFooterBody part={footer} contentWidth={contentWidth} />
          </div>
        )}
        {footer !== undefined &&
          headerFooterAnchoredDrawings(footer).map((d, i) =>
            renderAnchoredDrawing(d, `ftr-${d.id}-${i}`, footer.relId),
          )}

        {/* Margin guides make it obvious the geometry is real, not approximated. */}
        <div
          className="content"
          style={{
            top: px(page.margins.top),
            left: px(page.margins.left),
            right: px(page.margins.right),
            bottom: px(page.margins.bottom),
          }}
        >
          {page.blocks.map((placed, i) => {
            // A floating drawing (`wp:anchor`) is placed by the paginator at
            // coordinates its own anchor declares — the top of the content
            // box, an offset from its paragraph — rather than in the flow.
            // Drawn inline instead, a cover-page title shape landed wherever
            // its empty anchor paragraph fell and covered the content beside
            // it, which is the whole reason these are placed separately.
            if (placed.kind === 'drawing') {
              const drawing = drawingById.get(placed.nodeId);
              const float = placed.floating;
              if (drawing === undefined || float === undefined) return null;
              return (
                <div
                  key={`${placed.nodeId}-${i}`}
                  className="placed floating drawing-anchor"
                  style={{
                    position: 'absolute',
                    top: px(float.y),
                    left: px(float.x),
                    ...(float.width === undefined ? {} : { width: px(float.width) }),
                    ...(drawing.anchor?.behindDoc === true ? { zIndex: 0 } : {}),
                  }}
                >
                  <DrawingView drawing={drawing} />
                </div>
              );
            }

            const node = byId.get(placed.nodeId);
            if (node === undefined) return null;

            // A floating table (w:tblpPr) sits at fixed coordinates instead of
            // the stacked flow — that is the whole point of it being floating,
            // and it is also the failure mode that made this necessary: drawn
            // in the normal full-width stack, it looked like ordinary content
            // shoved wherever the flow cursor happened to be, sandwiched
            // between unrelated sections that came before and after it in
            // document order.
            const float = placed.floating;
            const style: React.CSSProperties = float
              ? {
                  position: 'absolute',
                  top: px(float.y),
                  left: px(float.x),
                  width: float.width !== undefined ? px(float.width) : undefined,
                }
              : { position: 'absolute', top: px(placed.y), left: 0, right: 0 };

            return (
              <div
                key={`${placed.nodeId}-${i}`}
                className={float ? 'placed floating' : 'placed'}
                style={style}
              >
                <BlockView node={node} placed={placed} contentWidth={contentWidth} />
              </div>
            );
          })}
          <PageNotes page={page} byId={byId} contentWidth={contentWidth} />
        </div>
      </div>
      <div className="page-label">
        Page {page.index + 1}
        <span className="dim">
          {' '}
          · {Math.round((page.usedHeight / (page.heightTwips || 1)) * 100)}% filled
        </span>
        {page.overflows === true && (
          <span
            className="overflow-badge"
            title="A table row here is taller than a whole page. We cannot split rows yet, so it is force-placed and overflows. Reported rather than hidden."
          >
            overflows
          </span>
        )}
      </div>
    </div>
    </RenderContext.Provider>
  );
}

/**
 * Footnotes and endnotes referenced by paragraphs on this page, rendered
 * below the normal content — a divider rule then each note's marker and
 * body, Word's own visual convention.
 *
 * A real simplification, not a hidden one: this does not reserve flow height
 * for the notes it renders (unlike ordinary content, which the paginator
 * measures and budgets for), so a page with substantial footnote text can
 * render visibly taller than its nominal page height rather than pushing
 * content to the next page the way Word does. That trade lands on the side
 * of the two failure modes worth taking — a note that is visible but not
 * pixel-placed, rather than one silently dropped from the rendered surface
 * entirely, which is what happened before this existed (`FIDELITY-ROADMAP.md`
 * §D). Endnotes are treated the same as footnotes here — rendered on the
 * page that references them — rather than Word's real behaviour of
 * collecting them at the end of the document or section; a smaller, known
 * gap on top of the larger one this closes.
 *
 * A footnote referenced more than once (rare, but legal) renders once, on
 * the first page that references it — matching `computeFootnoteNumbers`'
 * own first-occurrence numbering.
 */
function PageNotes({
  page,
  byId,
  contentWidth,
}: {
  page: Page;
  byId: Map<string, BlockNode>;
  contentWidth: Twip;
}): JSX.Element | null {
  const { footnoteNumbers, footnotesById, endnoteNumbers, endnotesById } = useContext(RenderContext);
  const ref = useRef<HTMLDivElement>(null);
  // `page.usedHeight` (in the same content-box-relative coordinate space
  // `placed.y` is — both come from the paginator's own cursor) is a
  // reasonable first-paint estimate of where the last block ends, but the
  // paginator measures offscreen and can disagree with Studio's own render
  // by a line for a paragraph mixing several run styles — the same class of
  // measurer/renderer gap `paragraphStrutFontFamily` closed one instance of,
  // not a guarantee against every instance. Correcting against the real DOM
  // after mount (below) is what keeps a rare mismatch from ever drawing a
  // note over the last line of real content — `useLayoutEffect` runs before
  // paint, so a wrong initial estimate self-heals before it would be seen,
  // not after.
  const [top, setTop] = useState<number>(px(page.usedHeight));

  useLayoutEffect(() => {
    const el = ref.current;
    const container = el?.parentElement;
    if (el === null || el === undefined || container === null || container === undefined) return;
    let maxBottom = 0;
    for (const child of Array.from(container.children)) {
      // A floating block (a table or drawing positioned at its own x/y, not
      // in normal flow) does not mark where the flow itself ended — using it
      // here would push every page with a floating element's notes down to
      // wherever that element happens to sit, often far past the real text.
      if (child === el || !child.classList.contains('placed') || child.classList.contains('floating')) {
        continue;
      }
      const bottom = (child as HTMLElement).offsetTop + (child as HTMLElement).offsetHeight;
      if (bottom > maxBottom) maxBottom = bottom;
    }
    if (maxBottom > 0) setTop(maxBottom);
  });

  const footnoteIds: string[] = [];
  const endnoteIds: string[] = [];
  const seenFootnotes = new Set<string>();
  const seenEndnotes = new Set<string>();

  for (const placed of page.blocks) {
    const node = byId.get(placed.nodeId);
    if (node?.kind !== 'paragraph') continue;
    for (const content of flattenRunContent(node.children)) {
      if (content.kind === 'footnoteReference' && !seenFootnotes.has(content.footnoteId)) {
        seenFootnotes.add(content.footnoteId);
        if (footnotesById.has(content.footnoteId)) footnoteIds.push(content.footnoteId);
      } else if (content.kind === 'endnoteReference' && !seenEndnotes.has(content.endnoteId)) {
        seenEndnotes.add(content.endnoteId);
        if (endnotesById.has(content.endnoteId)) endnoteIds.push(content.endnoteId);
      }
    }
  }

  if (footnoteIds.length === 0 && endnoteIds.length === 0) return null;

  const renderNote = (id: string, num: number | undefined, note: Footnote | Endnote): JSX.Element => {
    const placed: PlacedBlock = { nodeId: `${note.id}~body`, kind: 'paragraph', y: 0 as Twip, height: 0 as Twip };
    return (
      <div key={id} className="note">
        <sup className="note-ref">{num ?? '?'}</sup>
        <div className="note-body">
          {note.children.map((b, i) => (
            <CellBlock key={i} node={b} placed={placed} contentWidth={contentWidth} />
          ))}
        </div>
      </div>
    );
  };

  return (
    // `.content`'s own children are positioned absolutely (each `placed.y` is
    // relative to the content box, not normal document flow), so this has to
    // match that scheme rather than being a plain trailing sibling — a plain
    // one collapses to the content box's top-left corner instead of sitting
    // below the text, since nothing about absolute positioning reserves the
    // flow space a later plain sibling would normally rely on.
    <div ref={ref} className="page-notes" style={{ position: 'absolute', top, left: 0, right: 0 }}>
      <hr className="note-separator" />
      {footnoteIds.map((id) => {
        const note = footnotesById.get(id);
        return note === undefined ? null : renderNote(id, footnoteNumbers.get(id), note);
      })}
      {endnoteIds.map((id) => {
        const note = endnotesById.get(id);
        return note === undefined ? null : renderNote(id, endnoteNumbers.get(id), note);
      })}
    </div>
  );
}

function BlockView({
  node,
  placed,
  contentWidth,
}: {
  node: BlockNode;
  placed: PlacedBlock;
  contentWidth: Twip;
}): JSX.Element | null {
  switch (node.kind) {
    case 'paragraph':
      return <ParagraphView p={node} placed={placed} />;
    case 'table':
      return <TableView t={node} placed={placed} contentWidth={contentWidth} />;
    case 'rawBlock':
      return (
        <div className="raw-block" title={node.raw.name}>
          {node.raw.name}
        </div>
      );
    case 'contentControlBlock':
      // Never reached in practice: a wrapper's children are indexed under
      // their own ids (see `byId` above) and paginate.ts never places the
      // wrapper itself. Handled for exhaustiveness, not behaviour.
      return null;
  }
}

function ParagraphView({ p, placed }: { p: Paragraph; placed: PlacedBlock }): JSX.Element {
  const { resolve, listLabels, fieldContext, commentsByBlock, provenance } = useContext(RenderContext);
  const pPr = resolveParagraph(resolve, p);
  const spacing = pPr?.spacing;
  const indent = pPr?.indent;
  const label = listLabels.get(p.id);

  // Most paragraphs carry no field at all, so this is skipped for the common
  // case rather than planning fields nobody asked for on every paragraph.
  const fieldPlan = hasFields(p) ? planFields(p, fieldContext) : undefined;

  // Same reasoning: only paragraphs a comment actually touches pay for the scan.
  const covering = commentsByBlock?.get(p.id);
  const commentRuns =
    covering === undefined || covering.length === 0
      ? EMPTY_COMMENT_RUNS
      : commentRunsIn(p, covering);

  const align =
    pPr?.justification === 'both'
      ? 'justify'
      : pPr?.justification === 'start'
        ? 'left'
        : pPr?.justification === 'end'
          ? 'right'
          : pPr?.justification;

  // Must match the measurer's host exactly — same fallback size, same font
  // family, same ratio-probing function — or this reopens the
  // measurer/renderer parity gap HANDOFF.md §7.1-7.3 and §7.7 are about.
  // The family is resolved per paragraph (its smallest run's own font, same
  // as the size), not a document-wide guess — see `paragraphStrutFontFamily`.
  const fontSizePx = halfPointsToCssPx(paragraphLineBoxSize(resolve, p, DEFAULT_FONT_SIZE_HALF_POINTS) as never);
  const strutFamily = paragraphStrutFontFamily(resolve, p, DEFAULT_FONT_FAMILY);
  const ratio = naturalLineHeightRatio(document, strutFamily, fontSizePx);
  const lineHeight = `${lineHeightPx(
    {
      ...(spacing?.line?.value === undefined ? {} : { value: spacing.line.value }),
      ...(spacing?.lineRule === undefined ? {} : { rule: spacing.lineRule }),
    },
    ratio,
    fontSizePx,
  )}px`;

  return (
    // A `div`, not a `p`: a paragraph can carry a text box, whose content is
    // itself paragraphs, and HTML forbids block content inside `<p>` — the
    // parser silently closes the outer paragraph early when it sees one,
    // which breaks the layout in a way that looks like a pagination bug
    // rather than the markup error it is. Word's model has no such
    // restriction, so the renderer should not inherit one.
    <div
      className="para"
      // Lets a text selection be traced back to the paragraph it landed in,
      // which is how commenting finds what to anchor to.
      data-block-id={p.id}
      data-continued={placed.continued === true ? 'true' : undefined}
      title={provenance?.get(p.id) === undefined ? undefined : provenanceTitle(provenance.get(p.id)!)}
      style={{
        // This is the floor every line box inherits; the stylesheet's fixed
        // 11pt would inflate every line of any paragraph set smaller than
        // that. See `paragraphLineBoxSize`.
        fontSize: fontSizePx,
        marginTop: px(placed.continued === true ? 0 : (spacing?.before?.value ?? 0)),
        marginBottom: px(spacing?.after?.value ?? 0),
        marginLeft: px(indent?.start?.value ?? 0),
        marginRight: px(indent?.end?.value ?? 0),
        textIndent: px((indent?.firstLine?.value ?? 0) - (indent?.hanging?.value ?? 0)),
        textAlign: align as never,
        lineHeight,
      }}
    >
      {label !== undefined && !placed.continued && (
        <span className={label.isBullet ? 'marker bullet' : 'marker'} style={runPropsToCss(label.rPr)}>
          {label.text}
          {label.suffix === 'nothing' ? '' : '  '}
        </span>
      )}
      {p.children.map((child, i) => (
        <InlineView key={i} node={child} paragraph={p} fieldPlan={fieldPlan} commentRuns={commentRuns} />
      ))}
      {p.children.length === 0 && label === undefined && (
        // A blank paragraph is a real, deliberate spacer line in Word - it
        // occupies one full line of its own font size, not zero height. With
        // no content at all, an empty <p> generates no line box and collapses
        // to nothing, which is invisible on screen but not in the measurer:
        // the offscreen host inserts this exact zero-width-space strut for
        // the same reason, so leaving it out here is what makes the two
        // disagree about how tall the paragraph is.
        <>{'​'}</>
      )}
    </div>
  );
}

function InlineView({
  node,
  paragraph,
  fieldPlan,
  commentRuns,
}: {
  node: { kind: string };
  paragraph: Paragraph;
  fieldPlan: ReadonlyMap<string, FieldAction> | undefined;
  commentRuns: ReadonlyMap<string, readonly string[]>;
}): JSX.Element | null {
  const n = node as Record<string, unknown> & { kind: string };

  switch (n.kind) {
    case 'run':
      return (
        <RunView
          run={node as Run}
          paragraph={paragraph}
          fieldPlan={fieldPlan}
          comments={commentRuns.get((node as Run).id)}
        />
      );
    case 'ins':
    case 'del':
      return (
        <RevisionView node={n} paragraph={paragraph} fieldPlan={fieldPlan} commentRuns={commentRuns} />
      );
    case 'hyperlink': {
      const children = (n['children'] ?? []) as Array<{ kind: string }>;
      return (
        <span className="link">
          {children.map((c, i) => (
            <InlineView key={i} node={c} paragraph={paragraph} fieldPlan={fieldPlan} commentRuns={commentRuns} />
          ))}
        </span>
      );
    }
    case 'fieldSimple': {
      // `w:fldSimple`: the instruction lives on the wrapper itself, and the
      // wrapper's children are the cached result — there is no begin/separate/
      // end sequence to hide here, only the result to render (or substitute,
      // per the plan computed for this paragraph).
      const children = (n['children'] ?? []) as Array<{ kind: string }>;
      return (
        <>
          {children.map((c, i) => (
            <InlineView key={i} node={c} paragraph={paragraph} fieldPlan={fieldPlan} commentRuns={commentRuns} />
          ))}
        </>
      );
    }
    case 'contentControlInline': {
      // A content control's actual content — the checkbox glyph, the typed
      // value, whatever it is — lives in its children as ordinary runs. We do
      // not render anything for the control itself (its type, binding, and
      // state are unmodelled), just what's inside it.
      const children = (n['children'] ?? []) as Array<{ kind: string }>;
      return (
        <>
          {children.map((c, i) => (
            <InlineView key={i} node={c} paragraph={paragraph} fieldPlan={fieldPlan} commentRuns={commentRuns} />
          ))}
        </>
      );
    }
    default:
      return null;
  }
}

/**
 * A tracked change, marked where it sits in the text.
 *
 * Word shows insertions underlined and deletions struck through but still
 * occupying space — the deleted text is kept in the AST precisely so it can be
 * shown, because a redline that hides what was removed is not a redline.
 *
 * The part that makes it usable is the anchor. `data-revision-anchor` is what
 * the rail scrolls to, and clicking the text selects the entry beside it, so
 * the change and the decision about it are visibly one thing rather than two
 * lists to correlate by eye. The same pattern as a comment and its note, for
 * the same reason.
 */
function RevisionView({
  node,
  paragraph,
  fieldPlan,
  commentRuns,
}: {
  node: Record<string, unknown> & { kind: string };
  paragraph: Paragraph;
  fieldPlan: ReadonlyMap<string, FieldAction> | undefined;
  commentRuns: ReadonlyMap<string, readonly string[]>;
}): JSX.Element {
  const { selectedRevision, onSelectRevision } = useContext(RenderContext);
  const children = (node['children'] ?? []) as Array<{ kind: string }>;
  const revisionId = node['revisionId'] === undefined ? undefined : String(node['revisionId']);
  const author = String(node['author'] ?? '');
  const selected = revisionId !== undefined && revisionId === selectedRevision;

  const classes = [node.kind === 'ins' ? 'ins' : 'del'];
  if (revisionId !== undefined) classes.push('rev-anchor');
  if (selected) classes.push('selected');

  return (
    <span
      className={classes.join(' ')}
      title={author === '' ? undefined : `${node.kind === 'ins' ? 'Inserted' : 'Deleted'} by ${author}`}
      {...(revisionId === undefined ? {} : { 'data-revision-anchor': revisionId })}
      {...(revisionId === undefined || onSelectRevision === undefined
        ? {}
        : {
            onClick: (e: React.MouseEvent) => {
              e.stopPropagation();
              onSelectRevision(revisionId, paragraph.id);
            },
          })}
    >
      {children.map((c, i) => (
        <InlineView key={i} node={c} paragraph={paragraph} fieldPlan={fieldPlan} commentRuns={commentRuns} />
      ))}
    </span>
  );
}

/**
 * Resolved run properties as inline CSS — shared between `RunView` (a
 * paragraph's real runs) and the list-marker span (`ParagraphView`), which
 * needs the exact same mapping for a numbering level's own `w:rPr` (issue
 * #66) without sharing anything else about how a run resolves.
 */
function runPropsToCss(rPr: ResolvedRunProps | undefined): React.CSSProperties {
  const style: React.CSSProperties = {};

  if (rPr?.size?.value !== undefined) style.fontSize = halfPointsToCssPx(rPr.size.value);
  if (rPr?.fonts?.ascii !== undefined) style.fontFamily = rPr.fonts.ascii;
  if (rPr?.bold?.value === true) style.fontWeight = 700;
  if (rPr?.italic?.value === true) style.fontStyle = 'italic';
  if (rPr?.caps?.value === true) style.textTransform = 'uppercase';
  if (rPr?.smallCaps?.value === true) style.fontVariant = 'small-caps';
  if (rPr?.color !== undefined && rPr.color.value !== 'auto') style.color = `#${rPr.color.value}`;
  if (rPr?.highlight !== undefined) style.backgroundColor = rPr.highlight;
  if (rPr?.strike?.value === true) style.textDecoration = 'line-through';
  if (rPr?.underline !== undefined && rPr.underline.style !== 'none') {
    style.textDecoration = `${style.textDecoration ?? ''} underline`.trim();
  }
  if (rPr?.verticalAlign === 'superscript') style.verticalAlign = 'super';
  if (rPr?.verticalAlign === 'subscript') style.verticalAlign = 'sub';
  if (rPr?.vanish?.value === true) style.display = 'none';

  return style;
}

function RunView({
  run,
  paragraph,
  fieldPlan,
  comments,
}: {
  run: Run;
  paragraph: Paragraph;
  fieldPlan: ReadonlyMap<string, FieldAction> | undefined;
  comments: readonly string[] | undefined;
}): JSX.Element {
  const { resolve, selectedComment, selectedCommentHue, onSelectComment, provenance, footnoteNumbers, endnoteNumbers } =
    useContext(RenderContext);
  const provEntry = provenance?.get(run.id);
  // Resolved: a Heading run is bold because its style says so, not because the
  // run carries any formatting of its own.
  const rPr: ResolvedRunProps | undefined = resolveRun(resolve, paragraph, run);
  const style: React.CSSProperties = runPropsToCss(rPr);

  // Commented text is marked where it sits, and clicking it selects the note
  // in the rail. `data-comment-anchor` is what the rail scrolls to in return.
  const covering = comments !== undefined && comments.length > 0 ? comments : undefined;
  const isSelected =
    covering !== undefined &&
    selectedComment !== null &&
    selectedComment !== undefined &&
    covering.includes(selectedComment);

  return (
    <span
      style={style}
      // Hover-to-explain (`PROJECT-PLAN.md` Phase C item 3): a resolved
      // field's own provenance, overridden below by the comment-count title
      // when this run also happens to be commented — a comment on it is the
      // more immediately useful thing to say.
      title={provEntry === undefined ? undefined : provenanceTitle(provEntry)}
      {...(covering === undefined
        ? {}
        : {
            className: isSelected ? 'commented selected' : 'commented',
            // Tinted with the author's own hue rather than one fixed accent, so
            // text, leader and card are visibly the same thread.
            ...(isSelected && selectedCommentHue !== undefined
              ? {
                  style: {
                    ...style,
                    background: `hsl(${selectedCommentHue} 78% 82%)`,
                    borderBottomColor: `hsl(${selectedCommentHue} 55% 45%)`,
                    boxShadow: `0 0 0 2px hsl(${selectedCommentHue} 60% 55% / .3)`,
                  },
                }
              : {}),
            // The outermost range wins the click when several overlap; the
            // rail lists them all, so nothing is unreachable.
            'data-comment-anchor': covering[0],
            title:
              covering.length === 1 ? '1 comment' : `${covering.length} comments on this text`,
            onClick: () => {
              const first = covering[0];
              if (onSelectComment !== undefined && first !== undefined) {
                onSelectComment(first, paragraph.id);
              }
            },
          })}
    >
      {run.children.map((c, i) => {
        // Field markers and instruction text never render, and a cached field
        // result may be hidden (collapsed multi-run results, or a field nested
        // inside an ancestor's still-unresolved instruction) or substituted
        // with a value we computed ourselves — `PAGE` against our own
        // pagination rather than whatever Word's cache says.
        const action = fieldPlan?.get(c.id);
        if (action?.kind === 'hide') return null;

        switch (c.kind) {
          case 'text':
            return <span key={i}>{action?.kind === 'substitute' ? action.text : c.text}</span>;
          case 'tab':
            return (
              <span key={i} className="tab">
                {'    '}
              </span>
            );
          case 'break':
            return <br key={i} />;
          case 'drawing':
            // An anchored drawing is drawn once, by the page, at its own
            // coordinates. Rendering it here too would duplicate it.
            return c.anchored ? null : <DrawingView key={i} drawing={c} />;
          case 'fieldChar':
            // Normally a bare marker (no width, no text). The one exception:
            // a field whose source document cached no result run at all —
            // `applyFrame` in fields.ts substitutes onto the closing marker
            // itself in that case rather than dropping a computed value.
            return action?.kind === 'substitute' ? <span key={i}>{action.text}</span> : null;
          case 'instrText':
            return null;
          case 'footnoteReference': {
            const num = footnoteNumbers.get(c.footnoteId);
            if (num === undefined) return null;
            return (
              <sup key={i} className="note-ref">
                {num}
              </sup>
            );
          }
          case 'endnoteReference': {
            const num = endnoteNumbers.get(c.endnoteId);
            if (num === undefined) return null;
            return (
              <sup key={i} className="note-ref">
                {num}
              </sup>
            );
          }
          case 'oleObject':
            return <OleObjectView key={i} object={c} />;
          default:
            return null;
        }
      })}
    </span>
  );
}

/**
 * A block inside a table cell.
 *
 * Cells hold block content, which includes other tables — documents routinely
 * use an outer table for page layout and put the real content in tables inside
 * it. Rendering only the paragraphs dropped that content silently.
 */
function CellBlock({
  node,
  placed,
  contentWidth,
}: {
  node: BlockNode;
  placed: PlacedBlock;
  contentWidth: Twip;
}): JSX.Element | null {
  switch (node.kind) {
    case 'paragraph':
      return <ParagraphView p={node} placed={{ ...placed, continued: false }} />;
    case 'table': {
      // A nested table always draws whole: only the outermost table is split
      // across pages, which is what Word does too. Strip the parent's rowRange
      // and rowSplit so they are not mistaken for a slice of this table's own
      // rows — the windows in rowSplit are indexed by the *outer* row's cells,
      // so applying them here clips this table's columns by offsets belonging
      // to a different table entirely.
      const { rowRange: _outerRange, rowSplit: _outerSplit, ...rest } = placed;
      return (
        <TableView t={node} placed={{ ...rest, continued: false }} contentWidth={contentWidth} />
      );
    }
    case 'rawBlock':
      return (
        <span className="raw-block" title={node.raw.name}>
          {node.raw.name}
        </span>
      );
    case 'contentControlBlock':
      // Transparent to layout and paint, same as everywhere else this kind
      // appears: the control has no geometry of its own, so its wrapped
      // content renders exactly as if the wrapper were not there.
      return (
        <>
          {node.children.map((b, i) => (
            <CellBlock key={i} node={b} placed={placed} contentWidth={contentWidth} />
          ))}
        </>
      );
  }
}

/**
 * Index every drawing in the document by id, descending through inline
 * wrappers, table cells, and text-box content alike.
 *
 * The paginator places floating drawings by id, and a drawing can be nested
 * anywhere a run can — including inside another text box — so this cannot
 * assume the shallow "runs directly under a paragraph" shape.
 */
function collectDrawings(nodes: readonly unknown[], into: Map<string, DrawingContent>): void {
  for (const node of nodes) {
    const n = node as {
      kind?: string;
      id?: string;
      children?: readonly unknown[];
      rows?: readonly { cells: readonly { children: readonly unknown[] }[] }[];
      textBoxContent?: readonly unknown[];
    };
    if (n.kind === 'drawing' && n.id !== undefined) {
      into.set(n.id, node as DrawingContent);
      if (n.textBoxContent !== undefined) collectDrawings(n.textBoxContent, into);
      continue;
    }
    if (n.children !== undefined) collectDrawings(n.children, into);
    if (n.rows !== undefined) {
      for (const row of n.rows) for (const cell of row.cells) collectDrawings(cell.children, into);
    }
  }
}

/**
 * Anchored (`wp:anchor`) drawings owned by one header or footer body.
 *
 * `paginate.ts`'s `placeAnchoredDrawings` never sees these — it only walks
 * the main document section's blocks (its own doc comment says as much), so
 * a header/footer-owned floating drawing has nowhere else to get placed.
 * Without this, `RunView`'s inline renderer still correctly suppresses it
 * (an anchored drawing is never drawn inline, everywhere in this file, or it
 * would double-render for body content) — but nothing then draws it
 * separately for a header/footer, so it silently vanishes. Real repro:
 * Common Paper's Mutual NDA template renders a solid color bar across the
 * page header in Word; before this, the engine dropped it entirely.
 */
function headerFooterAnchoredDrawings(part: HeaderFooterPart | undefined): DrawingContent[] {
  if (part === undefined) return [];
  const byId = new Map<string, DrawingContent>();
  collectDrawings(part.children, byId);
  return [...byId.values()].filter((d) => d.anchored === true);
}

/**
 * An image.
 *
 * Sized from the DrawingML extent in EMU rather than the file's intrinsic
 * pixels: Word scales images on insert, so the stored bitmap is routinely a
 * different size from what the document displays.
 */
function DrawingView({ drawing }: { drawing: DrawingContent }): JSX.Element {
  const { media, charts, diagrams } = useContext(RenderContext);
  const { ownerRelId } = useContext(RenderContext);
  const src =
    drawing.relId === undefined
      ? undefined
      : mediaKeyFor(ownerRelId, drawing.relId)
          .map((k) => media.get(k))
          .find((v) => v !== undefined);

  const width = drawing.extent?.cx.value;
  const height = drawing.extent?.cy.value;
  const dims = {
    ...(width === undefined ? {} : { width: emuToCssPx(width as Emu) }),
    ...(height === undefined ? {} : { height: emuToCssPx(height as Emu) }),
  };

  if (drawing.chartRelId !== undefined) {
    const chart = mediaKeyFor(ownerRelId, drawing.chartRelId)
      .map((k) => charts.get(k))
      .find((v) => v !== undefined);
    return chart === undefined ? (
      <span className="drawing" style={dims} title={drawing.descr ?? drawing.name ?? 'chart'}>
        [chart]
      </span>
    ) : (
      <ChartView chart={chart} width={width} height={height} />
    );
  }

  if (drawing.diagramDataRelId !== undefined) {
    const diagram = mediaKeyFor(ownerRelId, drawing.diagramDataRelId)
      .map((k) => diagrams.get(k))
      .find((v) => v !== undefined);
    return diagram === undefined ? (
      <span className="drawing" style={dims} title={drawing.descr ?? drawing.name ?? 'diagram'}>
        [diagram]
      </span>
    ) : (
      <DiagramView diagram={diagram} width={width} height={height} />
    );
  }

  if (drawing.textBoxContent !== undefined && drawing.textBoxContent.length > 0) {
    // A text box shape (`wps:txbx` / `v:textbox`) genuinely carries content —
    // a cover-page title, a callout — not decoration. An anchored one is
    // positioned by the page (see PageSheet); an inline one flows here.
    //
    // `minHeight` rather than `height`: the shape declares a size, but Word
    // grows a text box whose content outruns it, and clipping the overflow
    // would hide real text.
    const placed: PlacedBlock = { nodeId: drawing.id, kind: 'paragraph', y: 0 as Twip, height: 0 as Twip };
    return (
      <div
        className="drawing textbox"
        style={{
          display: 'inline-block',
          ...(width === undefined ? {} : { width: emuToCssPx(width as Emu) }),
          ...(height === undefined ? {} : { minHeight: emuToCssPx(height as Emu) }),
        }}
      >
        {drawing.textBoxContent.map((b, i) => (
          <CellBlock key={i} node={b} placed={placed} contentWidth={(width ?? 0) as Twip} />
        ))}
      </div>
    );
  }

  if (src === undefined) {
    // An external or unresolvable image. Show its extent so the layout still
    // reflects the space it occupies rather than silently collapsing.
    return (
      <span className="drawing" style={dims} title={drawing.descr ?? drawing.name ?? 'image'}>
        [image]
      </span>
    );
  }

  return (
    <img
      className="drawing-img"
      src={src}
      alt={drawing.descr ?? drawing.name ?? ''}
      style={dims}
    />
  );
}

/**
 * Bar/line/pie charts, drawn as inline SVG from the values Word cached in the
 * chart part itself (see `importChart`'s doc comment — the backing workbook
 * is never opened). Series/slice colors are a fixed palette, not the theme's
 * actual accent colors: this package has no theme-color resolver yet (see
 * `DiagramShape.fill`'s doc comment for the same limitation), and a
 * consistent, readable palette is a more honest simplification than guessing
 * at colors that might be wrong for this specific document's theme.
 */
const CHART_COLORS = ['#4472C4', '#ED7D31', '#A5A5A5', '#FFC000', '#5B9BD5', '#70AD47'];

function ChartView({
  chart,
  width,
  height,
}: {
  chart: ChartModel;
  width: Emu | undefined;
  height: Emu | undefined;
}): JSX.Element {
  const dims = {
    ...(width === undefined ? {} : { width: emuToCssPx(width) }),
    ...(height === undefined ? {} : { height: emuToCssPx(height) }),
  };

  if (chart.chartType === 'unsupported' || chart.series.length === 0) {
    // Scatter, area, combo, and other chart types outside the three common
    // ones are not drawn — the bounding box is still reserved, same as an
    // unresolvable image, rather than collapsing to nothing.
    return (
      <span className="drawing" style={dims} title={chart.title ?? 'chart'}>
        [chart]
      </span>
    );
  }

  const VB_W = 400;
  const VB_H = 240;
  const pad = { top: chart.title === undefined ? 12 : 28, right: 12, bottom: 28, left: 12 };
  const plotWidth = VB_W - pad.left - pad.right;
  const plotHeight = VB_H - pad.top - pad.bottom;

  return (
    <svg
      className="chart"
      style={dims}
      viewBox={`0 0 ${VB_W} ${VB_H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={chart.title ?? `${chart.chartType} chart`}
    >
      {chart.title === undefined ? null : (
        <text x={VB_W / 2} y={16} textAnchor="middle" className="chart-title">
          {chart.title}
        </text>
      )}
      {chart.chartType === 'pie' ? (
        <PieSlices
          series={chart.series[0]}
          cx={VB_W / 2}
          cy={pad.top + plotHeight / 2}
          r={Math.min(plotWidth, plotHeight) / 2}
        />
      ) : (
        <CategoryPlot chart={chart} x={pad.left} y={pad.top} width={plotWidth} height={plotHeight} />
      )}
    </svg>
  );
}

/** Grouped bars or line series against a shared category axis. */
function CategoryPlot({
  chart,
  x,
  y,
  width,
  height,
}: {
  chart: ChartModel;
  x: number;
  y: number;
  width: number;
  height: number;
}): JSX.Element {
  const allValues = chart.series.flatMap((s) => s.values);
  const max = Math.max(0, ...allValues);
  const min = Math.min(0, ...allValues);
  const range = max - min || 1;
  const scaleY = (v: number): number => y + height - ((v - min) / range) * height;
  const zeroY = scaleY(0);

  if (chart.chartType === 'line') {
    return (
      <g>
        <line x1={x} y1={zeroY} x2={x + width} y2={zeroY} className="chart-axis" />
        {chart.series.map((s, si) => {
          const n = s.values.length;
          const points = s.values
            .map((v, i) => `${x + (n <= 1 ? width / 2 : (i / (n - 1)) * width)},${scaleY(v)}`)
            .join(' ');
          return (
            <polyline
              key={si}
              points={points}
              fill="none"
              stroke={CHART_COLORS[si % CHART_COLORS.length]}
              strokeWidth={2}
            />
          );
        })}
      </g>
    );
  }

  // Clustered bars: one group per category, one bar per series within it.
  const categoryCount = Math.max(...chart.series.map((s) => s.values.length), 1);
  const groupWidth = width / categoryCount;
  const barWidth = (groupWidth * 0.7) / Math.max(chart.series.length, 1);

  return (
    <g>
      <line x1={x} y1={zeroY} x2={x + width} y2={zeroY} className="chart-axis" />
      {chart.series.map((s, si) =>
        s.values.map((v, i) => {
          const groupX = x + i * groupWidth + groupWidth * 0.15;
          const barX = groupX + si * barWidth;
          const barTop = Math.min(scaleY(v), zeroY);
          const barHeight = Math.max(Math.abs(scaleY(v) - zeroY), 0.5);
          return (
            <rect
              key={`${si}-${i}`}
              x={barX}
              y={barTop}
              width={Math.max(barWidth - 1, 1)}
              height={barHeight}
              fill={CHART_COLORS[si % CHART_COLORS.length]}
            />
          );
        }),
      )}
    </g>
  );
}

function PieSlices({
  series,
  cx,
  cy,
  r,
}: {
  series: ChartModel['series'][number] | undefined;
  cx: number;
  cy: number;
  r: number;
}): JSX.Element {
  if (series === undefined || series.values.length === 0) return <g />;
  const total = series.values.reduce((a, b) => a + b, 0) || 1;
  let angle = -Math.PI / 2;
  return (
    <g>
      {series.values.map((v, i) => {
        const slice = (v / total) * Math.PI * 2;
        const x1 = cx + r * Math.cos(angle);
        const y1 = cy + r * Math.sin(angle);
        const end = angle + slice;
        const x2 = cx + r * Math.cos(end);
        const y2 = cy + r * Math.sin(end);
        const large = slice > Math.PI ? 1 : 0;
        const d = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`;
        angle = end;
        return <path key={i} d={d} fill={CHART_COLORS[i % CHART_COLORS.length]} />;
      })}
    </g>
  );
}

/**
 * A SmartArt diagram, drawn from the pre-baked shape list `importDiagram`
 * read out of Word's own fallback drawing (see `DiagramModel`'s doc comment).
 * `foreignObject` carries each shape's text so it wraps like real text
 * instead of being hand-wrapped into SVG `<text>` lines.
 */
function DiagramView({
  diagram,
  width,
  height,
}: {
  diagram: DiagramModel;
  width: Emu | undefined;
  height: Emu | undefined;
}): JSX.Element {
  const dims = {
    ...(width === undefined ? {} : { width: emuToCssPx(width) }),
    ...(height === undefined ? {} : { height: emuToCssPx(height) }),
  };

  if (diagram.shapes.length === 0) {
    return (
      <span className="drawing" style={dims} title="diagram">
        [diagram]
      </span>
    );
  }

  // Shapes are positioned in the diagram's own EMU coordinate space (values
  // in the millions), which does not necessarily line up with the
  // graphicFrame's own extent — bound the viewBox from the shapes themselves
  // so nothing gets clipped.
  //
  // The box is normalized to a `VB_W`-wide space rather than using the raw
  // EMU values as the viewBox directly: a `foreignObject`'s CSS pixel sizes
  // (the shape label's `font-size`) are scaled by the SVG's user-unit-to-
  // render-size ratio same as everything else in it, and a viewBox in the
  // millions against a render size of a few hundred CSS pixels scales a
  // 12px font down to a small fraction of a pixel — the text is there in
  // the DOM, genuinely unreadable on screen.
  const rawMaxX = Math.max(...diagram.shapes.map((s) => s.x + s.cx));
  const rawMaxY = Math.max(...diagram.shapes.map((s) => s.y + s.cy));
  const VB_W = 400;
  const scale = rawMaxX === 0 ? 1 : VB_W / rawMaxX;
  const vbH = rawMaxY * scale;

  return (
    <svg
      className="diagram"
      style={dims}
      viewBox={`0 0 ${VB_W} ${vbH}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label="diagram"
    >
      {diagram.shapes.map((s, i) => {
        const x = s.x * scale;
        const y = s.y * scale;
        const w = s.cx * scale;
        const h = s.cy * scale;
        return (
          <g key={i}>
            <rect
              x={x}
              y={y}
              width={w}
              height={h}
              rx={Math.min(w, h) * 0.06}
              className="diagram-shape"
              {...(s.fill === undefined ? {} : { fill: s.fill })}
            />
            {s.text.length === 0 ? null : (
              <foreignObject x={x} y={y} width={w} height={h}>
                <div className="diagram-shape-text">{s.text.join(' ')}</div>
              </foreignObject>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/**
 * An embedded OLE object (`w:object`) — a placeholder, not the real preview.
 * See `OleObjectContent`'s doc comment for why: Word's own fallback for these
 * is an EMF/WMF metafile, which has no native browser renderer.
 */
const OLE_LABELS: Readonly<Record<string, string>> = {
  'Excel.Sheet.12': 'Embedded Excel Worksheet',
  'Excel.Sheet.8': 'Embedded Excel Worksheet',
  'Word.Document.12': 'Embedded Word Document',
  'PowerPoint.Show.12': 'Embedded PowerPoint Presentation',
  'AcroExch.Document': 'Embedded PDF Document',
  'AcroExch.Document.DC': 'Embedded PDF Document',
};

function OleObjectView({ object }: { object: OleObjectContent }): JSX.Element {
  const dims = {
    ...(object.width === undefined ? {} : { width: twipsToCssPx(object.width) }),
    ...(object.height === undefined ? {} : { height: twipsToCssPx(object.height) }),
  };
  const label =
    object.progId === undefined ? 'Embedded object' : OLE_LABELS[object.progId] ?? object.progId;

  return (
    <span className="ole-object" style={dims} title={label}>
      {label}
    </span>
  );
}

/**
 * Header and footer bodies are ordinary block content in a different box.
 * Exported for `pageBreakDecorations.ts` (issue #57 live pagination) — see
 * `RenderContext`'s own comment.
 */
export function HeaderFooterBody({
  part,
  contentWidth,
}: {
  part: HeaderFooterPart;
  contentWidth: Twip;
}): JSX.Element {
  const outer = useContext(RenderContext);
  const placed: PlacedBlock = {
    nodeId: part.id,
    kind: 'paragraph',
    y: 0 as Twip,
    height: 0 as Twip,
  };
  // Comment highlighting is scoped to the body. Two reasons, and either alone
  // is sufficient: an anchor resolved from `body.children` says nothing about
  // a header, and node ids are only unique within the part that issued them —
  // every header and footer is imported with its own id counter, so its `p35`
  // is a different paragraph from the body's `p35`. Left unscoped, a comment
  // on body text lit up the running header instead, on every page it appears.
  const { commentsByBlock: _bodyOnly, ...shared } = outer;
  return (
    <RenderContext.Provider value={{ ...shared, ownerRelId: part.relId }}>
      {part.children.map((b, i) => (
        <CellBlock key={i} node={b} placed={placed} contentWidth={contentWidth} />
      ))}
    </RenderContext.Provider>
  );
}

/**
 * OOXML border-art style → CSS `border-style` (ECMA-376 §17.18.2, `ST_Border`).
 * Word supports ~30 decorative art styles this maps down to a handful of CSS
 * primitives for; `solid` is the fallback for anything more exotic than that
 * — the same approximation Word itself falls back to in contexts that can't
 * render the art pattern, not a guess unique to this renderer.
 */
function cssBorderStyle(style: string): string {
  switch (style) {
    case 'nil':
    case 'none':
      return 'none';
    case 'double':
    case 'triple':
      return 'double';
    case 'dotted':
      return 'dotted';
    case 'dashed':
    case 'dashSmallGap':
    case 'dotDash':
    case 'dotDotDash':
      return 'dashed';
    default:
      return 'solid';
  }
}

function borderCss(edge: BorderEdge | undefined): string | undefined {
  if (edge === undefined) return undefined;
  const style = cssBorderStyle(edge.style);
  if (style === 'none') return 'none';
  const widthPx = Math.max(1, Math.round(eighthPointsToCssPx(eighthPoint(edge.size?.value ?? 4))));
  const color = edge.color !== undefined && edge.color !== 'auto' ? `#${edge.color}` : '#000000';
  return `${widthPx}px ${style} ${color}`;
}

function TableView({
  t,
  placed,
  contentWidth,
}: {
  t: Table;
  placed: PlacedBlock;
  contentWidth: Twip;
}): JSX.Element {
  const { resolve } = useContext(RenderContext);
  const range = placed.rowRange ?? { start: 0, end: t.rows.length };
  const rows = t.rows.slice(range.start, range.end);

  // The same widths the measurer used. If these two disagree the failure is
  // silent — the paginator reserves space for a table that draws at a different
  // height, and pages break in the wrong places while each page still looks
  // individually plausible.
  const widths = columnWidths(t, contentWidth);
  const declaredTotal = widths.reduce((a, b) => a + b, 0);

  return (
    <table
      className="tbl"
      style={{
        tableLayout: widths.length > 0 ? 'fixed' : 'auto',
        width: declaredTotal > 0 ? px(declaredTotal) : '100%',
      }}
    >
      {widths.length > 0 && (
        <colgroup>
          {widths.map((w, i) => (
            <col key={i} style={{ width: px(w) }} />
          ))}
        </colgroup>
      )}
      <tbody>
        {rows.map((row, ri) => {
          // Per-cell text widths, tracking the column cursor across spans, so a
          // nested table is laid out against its actual cell rather than the
          // full page width.
          const cellWidths: number[] = [];
          const columnStarts: number[] = [];
          let column = 0;
          for (const c of row.cells) {
            columnStarts.push(column);
            cellWidths.push(cellTextWidth(c, t, widths, column, contentWidth));
            column += Math.max(1, c.tcPr?.gridSpan ?? 1);
          }

          return (
          <tr key={ri}>
            {row.cells.map((cell, ci) => {
              // A continuing vertical merge is drawn by the cell that started
              // the span, so the continuation cells render nothing.
              if (cell.tcPr?.vMerge === 'continue') return null;
              const span = cell.tcPr?.gridSpan;
              // The measurer reserves exactly these margins — vertical ones
              // added to the row height, horizontal ones taken out of the text
              // width by `cellTextWidth` — so the painted cell has to use the
              // same numbers or the two disagree about how tall every row is.
              const margins = cell.tcPr?.margins ?? t.tblPr?.cellMargins;

              // A row taller than the page is drawn one band at a time, each
              // cell showing the slice of its content the paginator assigned.
              // A cell that ran out above this band gets a zero-height slice
              // and draws nothing. The cell's own margins are already counted
              // inside the slice, so they must not be applied as padding again.
              const slice = placed.rowSplit?.cells[ci];
              const body = cell.children.map((b, bi) => (
                <CellBlock
                  key={bi}
                  node={b}
                  placed={placed}
                  contentWidth={(cellWidths[ci] ?? contentWidth) as Twip}
                />
              ));

              // The table style this cell's assigned style contributes
              // (shading, banding, header-row look, borders) — resolved
              // against this cell's real position in the *whole* table
              // (`range.start + ri`), not the paginated slice, since which
              // page a row lands on has no bearing on which style overlay
              // applies to it (issue #64).
              const resolvedCell = resolveTableCellFormatting(resolve, t, cell, {
                rowIndex: range.start + ri,
                rowCount: t.rows.length,
                columnIndex: columnStarts[ci] ?? 0,
                columnCount: widths.length,
                span: span ?? 1,
              });
              const shading = cell.tcPr?.shading ?? resolvedCell.shading;
              const borders = cell.tcPr?.borders ?? resolvedCell.borders;

              return (
                <td
                  key={ci}
                  colSpan={span === undefined || span < 2 ? undefined : span}
                  style={{
                    verticalAlign: cell.tcPr?.vAlign ?? 'top',
                    paddingTop: slice === undefined ? px(cellMarginTwips(margins?.top) ?? 0) : 0,
                    paddingBottom: slice === undefined ? px(cellMarginTwips(margins?.bottom) ?? 0) : 0,
                    paddingLeft: px(cellMarginTwips(margins?.start) ?? DEFAULT_CELL_MARGIN),
                    paddingRight: px(cellMarginTwips(margins?.end) ?? DEFAULT_CELL_MARGIN),
                    backgroundColor:
                      shading?.fill !== undefined && shading.fill !== 'auto'
                        ? `#${shading.fill}`
                        : undefined,
                    borderTop: borderCss(borders?.top),
                    borderBottom: borderCss(borders?.bottom),
                    borderLeft: borderCss(borders?.start),
                    borderRight: borderCss(borders?.end),
                  }}
                >
                  {slice === undefined ? (
                    body
                  ) : (
                    <div style={{ height: px(slice.height), overflow: 'hidden' }}>
                      <div
                        style={{
                          marginTop: -px(slice.offset),
                          paddingTop: px(cellMarginTwips(margins?.top) ?? 0),
                        }}
                      >
                        {body}
                      </div>
                    </div>
                  )}
                </td>
              );
            })}
          </tr>
          );
        })}
      </tbody>
    </table>
  );
}

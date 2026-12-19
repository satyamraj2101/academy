/**
 * Page-break decorations — issue #57 live pagination, the full build after
 * the #107 spike proved decoration *positioning* holds up against real
 * documents with tables/images crossing page breaks.
 *
 * The approach Satyam signed off on: overlay real page-boundary positions
 * from `@agmx/layout`'s own pagination onto the live, editable ProseMirror
 * surface via decorations — the same mechanism `fieldChips.ts` already uses
 * for chip styling (`Decoration`/`DecorationSet`, a real shipped pattern in
 * this codebase), extended to a block-level widget instead of an inline one.
 * The underlying document stays one continuous editable tree; only the
 * visual gap is injected. Debounced recomputation (not per-keystroke) and
 * the persisted `DomMeasurer` this depends on live in `EditorView.tsx`,
 * which calls `pageBreakPlugin`/`refreshPageBreaks` below after each fresh
 * `repaginate()` result.
 *
 * **Named gap, not silently solved** (Satyam's explicit ask): a paragraph
 * split at a line boundary (`PlacedBlock.lineRange` set instead of
 * `rowRange`) positions the gap at the *paragraph's* own start, not the
 * exact line — `findPageBreakPosition` returns `approximate: true` for this
 * case, and `computePageBreakDecorations` renders it with a
 * `data-approximate="true"` attribute and a distinguishing dotted border
 * (`styles.css`) so it reads as an honest approximation in the live surface
 * itself, not just in a source comment.
 */

import { Plugin } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import { createRoot, type Root } from 'react-dom/client';
import { createElement } from 'react';
import type { Page, DocumentSection } from '@agmx/layout';
import { resolveSectionBands } from '@agmx/layout';
import { pickHeaderFooter } from '@agmx/ooxml-parse';
import type { HeaderFooterPart, Twip } from '@agmx/ooxml-model';
import type { LoadedDocument } from './engine.js';
import { RenderContext, HeaderFooterBody, type RenderCtx } from './PageView.js';

/**
 * A top-level node's ProseMirror position, found by the same `ooxml.id`
 * match `OutlinePanel.tsx`'s `goTo` already uses — every node and mark
 * carries its originating AST node (minus children) under `attrs.ooxml`
 * (`pm-schema/src/schema.ts`'s own header comment), so this is reading an
 * existing, proven mapping, not inventing a new one.
 */
function findPositionById(doc: PMNode, id: string): number | undefined {
  let target: number | undefined;
  doc.descendants((node, pos) => {
    if (target !== undefined) return false;
    const ooxml = node.attrs['ooxml'] as { id?: string } | null | undefined;
    if (ooxml?.id === id) {
      target = pos;
      return false;
    }
    return true;
  });
  return target;
}

/**
 * Position of the start of row `rowIndex` inside the `table` node at
 * `tablePos`. Index-based, not id-based — `PlacedBlock.rowRange` addresses
 * a split by row *index* within the table (`paginate.ts`'s own type), and
 * `tableRow` nodes don't need a stable id of their own for this: ProseMirror
 * already gives positional access to a parent's children.
 */
function positionOfRow(doc: PMNode, tablePos: number, rowIndex: number): number | undefined {
  const tableNode = doc.nodeAt(tablePos);
  if (tableNode === null || tableNode === undefined || tableNode.type.name !== 'table') {
    return undefined;
  }
  let found: number | undefined;
  let i = 0;
  tableNode.forEach((_rowNode, rowOffset) => {
    if (i === rowIndex && found === undefined) {
      // +1 to enter the table's own content, matching how `doc.descendants`
      // reports a node-start position (before the node), while `forEach`'s
      // `rowOffset` is relative to the *table's content*, not the document.
      found = tablePos + 1 + rowOffset;
    }
    i++;
  });
  return found;
}

/** A resolved page-break position, and whether it's exact or an approximation. */
export interface PageBreakPosition {
  readonly pos: number;
  /**
   * `true` when this position falls back to a paragraph's own start because
   * the split happened mid-paragraph, at a line boundary (`lineRange`) not
   * yet resolved to an exact position — see this file's header comment.
   */
  readonly approximate: boolean;
}

/**
 * Where page `pageIndex`'s content ends and `pageIndex + 1`'s begins, as a
 * ProseMirror document position — or `undefined` if it can't be resolved
 * (a node id from the pagination result that isn't found in the live doc,
 * which can happen transiently if `doc` and `pages` are from different
 * revisions; the caller should recompute both together, not fail loudly
 * here for one stale frame).
 */
export function findPageBreakPosition(
  doc: PMNode,
  page: Page,
  nextPage: Page,
): PageBreakPosition | undefined {
  const lastPlaced = page.blocks[page.blocks.length - 1];
  const firstNextPlaced = nextPage.blocks[0];
  if (lastPlaced === undefined || firstNextPlaced === undefined) return undefined;

  if (
    lastPlaced.nodeId === firstNextPlaced.nodeId &&
    lastPlaced.rowRange !== undefined &&
    firstNextPlaced.rowRange !== undefined
  ) {
    // The same table continues onto the next page — the break falls
    // *inside* it, at the row where the next page's placement resumes, not
    // between two different top-level blocks.
    const tablePos = findPositionById(doc, lastPlaced.nodeId);
    if (tablePos === undefined) return undefined;
    const pos = positionOfRow(doc, tablePos, firstNextPlaced.rowRange.start);
    return pos === undefined ? undefined : { pos, approximate: false };
  }

  const pos = findPositionById(doc, firstNextPlaced.nodeId);
  if (pos === undefined) return undefined;

  // A paragraph split at a line boundary (`lineRange` set instead of
  // `rowRange`) also lands here, since it's neither the row-split case
  // above nor a genuinely different top-level block starting the next
  // page — `PlacedBlock.lineRange` gives line *indices* within the
  // paragraph, not character offsets, so resolving the precise mid-line
  // position needs the same line-box data `dom-measurer.ts` computes,
  // threaded through to here. Named as an approximation, not silently
  // presented as exact: the gap still lands on the correct paragraph, just
  // at its top rather than mid-line.
  const approximate =
    lastPlaced.nodeId === firstNextPlaced.nodeId && firstNextPlaced.lineRange !== undefined;
  return { pos, approximate };
}

/**
 * The header/footer bands declared for `page`'s section, resolved with the
 * same inheritance and in-section page-parity rules `PageView.tsx`'s own
 * `bandsFor` already applies (a section declaring neither carries the
 * previous section's forward — ECMA-376 17.10.5). Kept in lockstep with
 * `PageView.tsx` deliberately: two independent copies of this resolution
 * would drift.
 */
function bandsForPage(
  page: Page,
  pages: readonly Page[],
  bands: ReturnType<typeof resolveSectionBands>,
  doc: LoadedDocument,
): { header: HeaderFooterPart | undefined; footer: HeaderFooterPart | undefined } {
  const band = bands[page.sectionIndex];
  const firstPageOfSection = pages.find((p) => p.sectionIndex === page.sectionIndex)?.index ?? page.index;
  const lookup = (relId: string): HeaderFooterPart | undefined => doc.headersFooters.get(relId);
  const opts = {
    pageIndex: page.index - firstPageOfSection,
    titlePage: band?.titlePage === true,
    evenAndOddHeaders: doc.evenAndOddHeaders,
  };
  return {
    header: pickHeaderFooter(band?.headerRefs, lookup, opts),
    footer: pickHeaderFooter(band?.footerRefs, lookup, opts),
  };
}

/** Minimal `RenderCtx` for one page's header/footer content — same shape `PageView.tsx`'s `PageSheet` provides, without the body-only fields (`commentsByBlock`, selection). */
function renderCtxFor(doc: LoadedDocument, pageNumber: number, pageCount: number, sectionPageCount: number | undefined): RenderCtx {
  return {
    resolve: doc.resolve,
    listLabels: doc.listLabels,
    media: doc.media,
    // Header/footer content never carries a chart or SmartArt diagram — this
    // decoration surface only ever draws header/footer bodies — so empty is
    // correct, not just a placeholder.
    charts: new Map(),
    diagrams: new Map(),
    fieldContext: {
      pageNumber,
      pageCount,
      ...(sectionPageCount === undefined ? {} : { sectionPageCount }),
    },
    // Header/footer content never carries a footnote reference — Word does
    // not allow one there — so empty is correct, not just a placeholder.
    footnoteNumbers: new Map(),
    footnotesById: new Map(),
    endnoteNumbers: new Map(),
    endnotesById: new Map(),
  };
}

/**
 * All page-break decorations for `pages` against the live `doc` — both the
 * plain labeled gap (kept from the spike, cheap and useful for
 * verification) and, when the section declares them, real header/footer
 * content: the leaving page's footer stacked above the entering page's
 * header, mounted via a standalone React root per widget (unmounted in the
 * widget's own `destroy` callback — `Decoration.widget` supports this, per
 * `prosemirror-view`'s own types). Recomputed on demand by the caller
 * (`EditorView.tsx`'s debounce, not per-keystroke) whenever it has a fresh
 * `repaginate()` result to show.
 *
 * Creating a fresh React root per widget on every recompute is real but
 * small overhead (typical documents have tens of breaks, not thousands, and
 * this only runs after a debounced typing pause) — an accepted tradeoff,
 * not something optimized away here.
 */
export function computePageBreakDecorations(
  doc: PMNode,
  pages: readonly Page[],
  sections: readonly DocumentSection[],
  sourceDoc: LoadedDocument,
): DecorationSet {
  const decos: Decoration[] = [];
  const bands = resolveSectionBands(sections);
  const pagesPerSection = new Map<number, number>();
  for (const p of pages) pagesPerSection.set(p.sectionIndex, (pagesPerSection.get(p.sectionIndex) ?? 0) + 1);

  for (let i = 0; i < pages.length - 1; i++) {
    const page = pages[i];
    const nextPage = pages[i + 1];
    if (page === undefined || nextPage === undefined) continue;

    const resolved = findPageBreakPosition(doc, page, nextPage);
    if (resolved === undefined) continue;
    const { pos, approximate } = resolved;

    const footer = bandsForPage(page, pages, bands, sourceDoc).footer;
    const header = bandsForPage(nextPage, pages, bands, sourceDoc).header;
    const contentWidth = (nextPage.widthTwips - nextPage.margins.left - nextPage.margins.right) as Twip;

    decos.push(
      Decoration.widget(
        pos,
        () => {
          const el = document.createElement('div');
          el.className = 'page-break-gap';
          if (approximate) el.setAttribute('data-approximate', 'true');
          el.contentEditable = 'false';
          el.setAttribute('data-page-break-after', String(page.index + 1));

          const label = document.createElement('div');
          label.className = 'page-break-gap-label';
          label.textContent = `Page ${page.index + 2}`;
          el.appendChild(label);

          let footerRoot: Root | undefined;
          let headerRoot: Root | undefined;

          if (footer !== undefined) {
            const footerHost = document.createElement('div');
            footerHost.className = 'page-break-hf page-break-hf-footer';
            el.appendChild(footerHost);
            footerRoot = createRoot(footerHost);
            footerRoot.render(
              createElement(
                RenderContext.Provider,
                { value: renderCtxFor(sourceDoc, page.index + 1, pages.length, pagesPerSection.get(page.sectionIndex)) },
                createElement(HeaderFooterBody, { part: footer, contentWidth }),
              ),
            );
          }

          if (header !== undefined) {
            const headerHost = document.createElement('div');
            headerHost.className = 'page-break-hf page-break-hf-header';
            el.appendChild(headerHost);
            headerRoot = createRoot(headerHost);
            headerRoot.render(
              createElement(
                RenderContext.Provider,
                {
                  value: renderCtxFor(
                    sourceDoc,
                    nextPage.index + 1,
                    pages.length,
                    pagesPerSection.get(nextPage.sectionIndex),
                  ),
                },
                createElement(HeaderFooterBody, { part: header, contentWidth }),
              ),
            );
          }

          // Stashed on the node itself rather than a closure the `destroy`
          // callback below already has, so nothing here relies on capturing
          // mutable `let` bindings across the two branches above.
          (el as HTMLDivElement & { __roots?: Root[] }).__roots = [footerRoot, headerRoot].filter(
            (r): r is Root => r !== undefined,
          );
          return el;
        },
        {
          // Binds to the position *before* the following content, so typing
          // right at the break extends the following page's paragraph
          // rather than landing inside the widget.
          side: -1,
          // ProseMirror calls `destroy` synchronously during its own DOM
          // sync, which can itself run while the outer `EditorSurface`
          // React tree is mid-render (e.g. the `setTick` re-render
          // `dispatchTransaction` already triggered in the same tick) —
          // unmounting a root synchronously in that window produces a real
          // React warning ("Attempted to synchronously unmount a root
          // while React was already rendering"), caught live against
          // `corpus-64490f9cf1e8d58b.docx`. A microtask (`queueMicrotask`)
          // was not late enough — still landed inside the same render pass
          // in practice — so this defers with a macrotask instead, which
          // definitely runs after React's commit finishes. The widget's own
          // DOM node is already detached by then, so the extra tick is
          // invisible to the user.
          destroy: (node) => {
            const roots = (node as unknown as HTMLDivElement & { __roots?: Root[] }).__roots;
            if (roots === undefined || roots.length === 0) return;
            setTimeout(() => {
              for (const root of roots) root.unmount();
            }, 0);
          },
        },
      ),
    );
  }

  return DecorationSet.create(doc, decos);
}

/**
 * `getPages`/`getSections` are read fresh on every recompute rather than
 * captured once — same ref-reading pattern `fieldChipPlugin` already uses
 * for its catalog — so a new `repaginate()` result can be shown without
 * tearing the editor down. `null` (no pagination computed yet) renders no
 * decorations at all, not stale ones.
 */
export function pageBreakPlugin(
  getPages: () => readonly Page[] | null,
  getSections: () => readonly DocumentSection[] | null,
  sourceDoc: LoadedDocument,
): Plugin {
  return new Plugin({
    props: {
      decorations(state) {
        const pages = getPages();
        const sections = getSections();
        if (pages === null || sections === null) return DecorationSet.empty;
        return computePageBreakDecorations(state.doc, pages, sections, sourceDoc);
      },
    },
  });
}

/** Re-renders page-break decorations after a fresh `repaginate()` with no doc transaction of its own. */
export function refreshPageBreaks(view: EditorView | null): void {
  view?.updateState(view.state);
}

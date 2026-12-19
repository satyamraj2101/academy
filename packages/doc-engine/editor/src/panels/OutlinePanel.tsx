/**
 * Document Outline panel (#30/U2, `EDITOR_UX_ANALYSIS.md` §5a).
 *
 * Nothing new is needed in the engine — sequenced first among the panels for
 * exactly that reason (§9). Numbering already exists and is already correct
 * (`@agmx/ooxml-model`'s `listLabels`, recomputed on every edit and correct
 * even after conditional exclusion); this panel is presentation over data
 * that already exists.
 *
 * A heading is identified by its *resolved* `outlineLevel`, not by a direct
 * `w:outlineLvl` on the paragraph or by matching a "Heading" style name.
 * Checked against a real corpus file (`formatted-report.docx`): Word's own
 * built-in Heading1/Heading2 styles carry `w:outlineLvl` on the *style*
 * definition in `styles.xml` (`0`/`1`), never directly on a paragraph in
 * `document.xml` — so reading `paragraph.pPr.outlineLevel` directly would
 * find nothing in an entirely ordinary document. `resolveParagraph` walks
 * the style chain the same way it already does for every other inherited
 * property, so `resolved.outlineLevel` is the one place that's actually
 * populated. Exactly the same class of gap `effectiveNumbering` closed for
 * style-inherited `w:numPr` earlier this sweep (#57/#67) — style-inherited
 * properties need the resolved paragraph, not the raw one, or they're
 * silently invisible for ordinary real-world documents.
 */

import { useMemo } from 'react';
import type { JSX } from 'react';
import { Selection } from 'prosemirror-state';
import type { EditorView as PMEditorView } from 'prosemirror-view';
import {
  resolveParagraph,
  type BlockNode,
  type ListLabel,
  type Paragraph,
  type ResolveContext,
} from '@agmx/ooxml-model';
import type { LoadedDocument } from '../engine.js';

export interface OutlineEntry {
  readonly id: string;
  readonly level: number;
  readonly text: string;
  readonly label: string | undefined;
}

interface TextLike {
  readonly kind: string;
  readonly text?: string;
  readonly children?: readonly unknown[];
}

export function textOf(node: TextLike): string {
  if (node.kind === 'text') return node.text ?? '';
  if (node.children === undefined) return '';
  return node.children.map((child) => textOf(child as TextLike)).join('');
}

/**
 * Walks a body for heading-styled paragraphs, in document order, descending
 * into table cells and content-control blocks the same way `computeListLabels`
 * already does (numbered clauses and headings alike are routinely nested
 * inside either in a real contract).
 *
 * Takes `resolve: ResolveContext` rather than a whole `LoadedDocument` —
 * this is the only field of the document this function actually needs, and
 * a bare `ResolveContext` is what makes it testable without constructing a
 * full loaded document fixture.
 */
export function computeOutline(
  blocks: readonly BlockNode[],
  resolve: ResolveContext,
  listLabels: ReadonlyMap<string, ListLabel>,
): OutlineEntry[] {
  const out: OutlineEntry[] = [];
  const walk = (nodes: readonly BlockNode[]): void => {
    for (const block of nodes) {
      if (block.kind === 'paragraph') {
        const resolved = resolveParagraph(resolve, block as Paragraph);
        if (resolved.outlineLevel !== undefined) {
          const text = textOf(block as unknown as TextLike).trim();
          if (text.length > 0) {
            out.push({
              id: block.id,
              level: resolved.outlineLevel,
              text,
              label: listLabels.get(block.id)?.text,
            });
          }
        }
      } else if (block.kind === 'table') {
        for (const row of block.rows) {
          for (const cell of row.cells) walk(cell.children);
        }
      } else if (block.kind === 'contentControlBlock') {
        walk(block.children);
      }
    }
  };
  walk(blocks);
  return out;
}

export interface OutlinePanelProps {
  readonly doc: LoadedDocument;
  readonly view: PMEditorView | null;
}

export function OutlinePanel({ doc, view }: OutlinePanelProps): JSX.Element {
  const headings = useMemo(
    () => computeOutline(doc.body.children, doc.resolve, doc.listLabels),
    [doc],
  );

  const goTo = (id: string): void => {
    if (view === null) return;
    let target: number | undefined;
    view.state.doc.descendants((node, pos) => {
      if (target !== undefined) return false;
      const ooxml = node.attrs['ooxml'] as { id?: string } | null | undefined;
      if (ooxml?.id === id) {
        target = pos;
        return false;
      }
      return true;
    });
    if (target === undefined) return;
    const $pos = view.state.doc.resolve(target);
    view.dispatch(view.state.tr.setSelection(Selection.near($pos)));
    // Not `.scrollIntoView()` on the transaction: ProseMirror's own scroll
    // algorithm stops at the *nearest* ancestor with `overflow` other than
    // `visible` and adjusts only that container's scrollTop, without
    // recursing further up if that container turns out unable to scroll.
    // In both hosts this panel actually runs in (`apps/studio`'s
    // `main.canvas`, `apps/web`'s document pane), that nearest ancestor is
    // declared `overflow: auto` for its own scrollbar styling but isn't
    // height-constrained by the surrounding flex chain, so it never
    // actually overflows — a dead end that left real jumps (a heading most
    // of a page down) short by hundreds of pixels. Native
    // `Element.scrollIntoView()` walks the *entire* ancestor chain instead
    // of stopping at the first candidate, so it reaches the real scrollable
    // ancestor (`documentElement`) correctly. Confirmed live: PM's own path
    // left `scrollTop` at ~260px short of a target 2394px down; native
    // `scrollIntoView` reached it in one call.
    //
    // `nodeDOM`, not `domAtPos`: `target` is a node-*start* position, and
    // `domAtPos` at a node boundary is free to resolve to the *parent*
    // container with a child offset rather than a node inside the heading
    // itself — confirmed live, that returned the whole ProseMirror content
    // div, so `scrollIntoView({block:'center'})` centered on the entire
    // document instead of the heading and undershot by hundreds of pixels.
    // `nodeDOM` is the correct API for a node-start position: it returns
    // the actual rendered element for that document node.
    const dom = view.nodeDOM(target);
    const el = dom instanceof HTMLElement ? dom : (dom?.parentElement ?? null);
    el?.scrollIntoView({ block: 'center' });
    view.dom.focus({ preventScroll: true });
  };

  if (headings.length === 0) {
    return <p className="panel-empty-note">No headings in this document.</p>;
  }

  return (
    <nav className="outline-panel" aria-label="Document outline">
      {headings.map((h) => (
        <button
          key={h.id}
          type="button"
          className="outline-entry"
          style={{ paddingLeft: `${8 + h.level * 12}px` }}
          onClick={() => goTo(h.id)}
          title={h.text}
        >
          {h.label !== undefined && <span className="outline-label">{h.label}</span>}
          <span className="outline-text">{h.text}</span>
        </button>
      ))}
    </nav>
  );
}

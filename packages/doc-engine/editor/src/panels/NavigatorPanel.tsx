/**
 * Navigator panel (#89 — wires the `navigator` ribbon control,
 * `editorFeatures.ts`). Distinct from `OutlinePanel` (#30/U2): Outline
 * lists heading-styled paragraphs only (resolved `outlineLevel`); this
 * lists every *numbered clause* (`doc.listLabels`, already computed on
 * every edit — nothing new to build here per the control's own note),
 * which in a real contract is nearly every paragraph, headings or not.
 * Bullets are excluded — `goToClause`'s own prompt only ever asks for a
 * clause number ("1.1 or (a)"), never a bullet glyph, and a bulleted list
 * isn't what "jump by clause" means in a contract.
 */

import { useMemo } from 'react';
import type { JSX } from 'react';
import { Selection } from 'prosemirror-state';
import type { EditorView as PMEditorView } from 'prosemirror-view';
import type { BlockNode, ListLabel } from '@agmx/ooxml-model';
import { textOf } from './OutlinePanel.js';
import type { LoadedDocument } from '../engine.js';

export interface NavigatorEntry {
  readonly id: string;
  readonly label: string;
  readonly text: string;
}

export function computeNavigatorEntries(
  blocks: readonly BlockNode[],
  listLabels: ReadonlyMap<string, ListLabel>,
): NavigatorEntry[] {
  const out: NavigatorEntry[] = [];
  const walk = (nodes: readonly BlockNode[]): void => {
    for (const block of nodes) {
      if (block.kind === 'paragraph') {
        const label = listLabels.get(block.id);
        if (label !== undefined && !label.isBullet) {
          const text = textOf(block as unknown as { kind: string; text?: string; children?: readonly unknown[] }).trim();
          out.push({ id: block.id, label: label.text, text });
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

export interface NavigatorPanelProps {
  readonly doc: LoadedDocument;
  readonly view: PMEditorView | null;
}

export function NavigatorPanel({ doc, view }: NavigatorPanelProps): JSX.Element {
  const entries = useMemo(
    () => computeNavigatorEntries(doc.body.children, doc.listLabels),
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
    const dom = view.nodeDOM(target);
    const el = dom instanceof HTMLElement ? dom : (dom?.parentElement ?? null);
    el?.scrollIntoView({ block: 'center' });
    view.dom.focus({ preventScroll: true });
  };

  if (entries.length === 0) {
    return <p className="panel-empty-note">No numbered clauses in this document.</p>;
  }

  return (
    <nav className="navigator-panel" aria-label="Clause navigator">
      {entries.map((entry) => (
        <button
          key={entry.id}
          type="button"
          className="navigator-entry"
          onClick={() => goTo(entry.id)}
          title={entry.text}
        >
          <span className="navigator-label">{entry.label}</span>
          <span className="navigator-text">{entry.text}</span>
        </button>
      ))}
    </nav>
  );
}

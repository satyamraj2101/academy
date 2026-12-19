/**
 * The small bar that appears beside a selection.
 *
 * The point is not to duplicate the toolbar — it is that the three or four
 * things you want *immediately after selecting words* (emphasis, a link, a
 * comment) should be under the cursor rather than 200px away at the top of the
 * screen. Everything else stays in the toolbar and the palette.
 *
 * Two rules, both learned from the version this replaces:
 *
 *   - **It appears only for a real, non-empty text selection inside the prose.**
 *     The previous attempt rendered whenever the editor had focus, so it hovered
 *     over blank space with nothing selected and no way to dismiss it.
 *   - **It is positioned from the selection's own rectangle**, measured through
 *     ProseMirror's `coordsAtPos`, and clamped to the viewport so it never
 *     renders half off-screen at the top of a document or the edge of a line.
 */

import type { JSX } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { EditorView as PMEditorView } from 'prosemirror-view';
import type { LoadedDocument } from './engine.js';
import { featuresFor, isLive, type FeatureContext, type Mode } from './editorFeatures.js';
import { satisfies, featureName } from './featureLogic.js';
import { iconFor } from './icons.js';

/** Ordered by how often a hand reaches for it right after selecting text. */
const WANTED = ['bold', 'italic', 'underline', 'strike', 'highlight', 'hyperlink', 'newComment'];

const GAP = 10;
const BAR_H = 36;

export function SelectionToolbar({
  view,
  doc,
  mode,
  tick,
  ctx,
  enabled,
}: {
  view: PMEditorView | null;
  doc: LoadedDocument;
  mode: Mode;
  /** Bumped on every transaction, so this re-measures as the selection moves. */
  tick: number;
  ctx: FeatureContext;
  /** False in Tag mode, where the prose is locked and formatting is meaningless. */
  enabled: boolean;
}): JSX.Element | null {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  // Layout effect: measure and place before paint, so it never appears in the
  // wrong spot for a frame and then jump.
  useLayoutEffect(() => {
    if (!enabled || view === null || !view.hasFocus()) {
      setPos(null);
      return;
    }
    const { state } = view;
    const { from, to, empty } = state.selection;
    if (empty || to - from < 1) {
      setPos(null);
      return;
    }

    try {
      const start = view.coordsAtPos(from);
      const end = view.coordsAtPos(to);
      const midX = (Math.min(start.left, end.left) + Math.max(start.right, end.right)) / 2;
      const topY = Math.min(start.top, end.top);

      const width = barRef.current?.offsetWidth ?? 240;
      const half = width / 2;
      // Clamp horizontally so a selection at either margin still shows the whole
      // bar, and flip below the selection when there is no room above it.
      const left = Math.max(GAP + half, Math.min(window.innerWidth - GAP - half, midX));
      const above = topY - GAP - BAR_H;
      const top = above > GAP ? above : Math.max(start.bottom, end.bottom) + GAP;

      setPos({ top, left });
    } catch {
      // `coordsAtPos` throws if the position is not currently rendered — during
      // a re-mount, or for a selection scrolled out of the rendered range.
      setPos(null);
    }
  }, [view, tick, enabled]);

  if (pos === null || view === null) return null;

  const state = view.state;
  const items = featuresFor(mode)
    .filter((f) => f.kind === 'button' && WANTED.includes(f.id) && isLive(f))
    .filter((f) => satisfies(f.requires, state, doc) === true)
    .sort((a, b) => WANTED.indexOf(a.id) - WANTED.indexOf(b.id));

  if (items.length === 0) return null;

  return (
    <div
      ref={barRef}
      className="sel-bar"
      style={{ top: pos.top, left: pos.left }}
      role="toolbar"
      aria-label="Formatting for the selected text"
      // Keeps the selection alive — a mousedown that steals focus would collapse
      // it before the click ever lands.
      onMouseDown={(e) => e.preventDefault()}
    >
      {items.map((f) => {
        const on = f.kind === 'button' && f.active?.(state, doc) === true;
        const name = featureName(f);
        return (
          <button
            key={f.id}
            className={`sel-btn${on ? ' on' : ''}`}
            title={name}
            aria-label={name}
            {...(f.kind === 'button' && f.active !== undefined ? { 'aria-pressed': on } : {})}
            onClick={() => {
              if (f.kind !== 'button' || f.command === undefined) return;
              f.command(ctx)(view.state, view.dispatch);
              view.focus();
            }}
          >
            {iconFor(f.id) ?? <span className="tool-text">{f.label}</span>}
          </button>
        );
      })}
    </div>
  );
}

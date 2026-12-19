/**
 * Styles manager panel (#89 — wires the `stylesManager` ribbon control,
 * `editorFeatures.ts`). The control's own note is precise about scope:
 * "the whole style tree, editable — not just the five in the dropdown.
 * Styles are parsed and resolved already." `doc.resolve.styles` is that
 * already-parsed tree (`engine.ts`'s `StyleRegistry`); the paragraph-style
 * dropdown only ever offers `COMMON_STYLES` (`commands.ts`) — five names,
 * hardcoded, regardless of what a real document actually defines.
 *
 * Scoped to browse-and-apply, matching #32/U4's own read+insert-only
 * precedent for `ClauseLibraryPanel`: every style the document defines is
 * listed and clickable to apply (via the same `setStyle` command the
 * five-item dropdown already uses), but *editing* a style's own
 * properties (its `pPr`/`rPr`) is a materially different feature — a
 * proper style-definition editor, not a ribbon-control wiring — and stays
 * out of scope here, same reasoning as Clauses' "saving a clause back to
 * the library... stays out of scope" line.
 */

import { useMemo } from 'react';
import type { JSX } from 'react';
import type { EditorView as PMEditorView } from 'prosemirror-view';
import type { Style } from '@agmx/ooxml-model';
import { setStyle, currentStyle } from '../commands.js';
import type { LoadedDocument } from '../engine.js';

export interface StylesManagerPanelProps {
  readonly doc: LoadedDocument;
  readonly view: PMEditorView | null;
  /** Re-render trigger — see `RedlinesPanel`'s identical prop for why. */
  readonly tick: number;
}

const TYPE_LABEL: Record<Style['type'], string> = {
  paragraph: 'Paragraph',
  character: 'Character',
  table: 'Table',
  numbering: 'List',
};

export function StylesManagerPanel({ doc, view, tick }: StylesManagerPanelProps): JSX.Element {
  const styles = useMemo(
    () =>
      Object.values(doc.resolve.styles.styles).sort((a, b) =>
        (a.name ?? a.styleId).localeCompare(b.name ?? b.styleId),
      ),
    [doc],
  );

  const active = useMemo(() => {
    void tick;
    return view === null ? undefined : currentStyle(view.state);
  }, [view, tick]);

  const apply = (styleId: string): void => {
    if (view === null) return;
    setStyle(styleId)(view.state, view.dispatch);
    view.dom.focus({ preventScroll: true });
  };

  if (styles.length === 0) {
    return <p className="panel-empty-note">No styles defined in this document.</p>;
  }

  return (
    <ul className="styles-manager-list">
      {styles.map((style) => (
        <li key={style.styleId}>
          <button
            type="button"
            className={`styles-manager-entry${active === style.styleId ? ' active' : ''}`}
            onClick={() => apply(style.styleId)}
            title={`Apply "${style.name ?? style.styleId}" to the current paragraph`}
          >
            <span className="styles-manager-name">{style.name ?? style.styleId}</span>
            <span className="styles-manager-type">{TYPE_LABEL[style.type]}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

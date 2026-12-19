/**
 * Every control in the editor, one keystroke away.
 *
 * This is what makes a small toolbar honest rather than crippling. The registry
 * declares 109 controls; a bar that shows a dozen of them is only acceptable if
 * the rest are genuinely reachable, and reachable by name rather than by
 * remembering which group somebody filed them under.
 *
 * Two rules it inherits from the toolbar rather than reinventing:
 *
 *   - A control that does nothing must not look like one that works. A `planned`
 *     feature is listed, disabled, and says why — the same honesty the toolbar
 *     enforces (`editorFeatures.ts`), because hiding unbuilt features would make
 *     the palette lie about the size of the surface.
 *   - "Not built yet" and "select some text first" are different problems, and
 *     `explain()` is shared with the toolbar so both surfaces phrase them
 *     identically.
 *
 * **A `select` feature needs a value, so it opens rather than runs.** Choosing
 * "Font family" cannot do anything on its own — the first version of this
 * returned silently for every select-kind control, which is precisely the
 * does-nothing-but-looks-like-it-worked failure the registry exists to prevent.
 * Picking one drills into its options instead.
 */

import type { JSX } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EditorView as PMEditorView } from 'prosemirror-view';
import type { LoadedDocument } from './engine.js';
import { featuresFor, isLive, type Feature, type FeatureContext, type Mode } from './editorFeatures.js';
import { explain, featureName, satisfies } from './featureLogic.js';

type SelectFeature = Extract<Feature, { kind: 'select' }>;

export function CommandPalette({
  open,
  onClose,
  view,
  doc,
  mode,
  ctx,
}: {
  open: boolean;
  onClose: () => void;
  view: PMEditorView | null;
  doc: LoadedDocument;
  mode: Mode;
  /** Everything a command needs to run, assembled once by the editor. */
  ctx: FeatureContext;
}): JSX.Element | null {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  /** Set when a select-kind feature has been chosen and is asking for a value. */
  const [drill, setDrill] = useState<SelectFeature | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  /** Focus goes back where it came from on close, not to the top of the page. */
  const returnTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    returnTo.current = document.activeElement as HTMLElement | null;
    setQuery('');
    setCursor(0);
    setDrill(null);
    // After paint, or the input is not in the document yet.
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  const close = useCallback(() => {
    onClose();
    // Prefer the editor: a command palette that dumps you at the top of the
    // document is worse than one that never opened.
    if (view !== null) view.focus();
    else returnTo.current?.focus();
  }, [onClose, view]);

  const state = view?.state;

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();

    if (drill !== null) {
      const opts = typeof drill.options === 'function' ? drill.options(view!.state, ctx) : drill.options;
      return opts
        .filter((o) => q === '' || o.label.toLowerCase().includes(q))
        .map((o) => ({
          key: `${drill.id}:${o.value}`,
          label: o.label,
          hint: featureName(drill),
          usable: o.disabled !== true,
          run: () => {
            drill.command?.(ctx, o.value)(view!.state, view!.dispatch);
            close();
          },
        }));
    }

    return featuresFor(mode)
      .filter((f) => {
        if (q === '') return true;
        return (
          featureName(f).toLowerCase().includes(q) ||
          f.id.toLowerCase().includes(q) ||
          (typeof f.label === 'string' && f.label.toLowerCase().includes(q))
        );
      })
      .map((f) => {
        const live = isLive(f);
        const ok = live && satisfies(f.requires, state, doc) === true;
        const isSelect = f.kind === 'select';
        return {
          key: f.id,
          label: featureName(f),
          hint: ok ? (isSelect ? 'Choose a value…' : undefined) : explain(f, state, doc),
          usable: ok,
          run: () => {
            if (!ok || view === null) return;
            if (isSelect) {
              // Needs a value — drill in rather than pretend it ran.
              setDrill(f as SelectFeature);
              setQuery('');
              setCursor(0);
              inputRef.current?.focus();
              return;
            }
            f.command?.(ctx)(view.state, view.dispatch);
            close();
          },
        };
      });
  }, [query, drill, mode, state, doc, ctx, view, close]);

  // Keep the highlighted row in range as the list shrinks under a query.
  useEffect(() => {
    setCursor((c) => (c >= rows.length ? Math.max(0, rows.length - 1) : c));
  }, [rows.length]);

  useEffect(() => {
    listRef.current
      ?.querySelector('[data-cursor="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [cursor, rows.length]);

  if (!open) return null;

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      // Stop here rather than letting it reach the editor, where Escape drops
      // an armed format painter — closing a dialog should not disarm a tool.
      e.stopPropagation();
      if (drill !== null) {
        setDrill(null);
        setQuery('');
        setCursor(0);
        return;
      }
      close();
      return;
    }
    if (e.key === 'Backspace' && query === '' && drill !== null) {
      e.preventDefault();
      setDrill(null);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor((c) => (rows.length === 0 ? 0 : (c + 1) % rows.length));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) => (rows.length === 0 ? 0 : (c - 1 + rows.length) % rows.length));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const row = rows[cursor];
      if (row?.usable === true) row.run();
    }
  };

  return (
    <div className="palette-scrim" onMouseDown={close}>
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label={drill === null ? 'Find a command' : featureName(drill)}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="palette-search">
          {drill !== null && (
            <button className="palette-crumb" onClick={() => setDrill(null)}>
              {featureName(drill)} ›
            </button>
          )}
          <input
            ref={inputRef}
            className="palette-input"
            value={query}
            placeholder={drill === null ? 'Find a command…' : 'Choose a value…'}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
            }}
            onKeyDown={onKeyDown}
            aria-label={drill === null ? 'Find a command' : 'Choose a value'}
          />
        </div>

        <div className="palette-rows" ref={listRef} role="listbox">
          {rows.map((row, i) => (
            <button
              key={row.key}
              role="option"
              aria-selected={i === cursor}
              data-cursor={i === cursor ? 'true' : undefined}
              className={`palette-row${i === cursor ? ' cursor' : ''}${row.usable ? '' : ' off'}`}
              disabled={!row.usable}
              // Mouse move rather than enter: entering on scroll steals the
              // highlight from the keyboard mid-navigation.
              onMouseMove={() => setCursor(i)}
              onClick={row.run}
            >
              <span className="palette-label">{row.label}</span>
              {row.hint !== undefined && <span className="palette-hint">{row.hint}</span>}
            </button>
          ))}
          {rows.length === 0 && <div className="palette-empty">Nothing matches “{query}”.</div>}
        </div>

        <div className="palette-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
          <span><kbd>↵</kbd> run</span>
          <span><kbd>esc</kbd> {drill === null ? 'close' : 'back'}</span>
        </div>
      </div>
    </div>
  );
}

/**
 * Playbook Clauses panel (#32/U4, `EDITOR_UX_ANALYSIS.md` §5a).
 *
 * Read and insert only — U4's scope, per the plan this phase followed.
 * Saving a clause back to the library and managing clause variants stay
 * `planned()` ribbon entries (`editorFeatures.ts`'s `saveToLibrary`/
 * `clauseVariants`); both need write access to the backend library, which
 * this phase doesn't touch.
 *
 * This panel is the picker `insertFromLibrary` (`editorFeatures.ts`) was
 * originally imagined as a single stateless ribbon button for. Real data
 * changed that: `Clause.content` is confirmed plain prose text (checked
 * against the entity, its DTOs, and real seed rows before writing this),
 * not the numbered, re-styled fragment `insertFromLibrary`'s own note
 * described — there is no per-clause formatting to carry along, but there
 * is still a *specific clause* to choose, and a bare command has nothing to
 * choose it with. `insertFromLibrary` stays `planned()`; this panel, with
 * one button per real clause, is the real interaction.
 */

import { useMemo, useState } from 'react';
import type { JSX } from 'react';
import type { EditorView as PMEditorView } from 'prosemirror-view';
import type { ClauseLibraryEntry } from '@agmx/embed';
import { insertClauseAtCursor } from '../clauseInsertion.js';

export interface ClauseLibraryPanelProps {
  readonly clauses: readonly ClauseLibraryEntry[];
  readonly view: PMEditorView | null;
}

export function ClauseLibraryPanel({ clauses, view }: ClauseLibraryPanelProps): JSX.Element {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q === '') return clauses;
    return clauses.filter(
      (c) => c.name.toLowerCase().includes(q) || (c.category?.toLowerCase().includes(q) ?? false),
    );
  }, [clauses, query]);

  if (clauses.length === 0) {
    return <p className="panel-empty-note">No approved clauses in the library yet.</p>;
  }

  const insert = (clause: ClauseLibraryEntry): void => {
    if (view === null) return;
    insertClauseAtCursor(clause)(view.state, view.dispatch);
    view.focus();
  };

  return (
    <div className="clause-library-panel">
      <input
        type="search"
        className="clause-library-search"
        placeholder="Search clauses…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="Search clause library"
      />
      <ul className="clause-library-list">
        {filtered.map((c) => (
          <li key={c.id} className="clause-library-entry">
            <button
              type="button"
              className="clause-library-insert"
              onClick={() => insert(c)}
              title={c.content}
            >
              <span className="clause-library-name">{c.name}</span>
              {c.category !== undefined && <span className="clause-library-category">{c.category}</span>}
            </button>
          </li>
        ))}
      </ul>
      {filtered.length === 0 && <p className="panel-empty-note">No clauses match &quot;{query}&quot;.</p>}
    </div>
  );
}

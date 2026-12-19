/**
 * Insert an approved library clause at the cursor (issue #32/U4).
 *
 * `ClauseLibraryEntry.content` is plain prose text — checked against the
 * real `Clause` entity, its DTOs, and real seed data before this was
 * written (see `@agmx/embed`'s `ClauseLibraryEntry` doc comment). So there
 * is nothing to parse: a blank line becomes a paragraph break, the same
 * behaviour any editor already gives plain-text paste, and a clause with no
 * blank lines becomes a single paragraph — the common case for the
 * corpus's own seed rows.
 *
 * Never `dangerouslySetInnerHTML` — inserted as real `paragraph` nodes via
 * a transform, the same AST-first discipline every other insertion command
 * in this package already follows (`tables.ts`'s `insertTable` is the
 * template for the `tr.insert` at a block boundary below).
 */

import type { Command } from 'prosemirror-state';
import type { ClauseLibraryEntry } from '@agmx/embed';

function paragraphsFor(content: string): readonly string[] {
  const lines = content
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return lines.length > 0 ? lines : [content.trim()];
}

export function insertClauseAtCursor(clause: ClauseLibraryEntry): Command {
  return (state, dispatch) => {
    const { schema } = state;
    const paragraph = schema.nodes['paragraph'];
    if (paragraph === undefined) return false;

    const nodes = paragraphsFor(clause.content).map((line) =>
      paragraph.create({ ooxml: { pPr: {} } }, line.length > 0 ? schema.text(line) : undefined),
    );

    if (dispatch) {
      const tr = state.tr;
      const $from = state.selection.$from;
      if ($from.depth >= 1) {
        tr.insert($from.after(1), nodes);
      } else {
        // No block ancestor to insert after (an empty/degenerate doc) - fall
        // back to replacing the selection outright, same fallback
        // `insertTable` uses for the same edge case.
        tr.replaceSelectionWith(nodes[0]!);
        if (nodes.length > 1) tr.insert(tr.selection.to, nodes.slice(1));
      }
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}

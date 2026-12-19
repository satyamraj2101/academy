/**
 * Redlines panel (#92, `EDITOR_UX_ANALYSIS.md` §5a) — the tracked-changes
 * half of the original "Review" panel design. Workflow status/approvers
 * shipped as `ReviewStatusPanel` (#33/U5); this is the sibling half.
 *
 * `@agmx/redline`'s `listRevisions`/`acceptRevisions`/`rejectRevisions` are
 * real, tested, pure functions operating on `BlockNode[]` — already proven
 * in `apps/studio`'s `RevisionsPane.tsx`. What doesn't exist anywhere in
 * `packages/editor/src` today is the round-trip that turns an accept/reject
 * result back into a live ProseMirror transaction: the ribbon's
 * `acceptAll`/`rejectAll` buttons (`editorFeatures.ts`) only ever call an
 * optional `ctx.onAcceptAll`/`ctx.onRejectAll` host callback, which
 * `AgmxEditor.tsx` never supplies, so they've always been silent no-ops
 * whenever this engine renders through the packaged component. This panel
 * owns that round-trip itself instead of waiting on a host wire-up:
 * `pmToAst(invalidateSrc(pristine, view.state.doc))` to read the live
 * document as blocks, `@agmx/redline` to transform them, `astToPm` +
 * `view.dispatch(...replaceWith(0, size, ...))` to apply the result back —
 * the same whole-document-replace pattern `EditorView.tsx`'s own
 * `displayMode` preview effect already uses, just against the live editable
 * view instead of a read-only preview one.
 */

import { useMemo } from 'react';
import type { JSX } from 'react';
import type { EditorView as PMEditorView } from 'prosemirror-view';
import { astToPm, invalidateSrc, pmToAst } from '@agmx/pm-schema';
import {
  acceptRevisions,
  rejectRevisions,
  listRevisions,
  type RevisionKind,
  type RevisionSummary,
} from '@agmx/redline';
import type { BlockNode } from '@agmx/ooxml-model';
import type { LoadedDocument } from '../engine.js';

export interface RedlinesPanelProps {
  readonly doc: LoadedDocument;
  readonly view: PMEditorView | null;
  /** Bumped by `EditorView.tsx` on every doc-changing transaction — the re-render trigger, since the live document lives in `view.state`, not React state. */
  readonly tick: number;
}

/** What the change did, in the words a reviewer would use for it — covers all nine `RevisionKind` values, unlike `apps/studio`'s reference version which only distinguishes four. */
function kindLabel(kind: RevisionKind): string {
  switch (kind) {
    case 'ins':
      return 'added';
    case 'del':
      return 'removed';
    case 'format':
      return 'formatted';
    case 'paragraph-ins':
      return 'split';
    case 'paragraph-del':
      return 'merged';
    case 'row-ins':
      return 'row added';
    case 'row-del':
      return 'row removed';
    case 'cell-ins':
      return 'cell added';
    case 'cell-del':
      return 'cell removed';
  }
}

function isAddition(kind: RevisionKind): boolean {
  return kind === 'ins' || kind === 'paragraph-ins' || kind === 'row-ins' || kind === 'cell-ins';
}

function authorHue(author: string): number {
  let hash = 0;
  for (let i = 0; i < author.length; i++) hash = (hash * 31 + author.charCodeAt(i)) | 0;
  return Math.abs(hash) % 360;
}

export function RedlinesPanel({ doc, view, tick }: RedlinesPanelProps): JSX.Element {
  // `doc.body.children` is the pristine load-time snapshot `invalidateSrc`
  // needs as its "before" — recomputed fresh, matching the pattern
  // `EditorView.tsx`'s own `displayMode` preview effect already uses,
  // rather than reaching into that effect's private closure state.
  const blocks = useMemo((): readonly BlockNode[] => {
    if (view === null) return doc.body.children;
    const pristine = astToPm(doc.body.children);
    void tick; // re-render trigger; the live doc is read from `view` below
    return pmToAst(invalidateSrc(pristine, view.state.doc));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `tick` drives recomputation; `doc`/`view` identity is stable for the component's lifetime
  }, [tick]);

  const revisions = useMemo(() => listRevisions(blocks), [blocks]);

  const apply = (nextBlocks: readonly BlockNode[]): void => {
    if (view === null) return;
    const pmDoc = astToPm(nextBlocks);
    const tr = view.state.tr
      .replaceWith(0, view.state.doc.content.size, pmDoc.content)
      // Resolving a revision must not itself become a new pending one — see
      // the matching comment on `dispatchTransaction` in `EditorView.tsx`.
      .setMeta('skipTracking', true);
    view.dispatch(tr);
  };

  const acceptOne = (revisionId: string): void => apply(acceptRevisions(blocks, { only: new Set([revisionId]) }));
  const rejectOne = (revisionId: string): void => apply(rejectRevisions(blocks, { only: new Set([revisionId]) }));
  const acceptAll = (): void => apply(acceptRevisions(blocks));
  const rejectAll = (): void => apply(rejectRevisions(blocks));

  if (revisions.length === 0) {
    return <p className="panel-empty-note">No tracked changes in this document.</p>;
  }

  const added = revisions.filter((r) => isAddition(r.kind)).length;
  const removed = revisions.length - added;

  return (
    <div className="redlines-panel">
      <div className="redlines-summary">
        <span className="redlines-count">
          {added > 0 && <span className="redlines-chip redlines-chip-ins">{added} added</span>}
          {removed > 0 && <span className="redlines-chip redlines-chip-del">{removed} removed</span>}
        </span>
        <div className="redlines-bulk-actions">
          <button type="button" onClick={acceptAll}>
            Accept all
          </button>
          <button type="button" onClick={rejectAll}>
            Reject all
          </button>
        </div>
      </div>
      <ol className="redlines-list">
        {revisions.map((r: RevisionSummary) => (
          <li key={`${r.kind}-${r.revisionId}`} className="redlines-entry">
            <div className="redlines-entry-head">
              <span
                className="redlines-author-dot"
                style={{ background: `hsl(${authorHue(r.author)}, 65%, 45%)` }}
                aria-hidden="true"
              />
              <span className="redlines-author">{r.author}</span>
              <span className={`redlines-tag ${isAddition(r.kind) ? 'redlines-tag-ins' : 'redlines-tag-del'}`}>
                {kindLabel(r.kind)}
              </span>
              {r.date !== undefined && <span className="redlines-date">{new Date(r.date).toLocaleDateString()}</span>}
            </div>
            <p className={`redlines-text ${isAddition(r.kind) ? 'redlines-text-ins' : 'redlines-text-del'}`}>
              {r.text === '' ? '(no text)' : r.text}
            </p>
            <div className="redlines-entry-actions">
              <button type="button" onClick={() => acceptOne(r.revisionId)}>
                Accept
              </button>
              <button type="button" onClick={() => rejectOne(r.revisionId)}>
                Reject
              </button>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

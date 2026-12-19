/**
 * Changes Summary panel (#89 — wires the `changesSummary` ribbon control,
 * `editorFeatures.ts`). Aggregate counterpart to `RedlinesPanel` (#92):
 * that panel lists every revision one at a time with accept/reject
 * actions; this one answers "what actually changed" at a glance — counts
 * by author, by kind and by clause — before reading 200 revisions one by
 * one, per the control's own note.
 *
 * `listRevisions` (`@agmx/redline`) is the same real, already-proven data
 * source `RedlinesPanel`/`filterAuthor` use — nothing new to compute, only
 * to aggregate. "By clause" reuses `doc.listLabels` (the same map
 * `NavigatorPanel` reads) to resolve a revision's `blockId` to a real
 * clause number; a revision whose block isn't a numbered clause (e.g. a
 * table cell or an unnumbered paragraph) falls back to its own block id
 * rather than being silently dropped from the count.
 */

import { useMemo } from 'react';
import type { JSX } from 'react';
import { listRevisions, type RevisionKind } from '@agmx/redline';
import type { LoadedDocument } from '../engine.js';

export interface ChangesSummaryPanelProps {
  readonly doc: LoadedDocument;
}

function kindLabel(kind: RevisionKind): string {
  switch (kind) {
    case 'ins':
      return 'Added';
    case 'del':
      return 'Removed';
    case 'format':
      return 'Formatted';
    case 'paragraph-ins':
      return 'Paragraph split';
    case 'paragraph-del':
      return 'Paragraph merged';
    case 'row-ins':
      return 'Row added';
    case 'row-del':
      return 'Row removed';
    case 'cell-ins':
      return 'Cell added';
    case 'cell-del':
      return 'Cell removed';
  }
}

interface CountRow {
  readonly label: string;
  readonly count: number;
}

function toSortedRows(counts: Map<string, number>): CountRow[] {
  return Array.from(counts.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export function ChangesSummaryPanel({ doc }: ChangesSummaryPanelProps): JSX.Element {
  const { byAuthor, byKind, byClause, total } = useMemo(() => {
    const revisions = listRevisions(doc.body.children);
    const byAuthor = new Map<string, number>();
    const byKind = new Map<string, number>();
    const byClause = new Map<string, number>();

    for (const r of revisions) {
      byAuthor.set(r.author, (byAuthor.get(r.author) ?? 0) + 1);
      const kind = kindLabel(r.kind);
      byKind.set(kind, (byKind.get(kind) ?? 0) + 1);
      const clauseLabel = (r.blockId !== undefined ? doc.listLabels.get(r.blockId)?.text : undefined) ?? r.blockId ?? 'Unlabeled';
      byClause.set(clauseLabel, (byClause.get(clauseLabel) ?? 0) + 1);
    }

    return {
      byAuthor: toSortedRows(byAuthor),
      byKind: toSortedRows(byKind),
      byClause: toSortedRows(byClause),
      total: revisions.length,
    };
  }, [doc]);

  if (total === 0) {
    return <p className="panel-empty-note">No tracked changes in this document.</p>;
  }

  return (
    <div className="changes-summary-panel">
      <p className="changes-summary-total">{total} tracked change{total === 1 ? '' : 's'}</p>
      <div className="changes-summary-group">
        <h4 className="changes-summary-heading">By author</h4>
        <ul className="changes-summary-list">
          {byAuthor.map((row) => (
            <li key={row.label} className="changes-summary-row">
              <span>{row.label}</span>
              <span className="changes-summary-count">{row.count}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="changes-summary-group">
        <h4 className="changes-summary-heading">By kind</h4>
        <ul className="changes-summary-list">
          {byKind.map((row) => (
            <li key={row.label} className="changes-summary-row">
              <span>{row.label}</span>
              <span className="changes-summary-count">{row.count}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="changes-summary-group">
        <h4 className="changes-summary-heading">By clause</h4>
        <ul className="changes-summary-list">
          {byClause.map((row) => (
            <li key={row.label} className="changes-summary-row">
              <span>{row.label}</span>
              <span className="changes-summary-count">{row.count}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

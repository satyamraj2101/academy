/**
 * History panel — version timeline (#91, `EDITOR_UX_ANALYSIS.md`'s original
 * 9-panel design, never built in U1-U6).
 *
 * Pure rendering, same "declare, don't decide" split `ReviewStatusPanel`
 * already keeps: versioning itself (numbering, snapshotting, what counts as
 * a new version) is entirely the platform's (`DESIGN.md` §1); this only
 * lists the facts `HostContext.history` already states.
 *
 * Deliberately read-only with no compare action, unlike the issue's own
 * "click-to-view or click-to-compare" framing that suggested reusing
 * `compareVersions` (the same mechanism `RedlinesPanel`'s accept/reject
 * round-trip and `apps/studio`'s `compareWith` both already prove out).
 * Checked what a compare-against-a-specific-past-version would need before
 * leaving it out: `ContractVersion`/`TemplateVersion.snapshotData` holds
 * metadata (title, status, `change_summary`, ...), not a distinct document
 * reference — `document_id` only ever appears in the one
 * `generateFromTemplate` snapshot, and nothing in `contract.service.ts`
 * writes a new document per edit at all (`contract.documentId` is set once,
 * at generation, and never reassigned). A "compare against version N" button
 * would either silently work for a handful of versions and do nothing for
 * the rest, or need new per-version document persistence — real, valuable,
 * out-of-scope backend work, not something to fake here with a button that
 * doesn't do anything for most of the list it's sitting next to.
 */

import type { JSX } from 'react';
import type { HistoryInfo, HistoryVersion } from '@agmx/embed';

export interface HistoryPanelProps {
  readonly history: HistoryInfo | undefined;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function HistoryPanel({ history }: HistoryPanelProps): JSX.Element {
  if (history === undefined || history.versions.length === 0) {
    return <p className="panel-empty-note">No saved versions yet.</p>;
  }

  // Newest first — `HostContext` doesn't promise an order, and the host's
  // own `versionNumber DESC` query convention (`ContractService.getVersions`)
  // isn't a contract this panel can rely on.
  const versions = [...history.versions].sort((a, b) => b.number - a.number);

  return (
    <ol className="history-panel-list">
      {versions.map((v: HistoryVersion) => (
        <li key={v.id} className={`history-entry${v.isCurrent ? ' history-entry-current' : ''}`}>
          <div className="history-entry-head">
            <span className="history-entry-number">v{v.number}</span>
            {v.isCurrent && <span className="history-entry-badge">Current</span>}
            <span className="history-entry-date">{formatDate(v.date)}</span>
          </div>
          {v.author !== undefined && (
            <span className="history-entry-author" title={v.author}>
              {v.author}
            </span>
          )}
          {v.description !== undefined && <p className="history-entry-description">{v.description}</p>}
        </li>
      ))}
    </ol>
  );
}

/**
 * Metadata panel (#30/U2, `EDITOR_UX_ANALYSIS.md` §5a).
 *
 * `doc.report` (`ImportReport`) already exists and is already surfaced in
 * the topbar's disclosure — this panel is the same data in the outline
 * dock rather than a second source of truth. Host-supplied fields are
 * deliberately not added here yet: nothing in `HostContext` carries them
 * today, and inventing a shape with no real consumer is exactly what
 * `theme`/`locale`/`clauseLibrary` already warn against doing.
 */

import type { JSX } from 'react';
import type { ImportReport } from '../engine.js';

export interface MetadataPanelProps {
  readonly report: ImportReport;
}

export function MetadataPanel({ report }: MetadataPanelProps): JSX.Element {
  return (
    <dl className="metadata-panel">
      <div className="metadata-row">
        <dt>File</dt>
        <dd title={report.fileName}>{report.fileName}</dd>
      </div>
      <div className="metadata-row">
        <dt>Size</dt>
        <dd>{(report.byteLength / 1024).toFixed(1)} KB</dd>
      </div>
      <div className="metadata-row">
        <dt>Paragraphs</dt>
        <dd>{report.nodeCount.toLocaleString()}</dd>
      </div>
      <div className="metadata-row">
        <dt>Numbered</dt>
        <dd>{report.numberedParagraphs.toLocaleString()}</dd>
      </div>
      <div className="metadata-row">
        <dt>Styles</dt>
        <dd>{report.styleCount.toLocaleString()}</dd>
      </div>
      <div className="metadata-row">
        <dt>Media</dt>
        <dd>{report.mediaCount.toLocaleString()}</dd>
      </div>
      <div className="metadata-row">
        <dt>Headers / footers</dt>
        <dd>{report.headerFooterCount.toLocaleString()}</dd>
      </div>
      {report.warnings.length > 0 && (
        <div className="metadata-row metadata-warnings">
          <dt>Warnings</dt>
          <dd>{report.warnings.length}</dd>
        </div>
      )}
    </dl>
  );
}

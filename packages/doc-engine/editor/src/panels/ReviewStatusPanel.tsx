/**
 * Review panel — workflow status + approvers (#33/U5, `EDITOR_UX_ANALYSIS.md`
 * §5a).
 *
 * Pure rendering, zero engine logic — `DESIGN.md` §1's ownership table puts
 * workflow and users/roles/permissions entirely on the platform side; there
 * is nothing here for the engine to compute or decide. Approve/reject are
 * host callbacks (`onApprove`/`onDecline`), not engine commands: this panel
 * calls out to whatever the host actually wired up and renders nothing for
 * a step if it didn't. No approve/reject wiring exists anywhere yet outside
 * this panel (checked before writing this) — that connection is real,
 * unbuilt platform work, not something to fake here for a demo.
 */

import type { JSX } from 'react';
import type { Approver, ReviewInfo } from '@agmx/embed';

export interface ReviewStatusPanelProps {
  readonly review: ReviewInfo | undefined;
  readonly onApprove?: ((approverId: string) => void) | undefined;
  readonly onDecline?: ((approverId: string) => void) | undefined;
}

const WORKFLOW_STATUS_LABEL: Record<NonNullable<ReviewInfo['workflow']>['status'], string> = {
  pending: 'Pending',
  running: 'Running',
  paused: 'Paused',
  waiting_approval: 'Waiting on approval',
  waiting_external: 'Waiting on an external step',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
  timed_out: 'Timed out',
};

const APPROVER_STATUS_LABEL: Record<Approver['status'], string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  escalated: 'Escalated',
  withdrawn: 'Withdrawn',
};

export function ReviewStatusPanel({ review, onApprove, onDecline }: ReviewStatusPanelProps): JSX.Element {
  if (review === undefined || (review.workflow === undefined && (review.approvers?.length ?? 0) === 0)) {
    return <p className="panel-empty-note">No workflow started for this contract yet.</p>;
  }

  return (
    <div className="review-status-panel">
      {review.workflow !== undefined && (
        <div className="review-workflow-status">
          <span className={`review-workflow-badge review-workflow-${review.workflow.status}`}>
            {WORKFLOW_STATUS_LABEL[review.workflow.status]}
          </span>
          <div className="review-workflow-progress-track">
            <div
              className="review-workflow-progress-fill"
              style={{ width: `${Math.min(100, Math.max(0, review.workflow.progress))}%` }}
            />
          </div>
        </div>
      )}
      {review.approvers !== undefined && review.approvers.length > 0 && (
        <ol className="review-approvers-list">
          {review.approvers.map((approver) => (
            <li key={approver.id} className="review-approver-entry">
              <span className={`review-approver-status review-approver-${approver.status}`}>
                {APPROVER_STATUS_LABEL[approver.status]}
              </span>
              <span className="review-approver-id" title={approver.id}>
                Step {approver.stepNumber} · {approver.id}
              </span>
              {approver.comments !== undefined && (
                <p className="review-approver-comments">{approver.comments}</p>
              )}
              {approver.status === 'pending' && (onApprove !== undefined || onDecline !== undefined) && (
                <div className="review-approver-actions">
                  {onApprove !== undefined && (
                    <button type="button" onClick={() => onApprove(approver.id)}>
                      Approve
                    </button>
                  )}
                  {onDecline !== undefined && (
                    <button type="button" onClick={() => onDecline(approver.id)}>
                      Decline
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

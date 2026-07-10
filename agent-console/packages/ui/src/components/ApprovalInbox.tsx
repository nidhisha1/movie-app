import { useState } from 'react';
import { useApprovals } from '../context';
import type { ApprovalEntry } from '../state';
import { RiskBadge } from './RiskBadge';

function ApprovalCard({ entry }: { entry: ApprovalEntry }) {
  const { approve, reject } = useApprovals();
  const [reason, setReason] = useState('');
  const { request } = entry;

  return (
    <article className="acx-approval-card" data-risk={request.risk} aria-label={request.action}>
      <header>
        <strong>{request.action}</strong>
        <RiskBadge risk={request.risk} />
      </header>
      <p className="acx-approval-desc">{request.description}</p>
      {request.payload !== undefined && (
        <pre className="acx-json">{JSON.stringify(request.payload, null, 2)}</pre>
      )}
      <div className="acx-approval-actions">
        <input
          className="acx-reason"
          placeholder="Reason (recorded in the audit trail)"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          aria-label={`Reason for ${request.action}`}
        />
        <button
          type="button"
          className="acx-btn acx-btn-approve"
          onClick={() => approve(request.id, { reason: reason || undefined })}
        >
          Approve
        </button>
        <button
          type="button"
          className="acx-btn acx-btn-reject"
          onClick={() => reject(request.id, { reason: reason || undefined })}
        >
          Reject
        </button>
      </div>
    </article>
  );
}

export function ApprovalInbox({ showResolved = true }: { showResolved?: boolean }) {
  const { pending, resolved } = useApprovals();

  return (
    <section className="acx acx-panel" aria-label="Approval inbox">
      <h2>Approvals {pending.length > 0 && `(${pending.length} pending)`}</h2>
      {pending.length === 0 ? (
        <p className="acx-empty">Nothing waiting for you.</p>
      ) : (
        <div className="acx-approval-list">
          {pending.map((entry) => (
            <ApprovalCard key={entry.request.id} entry={entry} />
          ))}
        </div>
      )}
      {showResolved && resolved.length > 0 && (
        <div className="acx-approval-resolved">
          <ul>
            {resolved.map((entry) => (
              <li key={entry.request.id}>
                {entry.state === 'approved' ? '✅' : '⛔'} {entry.request.action}
                <span className="acx-muted">
                  {' '}
                  — {entry.state} by {entry.resolution?.decidedBy}
                  {entry.resolution?.reason ? ` (“${entry.resolution.reason}”)` : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

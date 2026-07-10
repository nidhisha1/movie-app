import type { ReactNode } from 'react';
import { useAgentConsole } from '../context';

export interface PolicyGateProps {
  approvalId: string;
  children: ReactNode;
  /** Shown while the approval is pending (or unknown). */
  pendingFallback?: ReactNode;
  /** Shown when the approval was rejected. */
  rejectedFallback?: ReactNode;
}

/**
 * Declarative gate: renders its children only once the referenced approval
 * has been granted. Useful for gating result panels, downstream forms, or
 * "execute" buttons behind a human decision.
 */
export function PolicyGate({ approvalId, children, pendingFallback, rejectedFallback }: PolicyGateProps) {
  const { state } = useAgentConsole();
  const entry = state.approvals[approvalId];

  if (entry?.state === 'approved') return <>{children}</>;
  if (entry?.state === 'rejected') {
    return <>{rejectedFallback ?? <div className="acx acx-gate-blocked">Blocked: approval was rejected.</div>}</>;
  }
  return <>{pendingFallback ?? <div className="acx acx-gate-blocked">Waiting for approval…</div>}</>;
}

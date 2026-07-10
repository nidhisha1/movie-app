import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import {
  AgentConsoleProvider,
  AgentTimeline,
  ApprovalInbox,
  AuditTrail,
  PolicyGate,
  useAgentConsole,
  type AgentEvent,
  type ApprovalResolution,
} from '../src';
import { approvalResolvedEvent, runCompletedEvent, scriptedRunUntilApproval } from './fixtures';

function EventFeeder({ events }: { events: AgentEvent[] }) {
  const { dispatchEvent } = useAgentConsole();
  useEffect(() => {
    events.forEach(dispatchEvent);
  }, [events, dispatchEvent]);
  return null;
}

function renderConsole(events: AgentEvent[], onDecision?: (r: ApprovalResolution) => void) {
  return render(
    <AgentConsoleProvider reviewer="j.doe" onDecision={onDecision}>
      <EventFeeder events={events} />
      <AgentTimeline />
      <ApprovalInbox />
      <AuditTrail />
      <PolicyGate approvalId="approval-1">
        <p>Rebook executed panel</p>
      </PolicyGate>
    </AgentConsoleProvider>,
  );
}

describe('Agent Console components', () => {
  it('renders the streamed run and surfaces the pending approval', () => {
    renderConsole(scriptedRunUntilApproval());

    expect(screen.getByText('Trade Desk Copilot')).toBeInTheDocument();
    expect(screen.getByText('Awaiting approval')).toBeInTheDocument();
    expect(screen.getByText('fetch_trade_exceptions')).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Cancel & rebook order ORD-77' })).toBeInTheDocument();
    expect(screen.getByText('Waiting for approval…')).toBeInTheDocument();
  });

  it('approving from the inbox notifies the runtime, unlocks the PolicyGate, and audits the decision', async () => {
    const user = userEvent.setup();
    const onDecision = vi.fn();
    renderConsole(scriptedRunUntilApproval(), onDecision);

    await user.type(
      screen.getByLabelText('Reason for Cancel & rebook order ORD-77'),
      'Verified with the desk',
    );
    await user.click(screen.getByRole('button', { name: 'Approve' }));

    expect(onDecision).toHaveBeenCalledWith(
      expect.objectContaining({
        approvalId: 'approval-1',
        decision: 'approved',
        decidedBy: 'j.doe',
        reason: 'Verified with the desk',
      }),
    );
    expect(screen.getByText('Rebook executed panel')).toBeInTheDocument();
    expect(screen.getByText('Nothing waiting for you.')).toBeInTheDocument();
    expect(screen.getByText('human:j.doe')).toBeInTheDocument();
  });

  it('rejecting keeps the gate closed and shows the rejected fallback', async () => {
    const user = userEvent.setup();
    renderConsole(scriptedRunUntilApproval());

    await user.click(screen.getByRole('button', { name: 'Reject' }));

    expect(screen.getByText('Blocked: approval was rejected.')).toBeInTheDocument();
    expect(screen.queryByText('Rebook executed panel')).not.toBeInTheDocument();
  });

  it('filters the audit trail to human decisions', async () => {
    const user = userEvent.setup();
    renderConsole(scriptedRunUntilApproval());
    await user.click(screen.getByRole('button', { name: 'Approve' }));

    await user.selectOptions(screen.getByLabelText('Filter by actor'), 'human');

    const rows = screen.getAllByRole('row');
    // Header row + exactly one human decision.
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveTextContent('Approved: Cancel & rebook order ORD-77');
  });

  it('shows the completed state when the run finishes', () => {
    renderConsole([
      ...scriptedRunUntilApproval(),
      approvalResolvedEvent('approved'),
      runCompletedEvent(),
    ]);

    expect(screen.getByText('Completed')).toBeInTheDocument();
    expect(screen.getByText('Resolved 2 of 2 exceptions')).toBeInTheDocument();
  });
});

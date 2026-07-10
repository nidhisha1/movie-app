import type { AgentEvent } from '../src/protocol';

let tick = 0;
export function at(): string {
  tick += 1;
  return new Date(Date.UTC(2026, 6, 10, 9, 0, tick)).toISOString();
}

export const RUN_ID = 'run-1';

/** A scripted "trade exception triage" run up to the blocking approval. */
export function scriptedRunUntilApproval(): AgentEvent[] {
  return [
    {
      type: 'run.started',
      runId: RUN_ID,
      agent: { name: 'Trade Desk Copilot', version: '0.1.0' },
      goal: 'Triage overnight trade exceptions',
      at: at(),
    },
    { type: 'step.started', runId: RUN_ID, stepId: 'step-1', title: 'Collect exceptions', at: at() },
    {
      type: 'tool.requested',
      runId: RUN_ID,
      stepId: 'step-1',
      call: {
        id: 'tool-1',
        tool: 'fetch_trade_exceptions',
        description: 'Pull unresolved exceptions from the overnight batch',
        input: { desk: 'rates', date: '2026-07-09' },
        risk: 'low',
      },
      at: at(),
    },
    {
      type: 'tool.completed',
      runId: RUN_ID,
      toolCallId: 'tool-1',
      output: { count: 2, exceptions: ['EX-1', 'EX-2'] },
      at: at(),
    },
    { type: 'step.completed', runId: RUN_ID, stepId: 'step-1', at: at() },
    {
      type: 'tool.requested',
      runId: RUN_ID,
      call: {
        id: 'tool-2',
        tool: 'reconcile_position',
        description: 'Recompute position for EX-1 against custodian records',
        input: { exception: 'EX-1' },
        risk: 'medium',
      },
      at: at(),
    },
    { type: 'tool.completed', runId: RUN_ID, toolCallId: 'tool-2', output: { matched: true }, at: at() },
    {
      type: 'tool.requested',
      runId: RUN_ID,
      call: {
        id: 'tool-3',
        tool: 'cancel_and_rebook_order',
        description: 'Cancel order ORD-77 and rebook with corrected quantity',
        input: { order: 'ORD-77', quantity: 500 },
        risk: 'high',
      },
      at: at(),
    },
    {
      type: 'approval.requested',
      runId: RUN_ID,
      request: {
        id: 'approval-1',
        runId: RUN_ID,
        toolCallId: 'tool-3',
        action: 'Cancel & rebook order ORD-77',
        description: 'Rebooks 500 units at the corrected price; irreversible on the venue.',
        risk: 'high',
        payload: { order: 'ORD-77', quantity: 500 },
        requestedAt: at(),
      },
      at: at(),
    },
  ];
}

export function approvalResolvedEvent(decision: 'approved' | 'rejected'): AgentEvent {
  return {
    type: 'approval.resolved',
    runId: RUN_ID,
    resolution: {
      approvalId: 'approval-1',
      runId: RUN_ID,
      decision,
      decidedBy: 'j.doe',
      reason: decision === 'approved' ? 'Verified with the desk' : 'Escalate to ops',
      resolvedAt: at(),
    },
    at: at(),
  };
}

export function runCompletedEvent(): AgentEvent {
  return {
    type: 'run.completed',
    runId: RUN_ID,
    status: 'completed',
    summary: 'Resolved 2 of 2 exceptions',
    at: at(),
  };
}

import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '../src/protocol';
import {
  consoleReducer,
  initialConsoleState,
  selectLatestRun,
  selectPendingApprovals,
  selectResolvedApprovals,
  type ConsoleState,
} from '../src/state';
import { auditToCsv } from '../src/audit';
import {
  approvalResolvedEvent,
  runCompletedEvent,
  RUN_ID,
  scriptedRunUntilApproval,
} from './fixtures';

function reduceAll(events: AgentEvent[], from: ConsoleState = initialConsoleState): ConsoleState {
  return events.reduce(consoleReducer, from);
}

describe('consoleReducer', () => {
  it('builds a run with steps, tool calls, and a timeline from the event stream', () => {
    const state = reduceAll(scriptedRunUntilApproval());
    const run = selectLatestRun(state);

    expect(run?.agent.name).toBe('Trade Desk Copilot');
    expect(run?.goal).toBe('Triage overnight trade exceptions');
    expect(Object.keys(run?.steps ?? {})).toEqual(['step-1']);
    expect(run?.steps['step-1']?.status).toBe('completed');
    expect(run?.toolCalls['tool-1']?.status).toBe('succeeded');
    expect(run?.toolCalls['tool-2']?.status).toBe('succeeded');
    expect(run?.timeline.map((item) => item.kind)).toEqual([
      'lifecycle',
      'step',
      'tool',
      'tool',
      'tool',
      'approval',
    ]);
  });

  it('holds high-risk tool calls in pending_approval and flips the run to awaiting_approval', () => {
    const state = reduceAll(scriptedRunUntilApproval());
    const run = selectLatestRun(state);

    expect(run?.status).toBe('awaiting_approval');
    expect(run?.toolCalls['tool-3']?.status).toBe('pending_approval');
    expect(selectPendingApprovals(state)).toHaveLength(1);
    expect(selectPendingApprovals(state)[0]?.request.action).toBe('Cancel & rebook order ORD-77');
  });

  it('resumes the run and releases the gated tool call on approval', () => {
    const state = reduceAll([...scriptedRunUntilApproval(), approvalResolvedEvent('approved')]);
    const run = selectLatestRun(state);

    expect(run?.status).toBe('running');
    expect(run?.toolCalls['tool-3']?.status).toBe('running');
    expect(selectPendingApprovals(state)).toHaveLength(0);
    expect(selectResolvedApprovals(state)[0]?.state).toBe('approved');
  });

  it('skips the gated tool call on rejection and records the human actor in the audit trail', () => {
    const state = reduceAll([...scriptedRunUntilApproval(), approvalResolvedEvent('rejected')]);
    const run = selectLatestRun(state);

    expect(run?.toolCalls['tool-3']?.status).toBe('skipped');
    const decision = state.audit.find((entry) => entry.actor === 'human:j.doe');
    expect(decision?.summary).toContain('Rejected: Cancel & rebook order ORD-77');
    expect(decision?.summary).toContain('Escalate to ops');
    expect(decision?.risk).toBe('high');
  });

  it('completes the run with a summary', () => {
    const state = reduceAll([
      ...scriptedRunUntilApproval(),
      approvalResolvedEvent('approved'),
      runCompletedEvent(),
    ]);
    const run = selectLatestRun(state);

    expect(run?.status).toBe('completed');
    expect(run?.summary).toBe('Resolved 2 of 2 exceptions');
    expect(run?.timeline.at(-1)).toMatchObject({ kind: 'lifecycle', label: 'Resolved 2 of 2 exceptions' });
  });

  it('ignores events for unknown runs and unknown approvals instead of crashing', () => {
    const orphanEvents: AgentEvent[] = [
      { type: 'step.started', runId: 'ghost', stepId: 's', title: 'x', at: new Date().toISOString() },
      { type: 'tool.completed', runId: RUN_ID, toolCallId: 'nope', at: new Date().toISOString() },
      {
        type: 'approval.resolved',
        runId: RUN_ID,
        resolution: {
          approvalId: 'nope',
          runId: RUN_ID,
          decision: 'approved',
          decidedBy: 'x',
          resolvedAt: new Date().toISOString(),
        },
        at: new Date().toISOString(),
      },
    ];
    const base = reduceAll(scriptedRunUntilApproval());
    const state = reduceAll(orphanEvents, base);

    expect(state.runs.ghost).toBeUndefined();
    expect(selectPendingApprovals(state)).toHaveLength(1);
  });

  it('records every event in an exportable audit trail', () => {
    const state = reduceAll([...scriptedRunUntilApproval(), approvalResolvedEvent('approved')]);
    const csv = auditToCsv(state.audit);
    const lines = csv.split('\n');

    expect(lines[0]).toBe('id,at,runId,kind,actor,risk,summary');
    expect(lines).toHaveLength(state.audit.length + 1);
    expect(csv).toContain('Approved: Cancel & rebook order ORD-77 — Verified with the desk');
  });

  it('quotes CSV cells containing commas or quotes', () => {
    const csv = auditToCsv([
      {
        id: 'audit-1',
        at: '2026-07-10T09:00:00.000Z',
        runId: 'run-1',
        kind: 'message',
        actor: 'agent:x',
        summary: 'Said "hello", twice',
      },
    ]);
    expect(csv.split('\n')[1]).toContain('"Said ""hello"", twice"');
  });
});

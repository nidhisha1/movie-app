import type {
  AgentEvent,
  AgentEventType,
  AgentIdentity,
  ApprovalRequest,
  ApprovalResolution,
  RiskTier,
  RunStatus,
  ToolCallRequest,
  ToolCallStatus,
} from './protocol';

export interface ToolCallState extends ToolCallRequest {
  status: ToolCallStatus;
  stepId?: string;
  output?: unknown;
  error?: string;
  requestedAt: string;
  completedAt?: string;
}

export interface StepState {
  id: string;
  title: string;
  detail?: string;
  status: 'running' | 'completed';
  startedAt: string;
  completedAt?: string;
}

export type TimelineItem =
  | { kind: 'lifecycle'; id: string; at: string; label: string }
  | { kind: 'step'; id: string; at: string; stepId: string }
  | { kind: 'message'; id: string; at: string; role: 'agent' | 'system'; text: string }
  | { kind: 'tool'; id: string; at: string; toolCallId: string }
  | { kind: 'approval'; id: string; at: string; approvalId: string };

export interface RunState {
  id: string;
  agent: AgentIdentity;
  goal: string;
  status: RunStatus;
  startedAt: string;
  endedAt?: string;
  summary?: string;
  steps: Record<string, StepState>;
  toolCalls: Record<string, ToolCallState>;
  timeline: TimelineItem[];
}

export type ApprovalState = 'pending' | 'approved' | 'rejected';

export interface ApprovalEntry {
  request: ApprovalRequest;
  state: ApprovalState;
  resolution?: ApprovalResolution;
}

export interface AuditEntry {
  id: string;
  at: string;
  runId: string;
  kind: AgentEventType;
  /** "agent:<name>" for machine actions, "human:<user>" for decisions. */
  actor: string;
  risk?: RiskTier;
  summary: string;
  data?: unknown;
}

export interface ConsoleState {
  runs: Record<string, RunState>;
  runOrder: string[];
  approvals: Record<string, ApprovalEntry>;
  approvalOrder: string[];
  audit: AuditEntry[];
}

export const initialConsoleState: ConsoleState = {
  runs: {},
  runOrder: [],
  approvals: {},
  approvalOrder: [],
  audit: [],
};

function agentActor(state: ConsoleState, runId: string): string {
  const run = state.runs[runId];
  return run ? `agent:${run.agent.name}` : 'agent:unknown';
}

function withRun(
  state: ConsoleState,
  runId: string,
  update: (run: RunState) => RunState,
): ConsoleState {
  const run = state.runs[runId];
  if (!run) return state;
  return { ...state, runs: { ...state.runs, [runId]: update(run) } };
}

function appendAudit(state: ConsoleState, entry: Omit<AuditEntry, 'id'>): ConsoleState {
  return {
    ...state,
    audit: [...state.audit, { ...entry, id: `audit-${state.audit.length + 1}` }],
  };
}

export function consoleReducer(state: ConsoleState, event: AgentEvent): ConsoleState {
  switch (event.type) {
    case 'run.started': {
      const run: RunState = {
        id: event.runId,
        agent: event.agent,
        goal: event.goal,
        status: 'running',
        startedAt: event.at,
        steps: {},
        toolCalls: {},
        timeline: [
          { kind: 'lifecycle', id: `${event.runId}-started`, at: event.at, label: `Run started — ${event.goal}` },
        ],
      };
      const next: ConsoleState = {
        ...state,
        runs: { ...state.runs, [event.runId]: run },
        runOrder: [...state.runOrder, event.runId],
      };
      return appendAudit(next, {
        at: event.at,
        runId: event.runId,
        kind: event.type,
        actor: `agent:${event.agent.name}`,
        summary: `Run started: ${event.goal}`,
      });
    }

    case 'step.started': {
      const next = withRun(state, event.runId, (run) => ({
        ...run,
        steps: {
          ...run.steps,
          [event.stepId]: {
            id: event.stepId,
            title: event.title,
            detail: event.detail,
            status: 'running',
            startedAt: event.at,
          },
        },
        timeline: [
          ...run.timeline,
          { kind: 'step', id: `${event.stepId}-started`, at: event.at, stepId: event.stepId },
        ],
      }));
      return appendAudit(next, {
        at: event.at,
        runId: event.runId,
        kind: event.type,
        actor: agentActor(next, event.runId),
        summary: `Step started: ${event.title}`,
      });
    }

    case 'step.completed':
      return withRun(state, event.runId, (run) => {
        const step = run.steps[event.stepId];
        if (!step) return run;
        return {
          ...run,
          steps: {
            ...run.steps,
            [event.stepId]: { ...step, status: 'completed', completedAt: event.at },
          },
        };
      });

    case 'message':
      return withRun(state, event.runId, (run) => ({
        ...run,
        timeline: [
          ...run.timeline,
          {
            kind: 'message',
            id: `msg-${run.timeline.length + 1}`,
            at: event.at,
            role: event.role,
            text: event.text,
          },
        ],
      }));

    case 'tool.requested': {
      const status: ToolCallStatus = event.call.risk === 'high' ? 'pending_approval' : 'running';
      const next = withRun(state, event.runId, (run) => ({
        ...run,
        toolCalls: {
          ...run.toolCalls,
          [event.call.id]: {
            ...event.call,
            status,
            stepId: event.stepId,
            requestedAt: event.at,
          },
        },
        timeline: [
          ...run.timeline,
          { kind: 'tool', id: `${event.call.id}-requested`, at: event.at, toolCallId: event.call.id },
        ],
      }));
      return appendAudit(next, {
        at: event.at,
        runId: event.runId,
        kind: event.type,
        actor: agentActor(next, event.runId),
        risk: event.call.risk,
        summary: `Tool requested: ${event.call.tool}`,
        data: event.call.input,
      });
    }

    case 'tool.completed': {
      const next = withRun(state, event.runId, (run) => {
        const call = run.toolCalls[event.toolCallId];
        if (!call) return run;
        return {
          ...run,
          toolCalls: {
            ...run.toolCalls,
            [event.toolCallId]: {
              ...call,
              status: event.error ? 'failed' : 'succeeded',
              output: event.output,
              error: event.error,
              completedAt: event.at,
            },
          },
        };
      });
      const call = next.runs[event.runId]?.toolCalls[event.toolCallId];
      return appendAudit(next, {
        at: event.at,
        runId: event.runId,
        kind: event.type,
        actor: agentActor(next, event.runId),
        risk: call?.risk,
        summary: event.error
          ? `Tool failed: ${call?.tool ?? event.toolCallId} — ${event.error}`
          : `Tool completed: ${call?.tool ?? event.toolCallId}`,
        data: event.output,
      });
    }

    case 'approval.requested': {
      let next = withRun(state, event.runId, (run) => ({
        ...run,
        status: 'awaiting_approval',
        timeline: [
          ...run.timeline,
          {
            kind: 'approval',
            id: `${event.request.id}-requested`,
            at: event.at,
            approvalId: event.request.id,
          },
        ],
      }));
      next = {
        ...next,
        approvals: {
          ...next.approvals,
          [event.request.id]: { request: event.request, state: 'pending' },
        },
        approvalOrder: [...next.approvalOrder, event.request.id],
      };
      return appendAudit(next, {
        at: event.at,
        runId: event.runId,
        kind: event.type,
        actor: agentActor(next, event.runId),
        risk: event.request.risk,
        summary: `Approval requested: ${event.request.action}`,
        data: event.request.payload,
      });
    }

    case 'approval.resolved': {
      const { resolution } = event;
      const entry = state.approvals[resolution.approvalId];
      if (!entry) return state;
      let next: ConsoleState = {
        ...state,
        approvals: {
          ...state.approvals,
          [resolution.approvalId]: {
            ...entry,
            state: resolution.decision,
            resolution,
          },
        },
      };
      next = withRun(next, event.runId, (run) => {
        const toolCallId = entry.request.toolCallId;
        const call = toolCallId ? run.toolCalls[toolCallId] : undefined;
        return {
          ...run,
          status: run.status === 'awaiting_approval' ? 'running' : run.status,
          toolCalls:
            toolCallId && call
              ? {
                  ...run.toolCalls,
                  [toolCallId]: {
                    ...call,
                    status: resolution.decision === 'approved' ? 'running' : 'skipped',
                  },
                }
              : run.toolCalls,
        };
      });
      return appendAudit(next, {
        at: event.at,
        runId: event.runId,
        kind: event.type,
        actor: `human:${resolution.decidedBy}`,
        risk: entry.request.risk,
        summary: `${resolution.decision === 'approved' ? 'Approved' : 'Rejected'}: ${entry.request.action}${
          resolution.reason ? ` — ${resolution.reason}` : ''
        }`,
      });
    }

    case 'run.completed': {
      const next = withRun(state, event.runId, (run) => ({
        ...run,
        status: event.status,
        endedAt: event.at,
        summary: event.summary,
        timeline: [
          ...run.timeline,
          {
            kind: 'lifecycle',
            id: `${event.runId}-completed`,
            at: event.at,
            label: event.summary ?? `Run ${event.status}`,
          },
        ],
      }));
      return appendAudit(next, {
        at: event.at,
        runId: event.runId,
        kind: event.type,
        actor: agentActor(next, event.runId),
        summary: `Run ${event.status}${event.summary ? `: ${event.summary}` : ''}`,
      });
    }
  }
}

export function selectLatestRun(state: ConsoleState): RunState | undefined {
  const lastId = state.runOrder[state.runOrder.length - 1];
  return lastId ? state.runs[lastId] : undefined;
}

export function selectPendingApprovals(state: ConsoleState): ApprovalEntry[] {
  return state.approvalOrder
    .map((id) => state.approvals[id])
    .filter((entry): entry is ApprovalEntry => entry !== undefined && entry.state === 'pending');
}

export function selectResolvedApprovals(state: ConsoleState): ApprovalEntry[] {
  return state.approvalOrder
    .map((id) => state.approvals[id])
    .filter((entry): entry is ApprovalEntry => entry !== undefined && entry.state !== 'pending');
}

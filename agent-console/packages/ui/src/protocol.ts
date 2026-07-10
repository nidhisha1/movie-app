/**
 * The Agent Console event protocol.
 *
 * Any agent runtime (LangGraph, OpenAI Agents SDK, Claude tool-use loops,
 * or a homegrown framework) can drive the console by emitting these events
 * over any transport — SSE, WebSocket, a message queue, or an in-process
 * async iterable. The console never talks to a model; it only consumes
 * events and emits human decisions back.
 */

export type RiskTier = 'low' | 'medium' | 'high';

export type RunStatus =
  | 'running'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'aborted';

export type ToolCallStatus =
  | 'pending_approval'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'skipped';

export interface AgentIdentity {
  name: string;
  version?: string;
}

export interface ToolCallRequest {
  id: string;
  tool: string;
  /** Human-readable summary of what the call will do. */
  description?: string;
  input: unknown;
  risk: RiskTier;
}

export interface ApprovalRequest {
  id: string;
  runId: string;
  /** Tool call this approval gates, when the action is a tool call. */
  toolCallId?: string;
  /** Short imperative label, e.g. "Cancel & rebook order". */
  action: string;
  description: string;
  risk: RiskTier;
  payload?: unknown;
  requestedAt: string;
}

export type ApprovalDecision = 'approved' | 'rejected';

export interface ApprovalResolution {
  approvalId: string;
  runId: string;
  decision: ApprovalDecision;
  decidedBy: string;
  reason?: string;
  resolvedAt: string;
}

export type AgentEvent =
  | { type: 'run.started'; runId: string; agent: AgentIdentity; goal: string; at: string }
  | { type: 'step.started'; runId: string; stepId: string; title: string; detail?: string; at: string }
  | { type: 'step.completed'; runId: string; stepId: string; at: string }
  | { type: 'message'; runId: string; role: 'agent' | 'system'; text: string; at: string }
  | { type: 'tool.requested'; runId: string; stepId?: string; call: ToolCallRequest; at: string }
  | { type: 'tool.completed'; runId: string; toolCallId: string; output?: unknown; error?: string; at: string }
  | { type: 'approval.requested'; runId: string; request: ApprovalRequest; at: string }
  | { type: 'approval.resolved'; runId: string; resolution: ApprovalResolution; at: string }
  | { type: 'run.completed'; runId: string; status: 'completed' | 'failed' | 'aborted'; summary?: string; at: string };

export type AgentEventType = AgentEvent['type'];

/** Runtime guard for events arriving over an untyped transport. */
export function isAgentEvent(value: unknown): value is AgentEvent {
  if (typeof value !== 'object' || value === null) return false;
  const event = value as Record<string, unknown>;
  if (typeof event.type !== 'string' || typeof event.runId !== 'string') return false;
  const KNOWN_TYPES: readonly AgentEventType[] = [
    'run.started',
    'step.started',
    'step.completed',
    'message',
    'tool.requested',
    'tool.completed',
    'approval.requested',
    'approval.resolved',
    'run.completed',
  ];
  return (KNOWN_TYPES as readonly string[]).includes(event.type);
}

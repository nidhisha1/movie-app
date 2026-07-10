import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from 'react';
import type { AgentEvent, ApprovalDecision, ApprovalResolution } from './protocol';
import {
  consoleReducer,
  initialConsoleState,
  selectLatestRun,
  selectPendingApprovals,
  selectResolvedApprovals,
  type ApprovalEntry,
  type AuditEntry,
  type ConsoleState,
  type RunState,
} from './state';

export interface ResolveApprovalOptions {
  decidedBy?: string;
  reason?: string;
}

export interface AgentConsoleApi {
  state: ConsoleState;
  /** Feed a protocol event into the console (from SSE, WebSocket, iterable, …). */
  dispatchEvent: (event: AgentEvent) => void;
  /** Record a human decision locally and notify the agent runtime via onDecision. */
  resolveApproval: (
    approvalId: string,
    decision: ApprovalDecision,
    options?: ResolveApprovalOptions,
  ) => void;
}

const AgentConsoleContext = createContext<AgentConsoleApi | null>(null);

export interface AgentConsoleProviderProps {
  children: ReactNode;
  /** Identity recorded on human decisions, e.g. the logged-in reviewer. */
  reviewer?: string;
  /** Called with every human decision so the agent runtime can resume/abort. */
  onDecision?: (resolution: ApprovalResolution) => void;
}

export function AgentConsoleProvider({ children, reviewer, onDecision }: AgentConsoleProviderProps) {
  const [state, dispatch] = useReducer(consoleReducer, initialConsoleState);
  const stateRef = useRef(state);
  stateRef.current = state;

  const dispatchEvent = useCallback((event: AgentEvent) => dispatch(event), []);

  const resolveApproval = useCallback(
    (approvalId: string, decision: ApprovalDecision, options?: ResolveApprovalOptions) => {
      const entry = stateRef.current.approvals[approvalId];
      if (!entry || entry.state !== 'pending') return;
      const resolution: ApprovalResolution = {
        approvalId,
        runId: entry.request.runId,
        decision,
        decidedBy: options?.decidedBy ?? reviewer ?? 'reviewer',
        reason: options?.reason,
        resolvedAt: new Date().toISOString(),
      };
      dispatch({
        type: 'approval.resolved',
        runId: resolution.runId,
        resolution,
        at: resolution.resolvedAt,
      });
      onDecision?.(resolution);
    },
    [reviewer, onDecision],
  );

  const api = useMemo<AgentConsoleApi>(
    () => ({ state, dispatchEvent, resolveApproval }),
    [state, dispatchEvent, resolveApproval],
  );

  return <AgentConsoleContext.Provider value={api}>{children}</AgentConsoleContext.Provider>;
}

export function useAgentConsole(): AgentConsoleApi {
  const api = useContext(AgentConsoleContext);
  if (!api) {
    throw new Error('Agent Console components must be rendered inside <AgentConsoleProvider>.');
  }
  return api;
}

export interface UseApprovalsResult {
  pending: ApprovalEntry[];
  resolved: ApprovalEntry[];
  approve: (approvalId: string, options?: ResolveApprovalOptions) => void;
  reject: (approvalId: string, options?: ResolveApprovalOptions) => void;
}

export function useApprovals(): UseApprovalsResult {
  const { state, resolveApproval } = useAgentConsole();
  return useMemo(
    () => ({
      pending: selectPendingApprovals(state),
      resolved: selectResolvedApprovals(state),
      approve: (id, options) => resolveApproval(id, 'approved', options),
      reject: (id, options) => resolveApproval(id, 'rejected', options),
    }),
    [state, resolveApproval],
  );
}

export function useAgentRun(runId?: string): RunState | undefined {
  const { state } = useAgentConsole();
  return runId ? state.runs[runId] : selectLatestRun(state);
}

export function useAuditTrail(): AuditEntry[] {
  const { state } = useAgentConsole();
  return state.audit;
}

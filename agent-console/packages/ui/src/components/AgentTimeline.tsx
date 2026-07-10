import { useAgentConsole, useAgentRun } from '../context';
import type { RunStatus } from '../protocol';
import { ToolCallInspector } from './ToolCallInspector';
import { RiskBadge } from './RiskBadge';

const STATUS_LABEL: Record<RunStatus, string> = {
  running: 'Running',
  awaiting_approval: 'Awaiting approval',
  completed: 'Completed',
  failed: 'Failed',
  aborted: 'Aborted',
};

function Time({ at }: { at: string }) {
  return <time className="acx-timeline-time">{new Date(at).toLocaleTimeString()}</time>;
}

export function AgentTimeline({ runId }: { runId?: string }) {
  const run = useAgentRun(runId);
  const { state } = useAgentConsole();

  if (!run) {
    return (
      <section className="acx acx-panel">
        <h2>Agent activity</h2>
        <p className="acx-empty">No agent run yet.</p>
      </section>
    );
  }

  return (
    <section className="acx acx-panel" aria-label="Agent activity">
      <div className="acx-timeline-header">
        <strong>{run.agent.name}</strong>
        <span className={`acx-status acx-status-${run.status}`}>{STATUS_LABEL[run.status]}</span>
      </div>
      <p className="acx-timeline-goal">{run.goal}</p>
      <ol className="acx-timeline-list">
        {run.timeline.map((item) => (
          <li key={item.id} className="acx-timeline-item" data-kind={item.kind}>
            <Time at={item.at} />
            {item.kind === 'lifecycle' && <span className="acx-step-title">{item.label}</span>}
            {item.kind === 'step' && (
              <span className="acx-step-title">{run.steps[item.stepId]?.title ?? item.stepId}</span>
            )}
            {item.kind === 'message' && <span className="acx-message">{item.text}</span>}
            {item.kind === 'approval' && (
              <span>
                Approval requested:{' '}
                <strong>{state.approvals[item.approvalId]?.request.action ?? item.approvalId}</strong>{' '}
                {state.approvals[item.approvalId] && (
                  <RiskBadge risk={state.approvals[item.approvalId]!.request.risk} />
                )}
              </span>
            )}
            {item.kind === 'tool' && run.toolCalls[item.toolCallId] && (
              <ToolCallInspector call={run.toolCalls[item.toolCallId]!} />
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

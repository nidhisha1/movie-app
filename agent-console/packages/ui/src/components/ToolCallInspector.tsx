import type { ToolCallState } from '../state';
import { RiskBadge } from './RiskBadge';

const STATUS_LABEL: Record<ToolCallState['status'], string> = {
  pending_approval: 'awaiting approval',
  running: 'running…',
  succeeded: 'succeeded',
  failed: 'failed',
  skipped: 'skipped',
};

function Json({ value }: { value: unknown }) {
  return <pre className="acx-json">{JSON.stringify(value, null, 2)}</pre>;
}

export function ToolCallInspector({ call, defaultOpen }: { call: ToolCallState; defaultOpen?: boolean }) {
  return (
    <details className="acx-tool" open={defaultOpen}>
      <summary>
        <span className="acx-tool-name">{call.tool}</span>
        <RiskBadge risk={call.risk} />
        <span className="acx-tool-status" data-status={call.status}>
          {STATUS_LABEL[call.status]}
        </span>
      </summary>
      <div className="acx-tool-body">
        {call.description && <p className="acx-muted">{call.description}</p>}
        <h4>Input</h4>
        <Json value={call.input} />
        {call.output !== undefined && (
          <>
            <h4>Output</h4>
            <Json value={call.output} />
          </>
        )}
        {call.error && (
          <>
            <h4>Error</h4>
            <Json value={call.error} />
          </>
        )}
      </div>
    </details>
  );
}

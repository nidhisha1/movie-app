import { useRef, useState } from 'react';
import {
  AgentConsoleProvider,
  AgentTimeline,
  ApprovalInbox,
  AuditTrail,
  PolicyGate,
  consumeAgentEvents,
  useAgentConsole,
  type ApprovalResolution,
} from '@agent-console/ui';
import { createTradeDeskAgent, REBOOK_APPROVAL_ID, type MockAgent } from './mockAgent';

function ControlRoom({ agentRef }: { agentRef: React.MutableRefObject<MockAgent | null> }) {
  const { dispatchEvent } = useAgentConsole();
  const [running, setRunning] = useState(false);

  const startRun = async () => {
    const agent = createTradeDeskAgent();
    agentRef.current = agent;
    setRunning(true);
    try {
      await consumeAgentEvents(agent.events(), dispatchEvent);
    } finally {
      setRunning(false);
      agentRef.current = null;
    }
  };

  return (
    <>
      <header className="demo-header">
        <div>
          <h1>Trade Desk Copilot — Control Room</h1>
          <p className="demo-sub">
            Human-in-the-loop oversight for AI agents: live activity, tiered approvals, and a full
            audit trail. Simulated agent — no API keys required.
          </p>
        </div>
        <div className="demo-controls">
          <ThemeToggle />
          <button type="button" className="demo-start" onClick={startRun} disabled={running}>
            {running ? 'Agent running…' : 'Start agent run'}
          </button>
        </div>
      </header>
      <main className="demo-grid">
        <div className="demo-col">
          <AgentTimeline />
        </div>
        <div className="demo-col">
          <ApprovalInbox />
          <PolicyGate
            approvalId={REBOOK_APPROVAL_ID}
            pendingFallback={
              <div className="acx acx-gate-blocked">
                Rebook confirmation unlocks here once a human approves the high-risk action.
              </div>
            }
          >
            <section className="acx acx-panel demo-unlocked">
              <h2>Rebook confirmation</h2>
              <p>
                ORD-77 cancelled and rebooked as <strong>ORD-77R</strong> (500 units) with human
                sign-off recorded in the audit trail.
              </p>
            </section>
          </PolicyGate>
          <AuditTrail />
        </div>
      </main>
    </>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useState<'light' | 'dark'>(
    () => (document.documentElement.dataset.theme as 'light' | 'dark') ?? 'dark',
  );
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    setTheme(next);
  };
  return (
    <button type="button" className="demo-theme" onClick={toggle} aria-label="Toggle theme">
      {theme === 'dark' ? '☀️ Light' : '🌙 Dark'}
    </button>
  );
}

export default function App() {
  const agentRef = useRef<MockAgent | null>(null);
  const onDecision = (resolution: ApprovalResolution) => agentRef.current?.deliverDecision(resolution);

  return (
    <AgentConsoleProvider reviewer="you@desk" onDecision={onDecision}>
      <ControlRoom agentRef={agentRef} />
    </AgentConsoleProvider>
  );
}

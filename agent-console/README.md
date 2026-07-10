# Agent Console

**The missing UI layer for AI agents: human-in-the-loop approvals, live run visibility, and audit trails.**

Everyone is shipping AI agents. Almost nobody ships the interface that lets a human *supervise* one — see what it's doing, approve the risky actions before they execute, and hand an auditor the full decision trail. Agent Console is a headless-first React toolkit for exactly that gap, designed for teams (especially in regulated industries) that need agents to be trustworthy, not just clever.

![Control Room awaiting approval](docs/control-room-awaiting-approval.png)

## What's in the box

| Package | What it is |
| --- | --- |
| `@agent-console/ui` | Headless hooks + styled React components for agent oversight |
| `@agent-console/demo` | "Trade Desk Copilot — Control Room", a runnable demo with a simulated agent (no API keys) |

### Components

- **`<AgentTimeline />`** — live activity feed of an agent run: steps, messages, and tool calls streaming in as they happen.
- **`<ToolCallInspector />`** — expandable view of exactly what a tool call will do (input, output, risk) before and after it runs.
- **`<ApprovalInbox />`** — pending approvals with tiered risk; approve or reject with a reason that lands in the audit trail.
- **`<PolicyGate />`** — declarative gate: renders its children only after a referenced approval is granted.
- **`<AuditTrail />`** — filterable log of every agent action and human decision, exportable as JSON or CSV.
- **`<RiskBadge />`** — the shared low/medium/high visual language.

All components sit on top of headless hooks (`useAgentRun`, `useApprovals`, `useAuditTrail`, `useAgentConsole`), so you can keep the state engine and replace every pixel.

## The event protocol

Agent Console is **framework- and transport-agnostic**. It never calls a model. Any agent runtime — LangGraph, OpenAI Agents SDK, a Claude tool-use loop, or your in-house framework — drives it by emitting a small typed event stream (`AgentEvent` in [`packages/ui/src/protocol.ts`](packages/ui/src/protocol.ts)):

```
run.started → step.started → tool.requested → tool.completed → …
                              └─ approval.requested  ⏸ (human decides)
                                 approval.resolved   ▶ run resumes
run.completed
```

Human decisions flow back out through a single `onDecision` callback, so the runtime can resume or abort the paused action.

**Risk tiers** drive the oversight model:

| Tier | Behaviour |
| --- | --- |
| `low` | Executes immediately; logged in the audit trail |
| `medium` | Executes; flagged for asynchronous review |
| `high` | **Blocks** until a human approves or rejects |

Events can arrive over anything: an in-process async iterable (`consumeAgentEvents`), server-sent events (`connectEventSource`), or your own WebSocket/queue adapter.

## Quickstart

```bash
npm install
npm run dev        # opens the Control Room demo
npm test           # reducer + component interaction tests
npm run typecheck
```

Wiring it into your own app:

```tsx
import {
  AgentConsoleProvider, AgentTimeline, ApprovalInbox, AuditTrail,
  consumeAgentEvents, useAgentConsole,
} from '@agent-console/ui';
import '@agent-console/ui/styles.css';

function App() {
  return (
    <AgentConsoleProvider reviewer="j.doe" onDecision={(d) => myRuntime.resume(d)}>
      <AgentTimeline />
      <ApprovalInbox />
      <AuditTrail />
    </AgentConsoleProvider>
  );
}
```

## Design principles

1. **Headless first.** The reducer and hooks are the product; the styled components are a good default, not a cage.
2. **The console never trusts the wire.** Malformed events are dropped, unknown runs/approvals are ignored — an oversight surface must not crash on bad input.
3. **Every decision is evidence.** Human approvals and rejections are first-class audit entries with actor, reason, and risk tier.
4. **No model, no keys.** Oversight UI should be testable and demoable without an LLM in the loop — the demo agent is fully scripted.

## Demo

The demo simulates a capital-markets agent triaging overnight trade exceptions: low-risk lookups auto-proceed, a medium-risk reconciliation is flagged, and a high-risk *cancel & rebook* order genuinely pauses the agent until you approve it — then the run resumes and the whole session is exportable from the audit trail.

Light theme is included (toggle in the header):

![Control Room light theme](docs/control-room-light.png)

## Roadmap

- SSE/WebSocket reference server and a LangGraph adapter
- Approval SLAs and escalation states
- Multi-run overview ("fleet" view)
- npm publish of `@agent-console/ui`

## License

MIT

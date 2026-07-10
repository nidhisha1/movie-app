import type { AgentEvent, ApprovalResolution } from '@agent-console/ui';

/**
 * A scripted capital-markets agent that drives the console with no API keys.
 * It streams protocol events with realistic pacing and genuinely blocks on
 * the high-risk approval: the generator suspends until a human decision
 * arrives via `deliverDecision`, exactly like a real agent runtime would.
 */
export interface MockAgent {
  events: () => AsyncGenerator<AgentEvent>;
  deliverDecision: (resolution: ApprovalResolution) => void;
}

const RUN_ID = 'run-rebook-demo';
export const REBOOK_APPROVAL_ID = 'approval-rebook';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function now(): string {
  return new Date().toISOString();
}

export function createTradeDeskAgent(pace = 700): MockAgent {
  let deliver: ((resolution: ApprovalResolution) => void) | null = null;
  const decision = new Promise<ApprovalResolution>((resolve) => {
    deliver = resolve;
  });

  async function* events(): AsyncGenerator<AgentEvent> {
    yield {
      type: 'run.started',
      runId: RUN_ID,
      agent: { name: 'Trade Desk Copilot', version: '0.1.0' },
      goal: 'Triage overnight trade exceptions for the rates desk',
      at: now(),
    };
    await sleep(pace);

    yield { type: 'step.started', runId: RUN_ID, stepId: 'collect', title: 'Collect overnight exceptions', at: now() };
    yield {
      type: 'tool.requested',
      runId: RUN_ID,
      stepId: 'collect',
      call: {
        id: 'tc-fetch',
        tool: 'fetch_trade_exceptions',
        description: 'Pull unresolved exceptions from the overnight settlement batch',
        input: { desk: 'rates', businessDate: '2026-07-09' },
        risk: 'low',
      },
      at: now(),
    };
    await sleep(pace);
    yield {
      type: 'tool.completed',
      runId: RUN_ID,
      toolCallId: 'tc-fetch',
      output: {
        count: 3,
        exceptions: [
          { id: 'EX-4708', kind: 'price_tolerance' },
          { id: 'EX-4709', kind: 'missing_ssi' },
          { id: 'EX-4711', kind: 'quantity_break' },
        ],
      },
      at: now(),
    };
    yield { type: 'step.completed', runId: RUN_ID, stepId: 'collect', at: now() };
    yield {
      type: 'message',
      runId: RUN_ID,
      role: 'agent',
      text: '3 exceptions found. EX-4708 and EX-4709 look auto-resolvable; EX-4711 has a quantity break against the custodian.',
      at: now(),
    };
    await sleep(pace);

    yield { type: 'step.started', runId: RUN_ID, stepId: 'reconcile', title: 'Enrich & reconcile', at: now() };
    yield {
      type: 'tool.requested',
      runId: RUN_ID,
      stepId: 'reconcile',
      call: {
        id: 'tc-enrich',
        tool: 'enrich_counterparty',
        description: 'Fetch standing settlement instructions for EX-4709',
        input: { exception: 'EX-4709' },
        risk: 'low',
      },
      at: now(),
    };
    await sleep(pace);
    yield {
      type: 'tool.completed',
      runId: RUN_ID,
      toolCallId: 'tc-enrich',
      output: { ssi: 'DTC-9917', applied: true },
      at: now(),
    };
    yield {
      type: 'tool.requested',
      runId: RUN_ID,
      stepId: 'reconcile',
      call: {
        id: 'tc-reconcile',
        tool: 'reconcile_position',
        description: 'Recompute EX-4711 position against custodian records',
        input: { exception: 'EX-4711', source: 'custodian' },
        risk: 'medium',
      },
      at: now(),
    };
    await sleep(pace);
    yield {
      type: 'tool.completed',
      runId: RUN_ID,
      toolCallId: 'tc-reconcile',
      output: { matched: false, breakQuantity: 500, order: 'ORD-77' },
      at: now(),
    };
    yield { type: 'step.completed', runId: RUN_ID, stepId: 'reconcile', at: now() };
    await sleep(pace);

    yield { type: 'step.started', runId: RUN_ID, stepId: 'remediate', title: 'Propose remediation', at: now() };
    yield {
      type: 'message',
      runId: RUN_ID,
      role: 'agent',
      text: 'EX-4711 needs order ORD-77 cancelled and rebooked with the corrected quantity. This is irreversible on the venue, so I am requesting approval.',
      at: now(),
    };
    yield {
      type: 'tool.requested',
      runId: RUN_ID,
      stepId: 'remediate',
      call: {
        id: 'tc-rebook',
        tool: 'cancel_and_rebook_order',
        description: 'Cancel ORD-77 and rebook 500 units at the corrected quantity',
        input: { order: 'ORD-77', quantity: 500, reason: 'quantity_break EX-4711' },
        risk: 'high',
      },
      at: now(),
    };
    yield {
      type: 'approval.requested',
      runId: RUN_ID,
      request: {
        id: REBOOK_APPROVAL_ID,
        runId: RUN_ID,
        toolCallId: 'tc-rebook',
        action: 'Cancel & rebook order ORD-77',
        description:
          'Cancels ORD-77 on venue and rebooks 500 units at the corrected quantity. Irreversible once submitted.',
        risk: 'high',
        payload: { order: 'ORD-77', quantity: 500, venue: 'XLON' },
        requestedAt: now(),
      },
      at: now(),
    };

    // The agent is now genuinely paused until a human decides.
    const resolution = await decision;
    await sleep(pace);

    if (resolution.decision === 'approved') {
      yield {
        type: 'tool.completed',
        runId: RUN_ID,
        toolCallId: 'tc-rebook',
        output: { cancelled: 'ORD-77', rebooked: 'ORD-77R', quantity: 500, status: 'ACK' },
        at: now(),
      };
      yield { type: 'step.completed', runId: RUN_ID, stepId: 'remediate', at: now() };
      yield {
        type: 'message',
        runId: RUN_ID,
        role: 'agent',
        text: 'Rebook acknowledged by the venue. All three exceptions are resolved.',
        at: now(),
      };
      await sleep(pace);
      yield {
        type: 'run.completed',
        runId: RUN_ID,
        status: 'completed',
        summary: 'Resolved 3 of 3 exceptions (1 human-approved rebook)',
        at: now(),
      };
    } else {
      yield { type: 'step.completed', runId: RUN_ID, stepId: 'remediate', at: now() };
      yield {
        type: 'message',
        runId: RUN_ID,
        role: 'agent',
        text: 'Rebook rejected — raising EX-4711 to the operations queue with full context instead.',
        at: now(),
      };
      await sleep(pace);
      yield {
        type: 'run.completed',
        runId: RUN_ID,
        status: 'completed',
        summary: 'Resolved 2 of 3 exceptions; EX-4711 escalated to operations',
        at: now(),
      };
    }
  }

  return {
    events,
    deliverDecision: (resolution) => deliver?.(resolution),
  };
}

import type { LlmClient, LlmRequest, LlmResult } from './LlmClient.js';
import { emptyUsage } from '../types.js';
import type { DiagramModelOutput } from '../diagram/schema.js';

export type FakeStep = LlmResult | Error | ((req: LlmRequest, callIndex: number) => LlmResult | Promise<LlmResult>);

export const okResult = (output: DiagramModelOutput, over: Partial<LlmResult> = {}): LlmResult => ({
  output,
  stopReason: 'end_turn',
  usage: { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheCreationTokens: 0 },
  latencyMs: 5,
  ...over,
});

/** Scripted client for tests. Steps are consumed in order; the last step repeats if `repeatLast`. */
export class FakeLlmClient implements LlmClient {
  readonly requests: LlmRequest[] = [];
  constructor(private readonly steps: FakeStep[], private readonly repeatLast = false) {}

  async generate(req: LlmRequest): Promise<LlmResult> {
    const i = this.requests.length;
    this.requests.push(req);
    let step = this.steps[i];
    if (step === undefined && this.repeatLast) step = this.steps[this.steps.length - 1];
    if (step === undefined) throw new Error(`FakeLlmClient: no scripted step for call #${i}`);
    if (step instanceof Error) throw step;
    if (typeof step === 'function') return step(req, i);
    return step;
  }
}

/**
 * Deterministic, stateless fake used by the dev server/e2e when llm.provider=fake.
 * Progress is derived from the diagram in the request, so concurrent sessions don't interfere:
 * each call adds one more edge, then keeps adding extra services so long replays keep producing versions.
 */
export class DemoLlmClient implements LlmClient {
  async generate(req: LlmRequest): Promise<LlmResult> {
    const current = /<current_diagram>\n([\s\S]*?)\n<\/current_diagram>/.exec(req.user)?.[1] ?? '';
    const done = (current.match(/-->/g) ?? []).length;
    const base = [
      ['mobile["Mobile App"]', 'gw["API Gateway"]', 'mobile -->|HTTPS| gw'],
      ['auth["Auth Service"]', '', 'gw --> auth'],
      ['accounts["Accounts Service"]', '', 'gw --> accounts'],
      ['payments["Payments Service"]', '', 'gw --> payments'],
      ['kafka[("Kafka")]', '', 'payments -->|events| kafka'],
      ['fraud["Fraud Service"]', '', 'kafka --> fraud'],
    ] as const;
    const lines = ['flowchart LR'];
    const next = done + 1;
    for (let i = 0; i < Math.min(next, base.length); i++) {
      lines.push(`  ${base[i]![0]}`);
      if (base[i]![1]) lines.push(`  ${base[i]![1]}`);
    }
    for (let i = 0; i < Math.min(next, base.length); i++) lines.push(`  ${base[i]![2]}`);
    for (let i = base.length; i < next; i++) lines.push(`  extra${i}["Extra Service ${i - base.length + 1}"]`, `  gw --> extra${i}`);
    return okResult(
      {
        mermaid: lines.join('\n'),
        changeNote: `Demo update ${next}: added component ${next}`,
        summary: `Demo summary after ${next} updates`,
        changed: true,
      },
      { usage: { ...emptyUsage(), inputTokens: 10, outputTokens: 5 } },
    );
  }
}

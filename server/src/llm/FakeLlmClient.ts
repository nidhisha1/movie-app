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

/** Deterministic fake used by the dev server/e2e when llm.provider=fake: grows a small diagram each call. */
export class DemoLlmClient implements LlmClient {
  private n = 0;
  async generate(req: LlmRequest): Promise<LlmResult> {
    this.n += 1;
    const nodes = ['mobile["Mobile App"]', 'gw["API Gateway"]', 'auth["Auth Service"]', 'accounts["Accounts Service"]', 'payments["Payments Service"]', 'kafka[("Kafka")]', 'fraud["Fraud Service"]'];
    const edges = ['mobile -->|HTTPS| gw', 'gw --> auth', 'gw --> accounts', 'gw --> payments', 'payments -->|events| kafka', 'kafka --> fraud'];
    const k = Math.min(this.n + 1, edges.length);
    const lines = ['flowchart LR', ...nodes.slice(0, Math.min(k + 1, nodes.length)).map((x) => `  ${x}`), ...edges.slice(0, k).map((x) => `  ${x}`)];
    return okResult({
      mermaid: lines.join('\n'),
      changeNote: `Demo update ${this.n}: added ${edges[k - 1]}`,
      summary: `Demo summary after ${this.n} updates (${req.user.length} chars of input)`,
      changed: true,
    }, { usage: { ...emptyUsage(), inputTokens: 10, outputTokens: 5 } });
  }
}

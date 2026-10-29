import type { DiagramModelOutput } from '../diagram/schema.js';
import type { TokenUsage } from '../types.js';

export interface LlmRequest { system: string; user: string }

export interface LlmResult {
  output: DiagramModelOutput | null;
  /** end_turn | max_tokens | refusal | ... */
  stopReason: string;
  usage: TokenUsage;
  latencyMs: number;
  rawText?: string;
}

export interface LlmClient {
  generate(req: LlmRequest): Promise<LlmResult>;
}

/** Thrown by LlmClient implementations; `retryable` tells the session whether to keep the lines pending. */
export class LlmError extends Error {
  constructor(message: string, public readonly retryable: boolean, public readonly status?: number) {
    super(message);
    this.name = 'LlmError';
  }
}

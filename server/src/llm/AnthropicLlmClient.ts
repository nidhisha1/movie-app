import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { AnthropicBedrockMantle } from '@anthropic-ai/bedrock-sdk';
import type { Config } from '../config.js';
import { DiagramOutputSchema } from '../diagram/schema.js';
import { LlmError, type LlmClient, type LlmRequest, type LlmResult } from './LlmClient.js';
import type { TokenUsage } from '../types.js';

type LlmConfig = Config['llm'];

/** Minimal surface we use from the SDK so tests can inject a stub. */
export interface MessagesLike {
  parse(params: any, options?: any): Promise<any>;
}
export interface SdkClients {
  messages: MessagesLike;
  betaMessages?: MessagesLike;
}

export function createSdkClients(cfg: LlmConfig): SdkClients {
  if (cfg.provider === 'bedrock') {
    const client = new AnthropicBedrockMantle({ awsRegion: cfg.awsRegion ?? undefined, timeout: cfg.timeoutMs });
    return { messages: client.messages as unknown as MessagesLike };
  }
  const client = new Anthropic({ baseURL: cfg.baseUrl ?? undefined, timeout: cfg.timeoutMs });
  return {
    messages: client.messages as unknown as MessagesLike,
    betaMessages: client.beta.messages as unknown as MessagesLike,
  };
}

const mapUsage = (u: any): TokenUsage => ({
  inputTokens: u?.input_tokens ?? 0,
  outputTokens: u?.output_tokens ?? 0,
  cacheReadTokens: u?.cache_read_input_tokens ?? 0,
  cacheCreationTokens: u?.cache_creation_input_tokens ?? 0,
});

export class AnthropicLlmClient implements LlmClient {
  private readonly sdk: SdkClients;

  constructor(private readonly cfg: LlmConfig, sdk?: SdkClients) {
    this.sdk = sdk ?? createSdkClients(cfg);
  }

  /** Request body. Deliberately omits temperature/top_p/thinking/prefill: they 400 on current models. */
  buildParams(req: LlmRequest) {
    const params: Record<string, unknown> = {
      model: this.cfg.model,
      max_tokens: this.cfg.maxTokens,
      system: [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: req.user }],
      output_config: { effort: this.cfg.effort, format: zodOutputFormat(DiagramOutputSchema) },
    };
    return params;
  }

  private useFallbacks() {
    return this.cfg.provider === 'anthropic' && this.cfg.refusalFallback && !!this.sdk.betaMessages;
  }

  async generate(req: LlmRequest): Promise<LlmResult> {
    const started = Date.now();
    const params = this.buildParams(req);
    let msg: any;
    try {
      if (this.useFallbacks()) {
        msg = await this.sdk.betaMessages!.parse({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
      } else {
        msg = await this.sdk.messages.parse(params);
      }
    } catch (err) {
      throw toLlmError(err);
    }
    const latencyMs = Date.now() - started;
    const stopReason: string = msg.stop_reason ?? 'unknown';
    const usage = mapUsage(msg.usage);
    // Check stop_reason before trusting content.
    if (stopReason === 'refusal' || stopReason === 'max_tokens') {
      return { output: null, stopReason, usage, latencyMs };
    }
    const text = (msg.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
    const parsed = DiagramOutputSchema.safeParse(msg.parsed_output ?? safeJson(text));
    return { output: parsed.success ? parsed.data : null, stopReason, usage, latencyMs, rawText: text };
  }
}

function safeJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}

export function toLlmError(err: unknown): LlmError {
  if (err instanceof LlmError) return err;
  if (err instanceof Anthropic.RateLimitError) return new LlmError(`Rate limited: ${err.message}`, true, 429);
  if (err instanceof Anthropic.APIConnectionError) return new LlmError(`Connection error: ${err.message}`, true);
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return new LlmError(`Authentication failed (${err.status}): check API credentials`, false, err.status);
  }
  if (err instanceof Anthropic.BadRequestError) return new LlmError(`Bad request: ${err.message}`, false, 400);
  if (err instanceof Anthropic.APIError) {
    const status = err.status ?? 0;
    return new LlmError(`API error ${status}: ${err.message}`, status >= 500 || status === 408 || status === 409, status);
  }
  return new LlmError(err instanceof Error ? err.message : String(err), true);
}

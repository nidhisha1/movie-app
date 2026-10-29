import { describe, it, expect, vi } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { AnthropicLlmClient, toLlmError } from '../src/llm/AnthropicLlmClient.js';
import { LlmError } from '../src/llm/LlmClient.js';
import { loadConfig } from '../src/config.js';

const goodOutput = { mermaid: 'flowchart LR\n a-->b', changeNote: 'n', summary: 's', changed: true };
const message = (over: Record<string, unknown> = {}) => ({
  stop_reason: 'end_turn',
  content: [{ type: 'text', text: JSON.stringify(goodOutput) }],
  parsed_output: goodOutput,
  usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 3, cache_creation_input_tokens: 2 },
  ...over,
});
const cfg = (env: Record<string, string> = {}) => loadConfig({ file: '/nonexistent.yaml', env }).llm;
const req = { system: 'SYS', user: 'USER' };

describe('AnthropicLlmClient', () => {
  it('direct API: uses the beta parse path with default refusal fallbacks and no sampling params', async () => {
    const beta = { parse: vi.fn().mockResolvedValue(message()) };
    const plain = { parse: vi.fn() };
    const c = new AnthropicLlmClient(cfg(), { messages: plain, betaMessages: beta });
    const r = await c.generate(req);
    expect(plain.parse).not.toHaveBeenCalled();
    const p = beta.parse.mock.calls[0]![0];
    expect(p.model).toBe('claude-sonnet-5-5');
    expect(p.betas).toEqual(['server-side-fallback-2026-07-01']);
    expect(p.fallbacks).toBe('default');
    expect(p.output_config.effort).toBe('medium');
    expect(p.output_config.format).toBeTruthy();
    for (const k of ['temperature', 'top_p', 'top_k', 'thinking']) expect(p).not.toHaveProperty(k);
    expect(p.system[0]).toMatchObject({ text: 'SYS', cache_control: { type: 'ephemeral' } });
    expect(p.messages).toEqual([{ role: 'user', content: 'USER' }]);
    expect(r.output).toEqual(goodOutput);
    expect(r.usage).toEqual({ inputTokens: 10, outputTokens: 5, cacheReadTokens: 3, cacheCreationTokens: 2 });
  });

  it('refusalFallback=false uses the plain messages path', async () => {
    const plain = { parse: vi.fn().mockResolvedValue(message()) };
    const beta = { parse: vi.fn() };
    const c = new AnthropicLlmClient({ ...cfg(), refusalFallback: false }, { messages: plain, betaMessages: beta });
    await c.generate(req);
    expect(beta.parse).not.toHaveBeenCalled();
    expect(plain.parse.mock.calls[0]![0]).not.toHaveProperty('fallbacks');
  });

  it('bedrock: plain path, bedrock model id passed through, no fallbacks', async () => {
    const plain = { parse: vi.fn().mockResolvedValue(message()) };
    const c = new AnthropicLlmClient(cfg({ LLM_PROVIDER: 'bedrock', AWS_REGION: 'eu-west-1', LLM_MODEL: 'anthropic.claude-sonnet-5-5' }), { messages: plain });
    await c.generate(req);
    const p = plain.parse.mock.calls[0]![0];
    expect(p.model).toBe('anthropic.claude-sonnet-5-5');
    expect(p).not.toHaveProperty('fallbacks');
    expect(p).not.toHaveProperty('betas');
  });

  it('returns output=null for refusal and max_tokens without reading content', async () => {
    for (const stop of ['refusal', 'max_tokens']) {
      const plain = { parse: vi.fn().mockResolvedValue(message({ stop_reason: stop, parsed_output: null, content: [] })) };
      const c = new AnthropicLlmClient({ ...cfg(), refusalFallback: false }, { messages: plain });
      const r = await c.generate(req);
      expect(r.output).toBeNull();
      expect(r.stopReason).toBe(stop);
    }
  });

  it('falls back to parsing text JSON and rejects malformed output', async () => {
    const plain = { parse: vi.fn().mockResolvedValue(message({ parsed_output: null })) };
    const c = new AnthropicLlmClient({ ...cfg(), refusalFallback: false }, { messages: plain });
    expect((await c.generate(req)).output).toEqual(goodOutput);
    plain.parse.mockResolvedValue(message({ parsed_output: null, content: [{ type: 'text', text: 'oops' }] }));
    expect((await c.generate(req)).output).toBeNull();
  });

  it('maps SDK errors to retryable / non-retryable LlmErrors', async () => {
    const h = new Headers();
    expect(toLlmError(new Anthropic.RateLimitError(429, {}, 'slow down', h))).toMatchObject({ retryable: true, status: 429 });
    expect(toLlmError(new Anthropic.AuthenticationError(401, {}, 'bad key', h))).toMatchObject({ retryable: false, status: 401 });
    expect(toLlmError(new Anthropic.BadRequestError(400, {}, 'bad', h))).toMatchObject({ retryable: false });
    expect(toLlmError(new Anthropic.InternalServerError(500, {}, 'oops', h))).toMatchObject({ retryable: true });
    expect(toLlmError(new Anthropic.APIConnectionError({ message: 'net' }))).toMatchObject({ retryable: true });
    expect(toLlmError(new Error('x'))).toBeInstanceOf(LlmError);

    const plain = { parse: vi.fn().mockRejectedValue(new Anthropic.RateLimitError(429, {}, 'slow', h)) };
    const c = new AnthropicLlmClient({ ...cfg(), refusalFallback: false }, { messages: plain });
    await expect(c.generate(req)).rejects.toMatchObject({ retryable: true });
  });
});

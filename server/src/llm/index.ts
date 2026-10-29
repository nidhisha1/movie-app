import type { Config } from '../config.js';
import { AnthropicLlmClient } from './AnthropicLlmClient.js';
import { DemoLlmClient } from './FakeLlmClient.js';
import type { LlmClient } from './LlmClient.js';

export function createLlmClient(cfg: Config['llm']): LlmClient {
  if (cfg.provider === 'fake') return new DemoLlmClient();
  return new AnthropicLlmClient(cfg);
}

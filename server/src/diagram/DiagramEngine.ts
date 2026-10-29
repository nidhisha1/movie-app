import type { Logger } from 'pino';
import type { LlmClient } from '../llm/LlmClient.js';
import { LlmError } from '../llm/LlmClient.js';
import { buildUserPrompt } from './promptBuilder.js';
import { validateMermaid, type ValidationResult } from './mermaidValidator.js';
import { addUsage, emptyUsage, type TokenUsage } from '../types.js';

export interface EngineInput { currentMermaid: string | null; summary: string; newLines: string[] }

export type EngineResult =
  | { status: 'updated'; mermaid: string; changeNote: string; summary: string; usage: TokenUsage }
  | { status: 'unchanged'; summary: string; usage: TokenUsage }
  | { status: 'failed'; error: string; retryable: boolean; usage: TokenUsage };

const normalise = (s: string) => s.replace(/\s+/g, ' ').trim();

export class DiagramEngine {
  constructor(
    private readonly deps: {
      llm: LlmClient;
      systemPrompt: string;
      log: Logger;
      validate?: (src: string) => Promise<ValidationResult>;
    },
  ) {}

  async update(input: EngineInput): Promise<EngineResult> {
    const { llm, systemPrompt, log } = this.deps;
    const validate = this.deps.validate ?? validateMermaid;
    let usage = emptyUsage();
    let previousError: string | undefined;
    log.info({ event: 'diagram_update_triggered', newLines: input.newLines.length }, 'diagram_update_triggered');

    for (let attempt = 0; attempt < 2; attempt++) {
      let res;
      try {
        res = await llm.generate({
          system: systemPrompt,
          user: buildUserPrompt({ ...input, previousError }),
        });
      } catch (err) {
        const e = err instanceof LlmError ? err : new LlmError(err instanceof Error ? err.message : String(err), true);
        log.warn({ event: 'diagram_update_failed', reason: 'llm_error', retryable: e.retryable, err: e.message }, 'diagram_update_failed');
        return { status: 'failed', error: e.message, retryable: e.retryable, usage };
      }
      usage = addUsage(usage, res.usage);
      log.info(
        { event: 'llm_call', attempt, latencyMs: res.latencyMs, stopReason: res.stopReason, ...res.usage },
        'llm_call',
      );

      if (!res.output) {
        const retryable = res.stopReason === 'max_tokens';
        log.warn({ event: 'diagram_update_failed', reason: res.stopReason }, 'diagram_update_failed');
        return { status: 'failed', error: `Model returned no usable output (stop reason: ${res.stopReason})`, retryable, usage };
      }

      const out = res.output;
      if (!out.changed || (input.currentMermaid && normalise(out.mermaid) === normalise(input.currentMermaid))) {
        log.info({ event: 'diagram_unchanged' }, 'diagram_unchanged');
        return { status: 'unchanged', summary: out.summary || input.summary, usage };
      }

      const v = await validate(out.mermaid);
      if (v.ok) {
        log.info({ event: 'diagram_updated', changeNote: out.changeNote }, 'diagram_updated');
        return { status: 'updated', mermaid: out.mermaid, changeNote: out.changeNote, summary: out.summary, usage };
      }
      previousError = v.error;
      log.warn(
        { event: 'mermaid_invalid', attempt, error: v.error, source: out.mermaid.slice(0, 500) },
        'mermaid_invalid',
      );
    }
    log.error({ event: 'diagram_update_failed', reason: 'mermaid_invalid' }, 'diagram_update_failed');
    return { status: 'failed', error: `Model produced invalid Mermaid twice: ${previousError}`, retryable: false, usage };
  }
}

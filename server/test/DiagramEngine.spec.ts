import { describe, it, expect } from 'vitest';
import { DiagramEngine } from '../src/diagram/DiagramEngine.js';
import { FakeLlmClient, okResult } from '../src/llm/FakeLlmClient.js';
import { LlmError } from '../src/llm/LlmClient.js';
import { silentLog, OK_DIAGRAM, OK_DIAGRAM_2 } from './helpers.js';

const out = (over = {}) => ({ mermaid: OK_DIAGRAM, changeNote: 'Added gateway', summary: 'sum', changed: true, ...over });
const engine = (llm: FakeLlmClient) => new DiagramEngine({ llm, systemPrompt: 'SYS', log: silentLog });
const input = { currentMermaid: null as string | null, summary: '', newLines: ['A: we need an API gateway for the app'] };

describe('DiagramEngine', () => {
  it('returns updated on the happy path', async () => {
    const llm = new FakeLlmClient([okResult(out())]);
    const r = await engine(llm).update(input);
    expect(r).toMatchObject({ status: 'updated', mermaid: OK_DIAGRAM, changeNote: 'Added gateway', summary: 'sum' });
    expect(llm.requests[0]!.system).toBe('SYS');
    expect(llm.requests[0]!.user).toContain('<new_transcript>');
    expect(llm.requests[0]!.user).toContain('none yet');
  });

  it('returns unchanged when changed=false and adopts the new summary', async () => {
    const llm = new FakeLlmClient([okResult(out({ changed: false, summary: 'new sum', mermaid: OK_DIAGRAM }))]);
    const r = await engine(llm).update({ ...input, currentMermaid: OK_DIAGRAM });
    expect(r).toMatchObject({ status: 'unchanged', summary: 'new sum' });
  });

  it('treats whitespace-only differences as unchanged', async () => {
    const llm = new FakeLlmClient([okResult(out({ mermaid: OK_DIAGRAM.replace('\n  ', '\n      ') }))]);
    const r = await engine(llm).update({ ...input, currentMermaid: OK_DIAGRAM });
    expect(r.status).toBe('unchanged');
  });

  it('retries once on invalid mermaid, with the error in the prompt', async () => {
    const llm = new FakeLlmClient([okResult(out({ mermaid: 'flowchart LR\n a["bad --> b' })), okResult(out({ mermaid: OK_DIAGRAM_2 }))]);
    const r = await engine(llm).update(input);
    expect(r.status).toBe('updated');
    expect(llm.requests).toHaveLength(2);
    expect(llm.requests[0]!.user).not.toContain('<previous_attempt_error>');
    expect(llm.requests[1]!.user).toContain('<previous_attempt_error>');
    // usage is summed across both calls
    expect(r.usage.inputTokens).toBe(200);
  });

  it('fails (non-retryable) after two invalid attempts and keeps the previous diagram', async () => {
    const bad = okResult(out({ mermaid: 'not a diagram' }));
    const llm = new FakeLlmClient([bad, bad]);
    const r = await engine(llm).update({ ...input, currentMermaid: OK_DIAGRAM });
    expect(r).toMatchObject({ status: 'failed', retryable: false });
    expect(llm.requests).toHaveLength(2);
  });

  it('fails on refusal (non-retryable) and max_tokens (retryable)', async () => {
    const refusal = okResult(out(), { output: null, stopReason: 'refusal' });
    expect(await engine(new FakeLlmClient([refusal])).update(input)).toMatchObject({ status: 'failed', retryable: false });
    const mt = okResult(out(), { output: null, stopReason: 'max_tokens' });
    expect(await engine(new FakeLlmClient([mt])).update(input)).toMatchObject({ status: 'failed', retryable: true });
  });

  it('maps LlmError retryability', async () => {
    const r = await engine(new FakeLlmClient([new LlmError('boom', true)])).update(input);
    expect(r).toMatchObject({ status: 'failed', retryable: true, error: 'boom' });
    const r2 = await engine(new FakeLlmClient([new LlmError('auth', false)])).update(input);
    expect(r2).toMatchObject({ status: 'failed', retryable: false });
  });
});

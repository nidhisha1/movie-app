import { describe, it, expect } from 'vitest';
import { DiagramEngine } from '../src/diagram/DiagramEngine.js';
import { FakeLlmClient, okResult } from '../src/llm/FakeLlmClient.js';
import { LlmError } from '../src/llm/LlmClient.js';
import { NoopRedactor, type Redactor } from '../src/redaction/Redactor.js';
import { Session } from '../src/session/Session.js';
import { ReplaySource } from '../src/sources/ReplaySource.js';
import { InMemoryDiagramStore } from '../src/store/DiagramStore.js';
import { NoopChatNotifier } from '../src/webex/ChatNotifier.js';
import type { SseHub } from '../src/push/SseHub.js';
import type { TranscriptSegment } from '../src/types.js';
import { OK_DIAGRAM, OK_DIAGRAM_2, silentLog, waitFor } from './helpers.js';

const seg = (i: number, text: string): TranscriptSegment => ({ speaker: 'A', text, startTime: i * 1000, endTime: i * 1000 + 500, isFinal: true });
const out = (mermaid: string, note: string) => okResult({ mermaid, changeNote: note, summary: `sum:${note}`, changed: true });

function setup(steps: ConstructorParameters<typeof FakeLlmClient>[0], segs: TranscriptSegment[], opts: { redactor?: Redactor; repeatLast?: boolean; speed?: number } = {}) {
  const events: { event: string; data: any }[] = [];
  const hub = { publish: (_id: string, event: string, data: any) => events.push({ event, data }), closeSession: () => undefined } as unknown as SseHub;
  const llm = new FakeLlmClient(steps, opts.repeatLast);
  const store = new InMemoryDiagramStore();
  const source = new ReplaySource({ segments: segs, speed: opts.speed ?? 0 });
  const session = new Session({
    id: 'sess1',
    viewerUrl: 'http://x/s/sess1',
    source,
    engine: new DiagramEngine({ llm, systemPrompt: 'SYS', log: silentLog }),
    store,
    hub,
    redactor: opts.redactor ?? new NoopRedactor(),
    notifier: new NoopChatNotifier(),
    log: silentLog,
    bufferOptions: { intervalMs: 20, maxNewWords: 8, minIntervalMs: 0, minMeaningfulWords: 3 },
    retention: { transcriptAfterEndMs: 0, diagramAfterEndMs: 60_000 },
  });
  return { session, llm, store, events, source };
}

const lines = (n: number, tag = 'w') => seg(n, `we need the ${tag} service to talk to the gateway ${n}`);

describe('Session', () => {
  it('turns segments into a diagram version and publishes it', async () => {
    const { session, store, events } = setup([out(OK_DIAGRAM, 'Added gateway')], [lines(0), lines(1)], { repeatLast: true });
    await session.start();
    await waitFor(() => store.list('sess1').length >= 1);
    expect(store.current('sess1')).toMatchObject({ version: 1, changeNote: 'Added gateway' });
    expect(events.some((e) => e.event === 'diagram' && e.data.version === 1)).toBe(true);
    expect(events.some((e) => e.event === 'transcript')).toBe(true);
    await waitFor(() => session.status.state === 'ended');
    expect(events.some((e) => e.event === 'ended')).toBe(true);
    session.dispose();
  });

  it('ends automatically when the source ends, doing a final flush and purging the transcript', async () => {
    const { session, store, events } = setup([out(OK_DIAGRAM, 'a')], [lines(0)], { repeatLast: true });
    await session.start();
    await waitFor(() => session.status.state === 'ended');
    expect(store.list('sess1').length).toBeGreaterThanOrEqual(1);
    expect(session.snapshot().transcript).toEqual([]); // transcriptAfterEndMs=0 → purged
    expect(events.at(-1)!.event).toBe('ended');
    expect(session.tokenUsage.inputTokens).toBeGreaterThan(0);
    session.dispose();
  });

  it('goes degraded on a retryable LLM error, keeps the lines, and recovers on the next success', async () => {
    // First segment arrives at ~10ms (its flush fails), the second at ~300ms (flush succeeds).
    const first = { ...lines(0, 'first'), endTime: 10 };
    const second = { ...lines(1, 'second'), startTime: 250, endTime: 300 };
    const { session, llm, store, events } = setup([new LlmError('rate limited', true), out(OK_DIAGRAM, 'recovered')], [first, second], { repeatLast: true, speed: 1 });
    await session.start();
    await waitFor(() => store.list('sess1').length >= 1);
    expect(events.some((e) => e.event === 'status' && e.data.state === 'degraded' && /will retry/.test(e.data.message))).toBe(true);
    // The failed batch is kept pending and re-sent on the next interval.
    expect(llm.requests[1]!.user).toContain('first service');
    expect(store.current('sess1')!.changeNote).toBe('recovered');
    await waitFor(() => session.status.state === 'ended');
    session.dispose();
  });

  it('applies the redactor before the engine sees the text', async () => {
    const redactor: Redactor = { redact: async (t) => t.replace(/gateway/g, '[REDACTED]') };
    const { session, llm, store } = setup([out(OK_DIAGRAM, 'a')], [lines(0)], { redactor, repeatLast: true });
    await session.start();
    await waitFor(() => store.list('sess1').length >= 1);
    expect(llm.requests[0]!.user).toContain('[REDACTED]');
    expect(llm.requests[0]!.user).not.toContain('gateway');
    session.dispose();
  });

  it('drops non-final segments', async () => {
    const interim: TranscriptSegment = { ...lines(0), isFinal: false };
    const { session, llm } = setup([out(OK_DIAGRAM, 'a')], [interim], { repeatLast: true });
    await session.start();
    await waitFor(() => session.status.state === 'ended');
    expect(llm.requests).toHaveLength(0);
    session.dispose();
  });

  it('keeps the previous diagram when the update is unchanged', async () => {
    const same = okResult({ mermaid: OK_DIAGRAM, changeNote: 'none', summary: 's', changed: false });
    const { session, store } = setup([out(OK_DIAGRAM_2, 'v1'), same], [lines(0)], { repeatLast: true });
    await session.start();
    await waitFor(() => session.status.state === 'ended');
    expect(store.list('sess1').map((v) => v.version)).toEqual([1]);
    session.dispose();
  });
});

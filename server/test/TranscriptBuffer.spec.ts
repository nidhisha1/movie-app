import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TranscriptBuffer, type FlushPayload } from '../src/buffer/TranscriptBuffer.js';
import type { TranscriptSegment } from '../src/types.js';

const words = (n: number, w = 'service') => Array.from({ length: n }, (_, i) => `${w}${i}`).join(' ');
const seg = (text: string, over: Partial<TranscriptSegment> = {}): TranscriptSegment => ({
  speaker: 'A', text, startTime: 0, endTime: 1, isFinal: true, ...over,
});

describe('TranscriptBuffer', () => {
  let flushes: FlushPayload[];
  let handlerResult: boolean;
  let buf: TranscriptBuffer;

  const make = (over = {}) => {
    buf = new TranscriptBuffer({ intervalMs: 45_000, maxNewWords: 100, minIntervalMs: 20_000, minMeaningfulWords: 12, ...over });
    buf.onFlush(async (p) => { flushes.push(p); return handlerResult; });
    buf.start();
  };

  beforeEach(() => { vi.useFakeTimers(); flushes = []; handlerResult = true; });
  afterEach(() => { buf.stop(); vi.useRealTimers(); });

  it('flushes at the interval', async () => {
    make();
    buf.add(seg(words(20)));
    await vi.advanceTimersByTimeAsync(44_000);
    expect(flushes).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(flushes).toHaveLength(1);
    expect(flushes[0]!.lines).toEqual([`A: ${words(20)}`]);
  });

  it('flushes early at maxNewWords but not before minIntervalMs', async () => {
    make();
    buf.add(seg(words(120)));
    await vi.advanceTimersByTimeAsync(19_000);
    expect(flushes).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(flushes).toHaveLength(1);
  });

  it('never flushes twice within minIntervalMs', async () => {
    make();
    buf.add(seg(words(120)));
    await vi.advanceTimersByTimeAsync(20_500);
    expect(flushes).toHaveLength(1);
    buf.add(seg(words(120)));
    await vi.advanceTimersByTimeAsync(19_000);
    expect(flushes).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(flushes).toHaveLength(2);
  });

  it('skips filler-only/short content and carries it over', async () => {
    make();
    buf.add(seg('um okay yeah right so um uh okay yeah right so'));
    await vi.advanceTimersByTimeAsync(50_000);
    expect(flushes).toHaveLength(0);
    buf.add(seg(words(15)));
    await vi.advanceTimersByTimeAsync(50_000);
    expect(flushes).toHaveLength(1);
    expect(flushes[0]!.lines).toHaveLength(2);
  });

  it('ignores interim segments', async () => {
    make();
    buf.add(seg(words(50), { isFinal: false }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(flushes).toHaveLength(0);
    expect(buf.pendingWords).toBe(0);
  });

  it('does not overlap flushes while one is in flight', async () => {
    let release!: (v: boolean) => void;
    buf = new TranscriptBuffer({ intervalMs: 1000, maxNewWords: 10, minIntervalMs: 0, minMeaningfulWords: 1 });
    buf.onFlush((p) => { flushes.push(p); return new Promise<boolean>((r) => { release = r; }); });
    buf.start();
    buf.add(seg(words(12)));
    await vi.advanceTimersByTimeAsync(1100);
    expect(flushes).toHaveLength(1);
    buf.add(seg(words(12, 'later')));
    await vi.advanceTimersByTimeAsync(5000);
    expect(flushes).toHaveLength(1);
    release(true);
    await vi.advanceTimersByTimeAsync(1100);
    expect(flushes).toHaveLength(2);
    expect(flushes[1]!.lines[0]).toContain('later0');
    release(true);
  });

  it('keeps lines after a retryable failure and includes them next time', async () => {
    make({ intervalMs: 1000, minIntervalMs: 0, minMeaningfulWords: 1 });
    handlerResult = false;
    buf.add(seg(words(15)));
    await vi.advanceTimersByTimeAsync(1100);
    expect(flushes).toHaveLength(1);
    handlerResult = true;
    buf.add(seg(words(15, 'next')));
    await vi.advanceTimersByTimeAsync(1500);
    expect(flushes).toHaveLength(2);
    expect(flushes[1]!.lines).toHaveLength(2);
  });

  it('flushNow ignores timing but still requires meaningful content', async () => {
    make();
    buf.add(seg('um yeah'));
    await buf.flushNow();
    expect(flushes).toHaveLength(0);
    buf.add(seg(words(20)));
    await buf.flushNow();
    expect(flushes).toHaveLength(1);
  });
});

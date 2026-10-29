import { describe, it, expect, vi, afterEach } from 'vitest';
import path from 'node:path';
import { ReplaySource, parseTranscript, resolveReplayPath } from '../src/sources/ReplaySource.js';
import type { TranscriptSegment } from '../src/types.js';

afterEach(() => vi.useRealTimers());

const segs: TranscriptSegment[] = [
  { speaker: 'A', text: 'one', startTime: 0, endTime: 1000, isFinal: true },
  { speaker: 'B', text: 'two', startTime: 1000, endTime: 5000, isFinal: true },
];

describe('parseTranscript', () => {
  it('parses JSON in both shapes', () => {
    expect(parseTranscript(JSON.stringify({ segments: segs }), 'x.json')).toHaveLength(2);
    expect(parseTranscript(JSON.stringify(segs), 'x.json')).toHaveLength(2);
  });
  it('parses plain text with speakers and synthesises timings', () => {
    const out = parseTranscript('Alice: we need a gateway\nthen some more\n', 'x.txt');
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ speaker: 'Alice', text: 'we need a gateway' });
    expect(out[1]!.speaker).toBeUndefined();
    expect(out[1]!.startTime).toBeGreaterThan(out[0]!.endTime - 1);
  });
});

describe('resolveReplayPath', () => {
  it('rejects traversal', () => {
    expect(() => resolveReplayPath('/srv/fixtures', '../etc/passwd')).toThrow();
    expect(resolveReplayPath('/srv/fixtures', 'transcripts/a.json')).toBe(path.join('/srv/fixtures', 'transcripts/a.json'));
  });
});

describe('ReplaySource', () => {
  it('emits segments scaled by speed then ended', async () => {
    vi.useFakeTimers();
    const src = new ReplaySource({ segments: segs, speed: 2 });
    const got: string[] = [];
    let ended = '';
    src.on('segment', (s) => got.push(s.text));
    src.on('ended', (r) => { ended = r; });
    await src.start();
    await vi.advanceTimersByTimeAsync(499);
    expect(got).toEqual([]);
    await vi.advanceTimersByTimeAsync(2);
    expect(got).toEqual(['one']);
    await vi.advanceTimersByTimeAsync(2000);
    expect(got).toEqual(['one', 'two']);
    expect(ended).toBe('replay-complete');
  });
  it('speed 0 is immediate and stop cancels', async () => {
    vi.useFakeTimers();
    const src = new ReplaySource({ segments: segs, speed: 1 });
    const got: string[] = [];
    src.on('segment', (s) => got.push(s.text));
    await src.start();
    await src.stop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(got).toEqual([]);
  });
});

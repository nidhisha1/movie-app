import fs from 'node:fs';
import path from 'node:path';
import { BaseSource } from './TranscriptSource.js';
import type { TranscriptSegment } from '../types.js';

export interface Scheduler {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}
const realScheduler: Scheduler = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
};

const WORDS_PER_MS = 150 / 60_000;

export function parseTranscript(content: string, fileName: string): TranscriptSegment[] {
  if (fileName.endsWith('.json')) {
    const data = JSON.parse(content);
    const segs: any[] = Array.isArray(data) ? data : data.segments;
    if (!Array.isArray(segs)) throw new Error('Transcript JSON must be an array or {segments: []}');
    return segs.map((s) => ({
      speaker: s.speaker,
      text: String(s.text),
      startTime: Number(s.startTime),
      endTime: Number(s.endTime),
      isFinal: s.isFinal ?? true,
    }));
  }
  // Plain text: one utterance per line, optional "Speaker: text" prefix.
  const out: TranscriptSegment[] = [];
  let t = 0;
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const m = /^([A-Za-z][\w .'-]{0,40}):\s+(.*)$/.exec(trimmed);
    const text = m ? m[2]! : trimmed;
    const words = text.split(/\s+/).length;
    const dur = Math.max(1000, Math.round(words / WORDS_PER_MS));
    out.push({ speaker: m?.[1], text, startTime: t, endTime: t + dur, isFinal: true });
    t += dur + 300;
  }
  return out;
}

/** Resolve `file` inside `baseDir`, rejecting traversal. */
export function resolveReplayPath(baseDir: string, file: string): string {
  const root = path.resolve(baseDir);
  const resolved = path.resolve(root, file);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error('Replay file must be inside the replay directory');
  }
  return resolved;
}

export interface ReplayOptions {
  /** Absolute path (already validated) or inline segments. */
  filePath?: string;
  segments?: TranscriptSegment[];
  /** 1 = real time, 0 = as fast as possible */
  speed: number;
  scheduler?: Scheduler;
}

export class ReplaySource extends BaseSource {
  readonly type = 'replay';
  private timers: unknown[] = [];
  private stopped = false;
  private readonly sched: Scheduler;

  constructor(private readonly opts: ReplayOptions) {
    super();
    this.sched = opts.scheduler ?? realScheduler;
  }

  async start(): Promise<void> {
    const segments = this.opts.segments ?? parseTranscript(fs.readFileSync(this.opts.filePath!, 'utf8'), this.opts.filePath!);
    segments.sort((a, b) => a.startTime - b.startTime);
    const speed = this.opts.speed;
    const delayFor = (ms: number) => (speed <= 0 ? 0 : ms / speed);
    segments.forEach((seg, i) => {
      const h = this.sched.setTimeout(() => {
        if (this.stopped) return;
        this.emitSegment(seg);
        if (i === segments.length - 1) this.emitEnded('replay-complete');
      }, speed <= 0 ? 0 : delayFor(seg.endTime));
      this.timers.push(h);
    });
    if (segments.length === 0) this.sched.setTimeout(() => this.emitEnded('replay-complete'), 0);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    for (const h of this.timers) this.sched.clearTimeout(h);
    this.timers = [];
  }
}

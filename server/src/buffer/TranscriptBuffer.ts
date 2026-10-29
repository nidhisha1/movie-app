import type { TranscriptSegment } from '../types.js';
import type { Scheduler } from '../sources/ReplaySource.js';

export interface BufferOptions {
  intervalMs: number;
  maxNewWords: number;
  minIntervalMs: number;
  minMeaningfulWords: number;
  now?: () => number;
  scheduler?: Scheduler;
}

export interface FlushPayload { lines: string[]; fromTime: number; toTime: number }
/** Resolve with `true` when lines were consumed (success or definitive failure); `false` to keep them pending (retryable). */
export type FlushHandler = (payload: FlushPayload) => Promise<boolean>;

const FILLER = new Set(['um', 'uh', 'okay', 'ok', 'yeah', 'right', 'so', 'hmm', 'mm', 'like', 'well', 'yep', 'yes', 'no']);
const realScheduler: Scheduler = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
};

const wordsOf = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}'\s-]/gu, ' ').split(/\s+/).filter(Boolean);

export class TranscriptBuffer {
  private pending: { line: string; words: number; meaningful: number; start: number; end: number }[] = [];
  private handler: FlushHandler | null = null;
  private lastFlushAt: number;
  private inFlight = false;
  private timer: unknown = null;
  private running = false;
  private readonly now: () => number;
  private readonly sched: Scheduler;

  constructor(private readonly o: BufferOptions) {
    this.now = o.now ?? Date.now;
    this.sched = o.scheduler ?? realScheduler;
    this.lastFlushAt = this.now();
  }

  onFlush(h: FlushHandler) { this.handler = h; }

  start() {
    this.running = true;
    this.lastFlushAt = this.now();
    this.schedule();
  }

  stop() {
    this.running = false;
    if (this.timer !== null) this.sched.clearTimeout(this.timer);
    this.timer = null;
  }

  add(seg: TranscriptSegment) {
    if (!seg.isFinal) return;
    const text = seg.text.trim();
    if (!text) return;
    const ws = wordsOf(text);
    this.pending.push({
      line: seg.speaker ? `${seg.speaker}: ${text}` : text,
      words: ws.length,
      meaningful: ws.filter((w) => !FILLER.has(w)).length,
      start: seg.startTime,
      end: seg.endTime,
    });
    if (this.running) this.schedule();
  }

  get pendingWords() { return this.pending.reduce((n, p) => n + p.words, 0); }
  private get pendingMeaningful() { return this.pending.reduce((n, p) => n + p.meaningful, 0); }

  /** Compute when the next flush is due and (re)arm the timer. */
  private schedule() {
    if (!this.running || this.inFlight) return;
    if (this.timer !== null) this.sched.clearTimeout(this.timer);
    this.timer = null;
    if (this.pending.length === 0) {
      // Still wake at the interval so we never drift; nothing to do until text arrives.
      return;
    }
    const now = this.now();
    const intervalDue = this.lastFlushAt + this.o.intervalMs;
    const wordsDue = this.pendingWords >= this.o.maxNewWords ? now : Infinity;
    const earliest = this.lastFlushAt + this.o.minIntervalMs;
    const due = Math.max(Math.min(intervalDue, wordsDue), earliest);
    this.timer = this.sched.setTimeout(() => { this.timer = null; void this.tick(); }, Math.max(0, due - now));
  }

  private async tick() {
    if (!this.running) return;
    await this.flush(false);
  }

  /** Used on session stop: ignores timing but still requires meaningful content. */
  async flushNow(): Promise<void> {
    await this.flush(true);
  }

  private async flush(force: boolean) {
    if (!this.handler || this.inFlight) return;
    if (this.pending.length === 0) return;
    if (this.pendingMeaningful < this.o.minMeaningfulWords) {
      // Carry over; try again after the next interval.
      if (!force) {
        this.lastFlushAt = this.now();
        this.schedule();
      }
      return;
    }
    this.inFlight = true;
    const batch = this.pending;
    this.pending = [];
    this.lastFlushAt = this.now();
    let consumed = true;
    try {
      consumed = await this.handler({
        lines: batch.map((b) => b.line),
        fromTime: batch[0]!.start,
        toTime: batch[batch.length - 1]!.end,
      });
    } catch {
      consumed = true; // definitive failure: drop to avoid unbounded growth
    } finally {
      this.inFlight = false;
    }
    if (!consumed) this.pending = [...batch, ...this.pending];
    this.schedule();
  }
}

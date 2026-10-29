import type { Logger } from 'pino';
import { TranscriptBuffer, type BufferOptions, type FlushPayload } from '../buffer/TranscriptBuffer.js';
import type { DiagramEngine } from '../diagram/DiagramEngine.js';
import type { Redactor } from '../redaction/Redactor.js';
import type { DiagramStore } from '../store/DiagramStore.js';
import type { SseHub } from '../push/SseHub.js';
import type { TranscriptSource } from '../sources/TranscriptSource.js';
import type { ChatNotifier } from '../webex/ChatNotifier.js';
import { addUsage, emptyUsage, type DiagramVersion, type SessionState, type SessionStatus, type TokenUsage, type TranscriptSegment } from '../types.js';

export interface SessionDeps {
  id: string;
  viewerUrl: string;
  source: TranscriptSource;
  engine: DiagramEngine;
  store: DiagramStore;
  hub: SseHub;
  redactor: Redactor;
  notifier: ChatNotifier;
  log: Logger;
  bufferOptions: Omit<BufferOptions, 'now' | 'scheduler'> & Partial<Pick<BufferOptions, 'now' | 'scheduler'>>;
  retention: { transcriptAfterEndMs: number; diagramAfterEndMs: number };
  onFinished?: (id: string) => void;
}

export interface SessionSnapshot {
  status: SessionStatus;
  version: DiagramVersion | null;
  versionCount: number;
  transcript: string[];
  tokenUsage: TokenUsage;
}

const MAX_TRANSCRIPT_LINES = 500;
const SNAPSHOT_TRANSCRIPT_LINES = 50;
const FINAL_FLUSH_TIMEOUT_MS = 90_000;

export class Session {
  readonly id: string;
  readonly viewerUrl: string;
  private readonly buffer: TranscriptBuffer;
  private state: SessionState = 'starting';
  private message: string | undefined;
  private lastUpdatedAt: string | undefined;
  private summary = '';
  private transcript: string[] = [];
  private usage: TokenUsage = emptyUsage();
  private inflight: Promise<unknown> | null = null;
  private stopping: Promise<void> | null = null;
  private timers: NodeJS.Timeout[] = [];

  constructor(private readonly d: SessionDeps) {
    this.id = d.id;
    this.viewerUrl = d.viewerUrl;
    this.buffer = new TranscriptBuffer(d.bufferOptions);
    this.buffer.onFlush((p) => this.handleFlush(p));

    d.source.on('segment', (seg) => this.onSegment(seg));
    d.source.on('ended', (reason) => { void this.stop(reason); });
    d.source.on('error', (err) => {
      d.log.warn({ event: 'source_error', err: err.message }, 'source_error');
      this.setStatus('degraded', `Transcript source error: ${err.message}`);
    });
  }

  get status(): SessionStatus {
    return {
      state: this.state,
      ...(this.message ? { message: this.message } : {}),
      ...(this.lastUpdatedAt ? { lastUpdatedAt: this.lastUpdatedAt } : {}),
      sourceType: this.d.source.type,
    };
  }

  get tokenUsage() { return this.usage; }

  snapshot(): SessionSnapshot {
    const versions = this.d.store.list(this.id);
    return {
      status: this.status,
      version: this.d.store.current(this.id) ?? null,
      versionCount: versions.length,
      transcript: this.transcript.slice(-SNAPSHOT_TRANSCRIPT_LINES),
      tokenUsage: this.usage,
    };
  }

  async start(): Promise<void> {
    this.d.log.info({ event: 'session_started', source: this.d.source.type }, 'session_started');
    this.buffer.start();
    await this.d.source.start();
    this.setStatus('live');
    try {
      await this.d.notifier.notifySessionStarted({ sessionId: this.id, viewerUrl: this.viewerUrl });
    } catch (err) {
      this.d.log.warn({ event: 'notify_failed', err: (err as Error).message }, 'notify_failed');
    }
  }

  stop(reason = 'manual'): Promise<void> {
    this.stopping ??= this.doStop(reason);
    return this.stopping;
  }

  private async doStop(reason: string) {
    this.d.log.info({ event: 'session_stopping', reason }, 'session_stopping');
    this.buffer.stop();
    try { await this.d.source.stop(); } catch (err) { this.d.log.warn({ err: (err as Error).message }, 'source_stop_failed'); }
    await this.inflight?.catch(() => undefined);
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      this.buffer.flushNow().catch(() => undefined),
      new Promise<void>((r) => { timer = setTimeout(r, FINAL_FLUSH_TIMEOUT_MS); }),
    ]);
    clearTimeout(timer);
    this.state = 'ended';
    this.message = undefined;
    this.d.hub.publish(this.id, 'status', this.status);
    this.d.hub.publish(this.id, 'ended', { reason });
    this.d.hub.closeSession(this.id);
    this.d.log.info({ event: 'session_ended', reason, tokenUsage: this.usage, versions: this.d.store.list(this.id).length }, 'session_ended');

    const purgeTranscript = () => { this.transcript = []; this.summary = ''; };
    if (this.d.retention.transcriptAfterEndMs <= 0) purgeTranscript();
    else this.later(purgeTranscript, this.d.retention.transcriptAfterEndMs);
    this.later(() => { this.d.store.delete(this.id); this.d.onFinished?.(this.id); }, this.d.retention.diagramAfterEndMs);
  }

  /** Cancel pending purge timers (tests / shutdown). */
  dispose() { for (const t of this.timers) clearTimeout(t); this.timers = []; }

  private later(fn: () => void, ms: number) {
    const t = setTimeout(fn, ms);
    t.unref?.();
    this.timers.push(t);
  }

  private onSegment(seg: TranscriptSegment) {
    if (!seg.isFinal) return; // only final segments reach the engine
    const line = seg.speaker ? `${seg.speaker}: ${seg.text}` : seg.text;
    this.transcript.push(line);
    if (this.transcript.length > MAX_TRANSCRIPT_LINES) this.transcript.splice(0, this.transcript.length - MAX_TRANSCRIPT_LINES);
    this.d.hub.publish(this.id, 'transcript', { lines: [line] });
    this.buffer.add(seg);
  }

  private setStatus(state: SessionState, message?: string) {
    this.state = state;
    this.message = message;
    this.d.hub.publish(this.id, 'status', this.status);
  }

  private handleFlush(payload: FlushPayload): Promise<boolean> {
    const p = this.runUpdate(payload);
    this.inflight = p;
    return p;
  }

  private async runUpdate(payload: FlushPayload): Promise<boolean> {
    this.setStatus('updating');
    const lines = await Promise.all(payload.lines.map((l) => this.d.redactor.redact(l)));
    const current = this.d.store.current(this.id)?.mermaid ?? null;
    const res = await this.d.engine.update({ currentMermaid: current, summary: this.summary, newLines: lines });
    this.usage = addUsage(this.usage, res.usage);
    this.d.log.info({ event: 'usage_total', ...this.usage }, 'usage_total');

    if (res.status === 'updated') {
      this.summary = res.summary;
      const v = this.d.store.append(this.id, { mermaid: res.mermaid, changeNote: res.changeNote, tokenUsage: res.usage });
      this.lastUpdatedAt = v.createdAt;
      this.d.hub.publish(this.id, 'diagram', v);
      this.setStatus('live');
      return true;
    }
    if (res.status === 'unchanged') {
      this.summary = res.summary;
      this.setStatus('live');
      return true;
    }
    this.setStatus('degraded', res.retryable ? `Update failed, will retry: ${res.error}` : `Update failed: ${res.error}`);
    return !res.retryable;
  }
}

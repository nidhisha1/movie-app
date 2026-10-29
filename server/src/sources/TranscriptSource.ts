import { EventEmitter } from 'node:events';
import type { TranscriptSegment } from '../types.js';

export interface TranscriptSource {
  readonly type: string;
  start(): Promise<void>;
  stop(): Promise<void>;
  on(ev: 'segment', cb: (s: TranscriptSegment) => void): this;
  on(ev: 'ended', cb: (reason: string) => void): this;
  on(ev: 'error', cb: (err: Error) => void): this;
}

/** Typed emitter base for adapters. Deliberately free of any vendor specifics. */
export abstract class BaseSource extends EventEmitter implements TranscriptSource {
  abstract readonly type: string;
  abstract start(): Promise<void>;
  abstract stop(): Promise<void>;
  protected emitSegment(s: TranscriptSegment) { this.emit('segment', s); }
  protected emitEnded(reason: string) { this.emit('ended', reason); }
  protected emitError(err: Error) { this.emit('error', err); }
  override on(ev: 'segment', cb: (s: TranscriptSegment) => void): this;
  override on(ev: 'ended', cb: (reason: string) => void): this;
  override on(ev: 'error', cb: (err: Error) => void): this;
  override on(ev: string, cb: (...args: any[]) => void): this { return super.on(ev, cb); }
}

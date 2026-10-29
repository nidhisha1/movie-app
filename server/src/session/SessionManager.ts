import crypto from 'node:crypto';
import type { Logger } from 'pino';
import type { Config } from '../config.js';
import type { DiagramEngine } from '../diagram/DiagramEngine.js';
import { sessionLogger } from '../logger.js';
import type { Redactor } from '../redaction/Redactor.js';
import type { SseHub } from '../push/SseHub.js';
import type { TranscriptSource } from '../sources/TranscriptSource.js';
import { createSource } from '../sources/index.js';
import type { DiagramStore } from '../store/DiagramStore.js';
import type { SourceSpec } from '../types.js';
import type { ChatNotifier } from '../webex/ChatNotifier.js';
import { Session } from './Session.js';

export class TooManySessionsError extends Error {}

export interface SessionManagerDeps {
  config: Config;
  /** Builds an engine per session (so tests can inject one). */
  engineFactory: (log: Logger) => DiagramEngine;
  store: DiagramStore;
  hub: SseHub;
  redactor: Redactor;
  notifier: ChatNotifier;
  sourceFactory?: (spec: SourceSpec) => TranscriptSource;
  baseDir?: string;
}

export class SessionManager {
  private readonly sessions = new Map<string, Session>();
  constructor(private readonly d: SessionManagerDeps) {}

  async create(spec: SourceSpec): Promise<Session> {
    const active = [...this.sessions.values()].filter((s) => s.status.state !== 'ended').length;
    if (active >= this.d.config.server.maxConcurrentSessions) throw new TooManySessionsError('Too many concurrent sessions');
    const source = (this.d.sourceFactory ?? ((s) => createSource(s, { config: this.d.config, baseDir: this.d.baseDir })))(spec);
    const id = crypto.randomBytes(16).toString('base64url');
    const cfg = this.d.config;
    const log = sessionLogger(id);
    const session = new Session({
      id,
      viewerUrl: `${cfg.server.publicBaseUrl.replace(/\/$/, '')}/s/${id}`,
      source,
      engine: this.d.engineFactory(log),
      store: this.d.store,
      hub: this.d.hub,
      redactor: this.d.redactor,
      notifier: this.d.notifier,
      log,
      bufferOptions: cfg.buffer,
      retention: cfg.retention,
      onFinished: (sid) => this.sessions.delete(sid),
    });
    this.sessions.set(id, session);
    try {
      await session.start();
    } catch (err) {
      this.sessions.delete(id);
      throw err;
    }
    return session;
  }

  get(id: string) { return this.sessions.get(id); }
  list() { return [...this.sessions.values()]; }
  async stop(id: string) { await this.sessions.get(id)?.stop('manual'); }
  async stopAll() { await Promise.all(this.list().map((s) => s.stop('shutdown'))); }
}

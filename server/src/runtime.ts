import path from 'node:path';
import type { Config } from './config.js';
import { DiagramEngine } from './diagram/DiagramEngine.js';
import { loadSystemPrompt } from './diagram/promptBuilder.js';
import { createLlmClient } from './llm/index.js';
import type { LlmClient } from './llm/LlmClient.js';
import { rootLogger } from './logger.js';
import { SseHub } from './push/SseHub.js';
import { createRedactor } from './redaction/Redactor.js';
import { SessionManager } from './session/SessionManager.js';
import type { TranscriptSource } from './sources/TranscriptSource.js';
import { InMemoryDiagramStore, type DiagramStore } from './store/DiagramStore.js';
import type { SourceSpec } from './types.js';
import { NoopChatNotifier, type ChatNotifier } from './webex/ChatNotifier.js';

export interface Runtime {
  config: Config;
  sessions: SessionManager;
  hub: SseHub;
  store: DiagramStore;
  baseDir: string;
}

export interface RuntimeOverrides {
  llm?: LlmClient;
  systemPrompt?: string;
  store?: DiagramStore;
  notifier?: ChatNotifier;
  sourceFactory?: (spec: SourceSpec) => TranscriptSource;
  baseDir?: string;
  validate?: (src: string) => Promise<{ ok: true } | { ok: false; error: string }>;
}

export function createRuntime(config: Config, o: RuntimeOverrides = {}): Runtime {
  const baseDir = o.baseDir ?? process.cwd();
  const store = o.store ?? new InMemoryDiagramStore();
  const hub = new SseHub();
  const systemPrompt =
    o.systemPrompt ??
    loadSystemPrompt(
      {
        promptFile: path.resolve(baseDir, config.diagram.promptFile),
        conventionsFile: config.diagram.conventionsFile ? path.resolve(baseDir, config.diagram.conventionsFile) : null,
      },
      config.diagram.defaultType,
    );
  const llm = o.llm ?? createLlmClient(config.llm);
  const sessions = new SessionManager({
    config,
    engineFactory: () => new DiagramEngine({ llm, systemPrompt, log: rootLogger, validate: o.validate }),
    store,
    hub,
    redactor: createRedactor(config.redaction.provider),
    notifier: o.notifier ?? new NoopChatNotifier(),
    sourceFactory: o.sourceFactory,
    baseDir,
  });
  return { config, sessions, hub, store, baseDir };
}

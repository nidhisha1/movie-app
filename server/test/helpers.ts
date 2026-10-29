import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pino } from 'pino';
import { loadConfig, type Config } from '../src/config.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const silentLog = pino({ level: 'silent' });

export function testConfig(over: Partial<{ buffer: Partial<Config['buffer']>; server: Partial<Config['server']>; retention: Partial<Config['retention']> }> = {}): Config {
  const cfg = loadConfig({ file: path.join(ROOT, 'config.yaml'), env: {} });
  return {
    ...cfg,
    buffer: { ...cfg.buffer, intervalMs: 30, minIntervalMs: 0, minMeaningfulWords: 3, maxNewWords: 8, ...over.buffer },
    server: { ...cfg.server, ...over.server },
    retention: { ...cfg.retention, transcriptAfterEndMs: 0, ...over.retention },
  };
}

export async function waitFor(cond: () => boolean, timeoutMs = 3000, stepMs = 10) {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, stepMs));
  }
}

export const OK_DIAGRAM = 'flowchart LR\n  app["App"] --> gw["API Gateway"]';
export const OK_DIAGRAM_2 = 'flowchart LR\n  app["App"] --> gw["API Gateway"]\n  gw --> auth["Auth Service"]';

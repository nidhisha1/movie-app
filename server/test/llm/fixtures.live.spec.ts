/**
 * Runs the two fixture transcripts through the real model. Costs real tokens, so it only runs via
 * `npm run test:llm` and only when ANTHROPIC_API_KEY is set (or llm.provider=bedrock with AWS credentials).
 * To simulate the 45 s buffer deterministically, the transcript is fed to the engine in fixed-size batches.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../../src/config.js';
import { DiagramEngine } from '../../src/diagram/DiagramEngine.js';
import { loadSystemPrompt } from '../../src/diagram/promptBuilder.js';
import { createLlmClient } from '../../src/llm/index.js';
import { addUsage, emptyUsage, type TranscriptSegment } from '../../src/types.js';
import { silentLog, ROOT } from '../helpers.js';
import { checkExpected, idStability, type Expected } from '../graphAssert.js';

const enabled = Boolean(process.env.ANTHROPIC_API_KEY) || process.env.LLM_PROVIDER === 'bedrock';
const RUNS = Number(process.env.LLM_TEST_RUNS ?? 2);
const BATCH = Number(process.env.LLM_TEST_BATCH ?? 8);
const MAX_CALL_MS = 60_000;

const config = loadConfig({ file: path.join(ROOT, 'config.yaml'), env: process.env });
const systemPrompt = loadSystemPrompt({ promptFile: path.join(ROOT, config.diagram.promptFile), conventionsFile: null }, config.diagram.defaultType);

async function runFixture(name: string) {
  const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures/transcripts', name), 'utf8')) as { segments: TranscriptSegment[]; expected: Expected };
  const engine = new DiagramEngine({ llm: createLlmClient(config.llm), systemPrompt, log: silentLog });
  let mermaid: string | null = null;
  let summary = '';
  let usage = emptyUsage();
  const stability: number[] = [];
  const latencies: number[] = [];
  let failures = 0;
  for (let i = 0; i < doc.segments.length; i += BATCH) {
    const lines = doc.segments.slice(i, i + BATCH).map((s) => `${s.speaker}: ${s.text}`);
    const t0 = Date.now();
    const res = await engine.update({ currentMermaid: mermaid, summary, newLines: lines });
    latencies.push(Date.now() - t0);
    usage = addUsage(usage, res.usage);
    if (res.status === 'failed') { failures++; continue; }
    summary = res.summary;
    if (res.status === 'updated') {
      if (mermaid && !/remov|renam|replac|drop|instead|correct/i.test(res.changeNote)) stability.push(idStability(mermaid, res.mermaid));
      mermaid = res.mermaid;
    }
  }
  return { mermaid, expected: doc.expected, usage, stability, latencies, failures };
}

describe.skipIf(!enabled)('live model on fixtures', () => {
  for (const name of ['mobile-banking.json', 'corrections-kafka.json']) {
    for (let run = 1; run <= RUNS; run++) {
      it(`${name} (run ${run}/${RUNS})`, { timeout: 15 * 60_000 }, async () => {
        const r = await runFixture(name);
        // Report numbers instead of hiding variance.
        console.log(`[${name} #${run}] versions ok, failures=${r.failures}, tokens=${JSON.stringify(r.usage)}, maxLatency=${Math.max(...r.latencies)}ms, minIdStability=${r.stability.length ? Math.min(...r.stability).toFixed(2) : 'n/a'}`);
        console.log(r.mermaid);
        expect(r.mermaid, 'model produced a diagram').toBeTruthy();
        expect(checkExpected(r.mermaid!, r.expected)).toEqual([]);
        expect(r.failures).toBe(0);
        expect(Math.max(...r.latencies)).toBeLessThan(MAX_CALL_MS);
        // Incremental updates: node IDs must be stable unless the change note says something was removed/renamed.
        if (r.stability.length) {
          const avg = r.stability.reduce((a, b) => a + b, 0) / r.stability.length;
          expect(avg).toBeGreaterThanOrEqual(0.8);
        }
      });
    }
  }
});

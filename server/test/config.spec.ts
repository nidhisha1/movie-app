import { describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { loadConfig } from '../src/config.js';
import { ROOT } from './helpers.js';

describe('loadConfig', () => {
  it('applies defaults when the file is missing', () => {
    const c = loadConfig({ file: '/nonexistent.yaml', env: {} });
    expect(c.llm.model).toBe('claude-sonnet-5-5');
    expect(c.buffer.intervalMs).toBe(45_000);
    expect(c.server.port).toBe(8080);
  });
  it('loads the repo config.yaml', () => {
    const c = loadConfig({ file: path.join(ROOT, 'config.yaml'), env: {} });
    expect(c.llm.provider).toBe('anthropic');
    expect(c.buffer.minIntervalMs).toBe(20_000);
  });
  it('env vars override file values', () => {
    const c = loadConfig({ file: path.join(ROOT, 'config.yaml'), env: { PORT: '9999', LLM_MODEL: 'x', BUFFER_INTERVAL_MS: '1000' } });
    expect(c.server.port).toBe(9999);
    expect(c.llm.model).toBe('x');
    expect(c.buffer.intervalMs).toBe(1000);
  });
  it('fails fast on invalid config', () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-')), 'c.yaml');
    fs.writeFileSync(f, 'buffer:\n  intervalMs: -5\n');
    expect(() => loadConfig({ file: f, env: {} })).toThrow(/Invalid configuration/);
  });
  it('bedrock requires awsRegion', () => {
    expect(() => loadConfig({ file: '/nonexistent.yaml', env: { LLM_PROVIDER: 'bedrock' } })).toThrow(/awsRegion/);
    const ok = loadConfig({ file: '/nonexistent.yaml', env: { LLM_PROVIDER: 'bedrock', AWS_REGION: 'eu-west-1' } });
    expect(ok.llm.awsRegion).toBe('eu-west-1');
  });
});

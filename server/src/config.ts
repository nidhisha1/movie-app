import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';

const ConfigSchema = z
  .object({
    server: z
      .object({
        port: z.number().int().default(8080),
        publicBaseUrl: z.string().default('http://localhost:8080'),
        frameAncestors: z.array(z.string()).default(["'self'"]),
        maxConcurrentSessions: z.number().int().positive().default(3),
      })
      .prefault({}),
    buffer: z
      .object({
        intervalMs: z.number().int().positive().default(45_000),
        maxNewWords: z.number().int().positive().default(150),
        minIntervalMs: z.number().int().nonnegative().default(20_000),
        minMeaningfulWords: z.number().int().nonnegative().default(12),
      })
      .prefault({}),
    llm: z
      .object({
        provider: z.enum(['anthropic', 'bedrock', 'fake']).default('anthropic'),
        model: z.string().default('claude-sonnet-5-5'),
        baseUrl: z.string().nullable().default(null),
        awsRegion: z.string().nullable().default(null),
        maxTokens: z.number().int().positive().default(8000),
        effort: z.enum(['low', 'medium', 'high']).default('medium'),
        refusalFallback: z.boolean().default(true),
        timeoutMs: z.number().int().positive().default(60_000),
      })
      .prefault({}),
    diagram: z
      .object({
        promptFile: z.string().default('prompts/diagram-system.md'),
        conventionsFile: z.string().nullable().default(null),
        defaultType: z.string().default('flowchart LR'),
      })
      .prefault({}),
    retention: z
      .object({
        transcriptAfterEndMs: z.number().int().nonnegative().default(0),
        diagramAfterEndMs: z.number().int().nonnegative().default(86_400_000),
      })
      .prefault({}),
    redaction: z.object({ provider: z.enum(['noop']).default('noop') }).prefault({}),
    replay: z
      .object({ defaultSpeed: z.number().nonnegative().default(1), dir: z.string().default('fixtures') })
      .prefault({}),
  })
  .superRefine((cfg, ctx) => {
    if (cfg.llm.provider === 'bedrock' && !cfg.llm.awsRegion) {
      ctx.addIssue({ code: 'custom', path: ['llm', 'awsRegion'], message: 'awsRegion is required when llm.provider=bedrock' });
    }
  });

export type Config = z.infer<typeof ConfigSchema>;

type Env = Record<string, string | undefined>;

/** Env var overrides: name -> [path, coercion]. Secrets are never read into config. */
const ENV_MAP: Record<string, [string[], (v: string) => unknown]> = {
  PORT: [['server', 'port'], Number],
  PUBLIC_BASE_URL: [['server', 'publicBaseUrl'], String],
  MAX_CONCURRENT_SESSIONS: [['server', 'maxConcurrentSessions'], Number],
  BUFFER_INTERVAL_MS: [['buffer', 'intervalMs'], Number],
  BUFFER_MIN_INTERVAL_MS: [['buffer', 'minIntervalMs'], Number],
  BUFFER_MAX_NEW_WORDS: [['buffer', 'maxNewWords'], Number],
  BUFFER_MIN_MEANINGFUL_WORDS: [['buffer', 'minMeaningfulWords'], Number],
  LLM_PROVIDER: [['llm', 'provider'], String],
  LLM_MODEL: [['llm', 'model'], String],
  LLM_BASE_URL: [['llm', 'baseUrl'], String],
  AWS_REGION: [['llm', 'awsRegion'], String],
  LLM_EFFORT: [['llm', 'effort'], String],
};

function setPath(obj: Record<string, any>, p: string[], value: unknown) {
  let cur = obj;
  for (const k of p.slice(0, -1)) cur = (cur[k] ??= {});
  cur[p[p.length - 1]!] = value;
}

export function loadConfig(opts: { file?: string; env?: Env } = {}): Config {
  const env = opts.env ?? process.env;
  const file = opts.file ?? path.resolve(process.cwd(), env.CONFIG_FILE ?? 'config.yaml');
  const raw: Record<string, any> = fs.existsSync(file) ? (parse(fs.readFileSync(file, 'utf8')) ?? {}) : {};
  for (const [name, [p, coerce]] of Object.entries(ENV_MAP)) {
    const v = env[name];
    if (v !== undefined && v !== '') setPath(raw, p, coerce(v));
  }
  const result = ConfigSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

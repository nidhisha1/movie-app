import 'dotenv/config';
import path from 'node:path';
import { loadConfig } from './config.js';
import { buildApp } from './http/app.js';
import { rootLogger } from './logger.js';
import { createRuntime } from './runtime.js';

async function main() {
  const config = loadConfig();
  // When started from `server/` (npm workspace), resolve project files from the repo root.
  const baseDir = process.env.PROJECT_ROOT ?? path.resolve(process.cwd(), process.cwd().endsWith(`${path.sep}server`) ? '..' : '.');
  const rt = createRuntime(config, { baseDir });
  const app = await buildApp(rt);
  await app.listen({ port: config.server.port, host: '0.0.0.0' });
  rootLogger.info({ port: config.server.port, provider: config.llm.provider, model: config.llm.model }, 'server_started');

  const shutdown = async () => {
    rootLogger.info('shutting down');
    await rt.sessions.stopAll();
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  rootLogger.error({ err: err instanceof Error ? err.message : String(err) }, 'fatal');
  process.exit(1);
});

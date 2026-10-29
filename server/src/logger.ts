import pino, { type Logger } from 'pino';

export const rootLogger: Logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.VITEST ? 'silent' : 'info'),
});

export const sessionLogger = (sessionId: string): Logger => rootLogger.child({ sessionId });

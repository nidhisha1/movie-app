import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import { z } from 'zod';
import { allowAllViewers, makeAdminAuth, type ViewerAuth } from '../auth/viewerAuth.js';
import { rootLogger } from '../logger.js';
import { SseHub } from '../push/SseHub.js';
import type { Runtime } from '../runtime.js';
import { TooManySessionsError } from '../session/SessionManager.js';
import { InvalidSourceError, SourceUnavailableError } from '../sources/index.js';

export interface AppOptions {
  viewerAuth?: ViewerAuth;
  adminAuth?: ViewerAuth;
  webDist?: string;
}

const SourceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('replay'), file: z.string().min(1), speed: z.number().min(0).max(100).optional() }),
  z.object({ type: z.literal('mic') }),
  z.object({ type: z.literal('recall'), meetingUrl: z.string().url() }),
]);
const CreateBody = z.object({ source: SourceSchema });

function listFixtures(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(json|txt)$/.test(e.name)) out.push(path.relative(dir, p).split(path.sep).join('/'));
    }
  };
  walk(dir);
  return out.sort();
}

export async function buildApp(rt: Runtime, opts: AppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ loggerInstance: rootLogger.child({ component: 'http' }), disableRequestLogging: true }) as unknown as FastifyInstance;
  const viewerAuth = opts.viewerAuth ?? allowAllViewers;
  const adminAuth = opts.adminAuth ?? makeAdminAuth(process.env.ADMIN_TOKEN);
  const { sessions, hub, store, config } = rt;

  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "font-src 'self' data:",
    `frame-ancestors ${config.server.frameAncestors.join(' ')}`,
  ].join('; ');
  // Note: no X-Frame-Options header; frame-ancestors governs embedding (needed for Webex Embedded Apps).
  app.addHook('onRequest', async (_req, reply) => {
    reply.header('Content-Security-Policy', csp);
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
  });

  const requireAdmin = async (req: FastifyRequest, reply: FastifyReply) => {
    if (!(await adminAuth(req))) return reply.code(401).send({ error: 'unauthorized' });
  };
  const requireViewer = async (req: FastifyRequest, reply: FastifyReply) => {
    if (!(await viewerAuth(req))) return reply.code(401).send({ error: 'unauthorized' });
  };
  const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'not found' });

  app.get('/healthz', async () => ({ ok: true }));

  app.get('/api/fixtures', { preHandler: requireAdmin }, async () => ({
    files: listFixtures(path.resolve(rt.baseDir, config.replay.dir)),
  }));

  app.post('/api/sessions', { preHandler: requireAdmin }, async (req, reply) => {
    const parsed = CreateBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid body', details: z.prettifyError(parsed.error) });
    try {
      const s = await sessions.create(parsed.data.source);
      return reply.code(201).send({ id: s.id, viewerUrl: s.viewerUrl });
    } catch (err) {
      if (err instanceof TooManySessionsError) return reply.code(429).send({ error: err.message });
      if (err instanceof InvalidSourceError) return reply.code(400).send({ error: err.message });
      if (err instanceof SourceUnavailableError) return reply.code(501).send({ error: err.message });
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return reply.code(400).send({ error: 'replay file not found' });
      throw err;
    }
  });

  app.post<{ Params: { id: string } }>('/api/sessions/:id/stop', { preHandler: requireAdmin }, async (req, reply) => {
    const s = sessions.get(req.params.id);
    if (!s) return notFound(reply);
    void s.stop('manual');
    return reply.code(202).send({ ok: true });
  });

  app.get<{ Params: { id: string } }>('/api/sessions/:id', { preHandler: requireViewer }, async (req, reply) => {
    const s = sessions.get(req.params.id);
    if (!s) return notFound(reply);
    const snap = s.snapshot();
    return { id: s.id, status: snap.status, version: snap.version?.version ?? 0, versionCount: snap.versionCount, tokenUsage: snap.tokenUsage };
  });

  app.get<{ Params: { id: string } }>('/api/sessions/:id/versions', { preHandler: requireViewer }, async (req, reply) => {
    if (!sessions.get(req.params.id)) return notFound(reply);
    return { versions: store.list(req.params.id).map(({ version, changeNote, createdAt }) => ({ version, changeNote, createdAt })) };
  });

  app.get<{ Params: { id: string; n: string } }>('/api/sessions/:id/versions/:n', { preHandler: requireViewer }, async (req, reply) => {
    if (!sessions.get(req.params.id)) return notFound(reply);
    const v = store.get(req.params.id, Number(req.params.n));
    return v ?? notFound(reply);
  });

  app.get<{ Params: { id: string } }>('/api/sessions/:id/events', { preHandler: requireViewer }, async (req, reply) => {
    const s = sessions.get(req.params.id);
    if (!s) return notFound(reply);
    reply.hijack();
    const res = reply.raw;
    // Hijacked responses skip Fastify hooks, so repeat the security headers we need.
    res.setHeader('Content-Security-Policy', csp);
    hub.subscribe(s.id, res);
    SseHub.send(res, 'snapshot', s.snapshot());
    if (s.status.state === 'ended') {
      SseHub.send(res, 'ended', { reason: 'ended' });
      res.end();
    }
  });

  const dist = opts.webDist ?? path.resolve(rt.baseDir, 'web/dist');
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    await app.register(fastifyStatic, { root: dist, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/')) return reply.sendFile('index.html');
      return reply.code(404).send({ error: 'not found' });
    });
  }
  return app;
}

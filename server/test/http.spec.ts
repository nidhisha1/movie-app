import { describe, it, expect, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/http/app.js';
import { FakeLlmClient, okResult } from '../src/llm/FakeLlmClient.js';
import { makeAdminAuth } from '../src/auth/viewerAuth.js';
import { createRuntime, type Runtime } from '../src/runtime.js';
import { OK_DIAGRAM, OK_DIAGRAM_2, ROOT, testConfig, waitFor } from './helpers.js';

let app: FastifyInstance | undefined;
let rt: Runtime | undefined;
afterEach(async () => {
  await rt?.sessions.stopAll();
  await app?.close();
  app = undefined;
});

async function start(opts: Parameters<typeof buildApp>[1] = {}, cfgOver: Parameters<typeof testConfig>[0] = {}) {
  let n = 0;
  const llm = new FakeLlmClient([
    (): ReturnType<typeof okResult> => okResult({ mermaid: n++ % 2 ? OK_DIAGRAM_2 : OK_DIAGRAM, changeNote: `change ${n}`, summary: 's', changed: true }),
  ], true);
  rt = createRuntime(testConfig(cfgOver), { llm, baseDir: ROOT });
  app = await buildApp(rt, { ...opts, webDist: '/nonexistent' });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address() as { port: number };
  return { base: `http://127.0.0.1:${addr.port}`, llm };
}

const replay = { source: { type: 'replay', file: 'transcripts/mobile-banking.json', speed: 0 } };
// Fast but non-zero so an SSE client can connect while the session is still live.
const replayLive = { source: { type: 'replay', file: 'transcripts/mobile-banking.json', speed: 100 } };
const post = (base: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(base + path, { method: 'POST', headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });

async function readSse(url: string, until: (events: { event: string; data: any }[]) => boolean) {
  const res = await fetch(url);
  expect(res.headers.get('content-type')).toContain('text/event-stream');
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const events: { event: string; data: any }[] = [];
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline && !until(events)) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      const ev = /^event: (.*)$/m.exec(block)?.[1];
      const data = /^data: (.*)$/m.exec(block)?.[1];
      if (ev && data) events.push({ event: ev, data: JSON.parse(data) });
    }
  }
  await reader.cancel();
  return events;
}

describe('HTTP API', () => {
  it('healthz', async () => {
    const { base } = await start();
    expect((await (await fetch(`${base}/healthz`)).json())).toEqual({ ok: true });
  });

  it('creates a replay session and streams snapshot → diagram → ended over SSE', async () => {
    const { base } = await start();
    const res = await post(base, '/api/sessions', replayLive);
    expect(res.status).toBe(201);
    const { id, viewerUrl } = await res.json();
    expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(viewerUrl).toBe(`http://localhost:8080/s/${id}`);

    const events = await readSse(`${base}/api/sessions/${id}/events`, (e) => e.some((x) => x.event === 'ended'));
    const names = events.map((e) => e.event);
    expect(names[0]).toBe('snapshot');
    expect(names).toContain('diagram');
    expect(names.at(-1)).toBe('ended');

    const versions = await (await fetch(`${base}/api/sessions/${id}/versions`)).json();
    expect(versions.versions.length).toBeGreaterThanOrEqual(1);
    const v1 = await (await fetch(`${base}/api/sessions/${id}/versions/1`)).json();
    expect(v1).toMatchObject({ version: 1 });
    expect(v1.mermaid).toContain('flowchart');
    const status = await (await fetch(`${base}/api/sessions/${id}`)).json();
    expect(status.status.state).toBe('ended');
    expect(status.tokenUsage.inputTokens).toBeGreaterThan(0);
  });

  it('a late subscriber to an ended session gets snapshot then ended', async () => {
    const { base } = await start();
    const { id } = await (await post(base, '/api/sessions', replay)).json();
    await waitFor(() => rt!.sessions.get(id)!.status.state === 'ended');
    const events = await readSse(`${base}/api/sessions/${id}/events`, (e) => e.some((x) => x.event === 'ended'));
    expect(events.map((e) => e.event)).toEqual(['snapshot', 'ended']);
  });

  it('unknown session → 404; bad body → 400; traversal → 400; unavailable sources → 501', async () => {
    const { base } = await start();
    expect((await fetch(`${base}/api/sessions/nope`)).status).toBe(404);
    expect((await fetch(`${base}/api/sessions/nope/events`)).status).toBe(404);
    expect((await fetch(`${base}/api/sessions/nope/versions/1`)).status).toBe(404);
    expect((await post(base, '/api/sessions/nope/stop')).status).toBe(404);
    expect((await post(base, '/api/sessions', { source: { type: 'bogus' } })).status).toBe(400);
    expect((await post(base, '/api/sessions', { source: { type: 'replay', file: '../package.json' } })).status).toBe(400);
    expect((await post(base, '/api/sessions', { source: { type: 'replay', file: 'transcripts/missing.json' } })).status).toBe(400);
    expect((await post(base, '/api/sessions', { source: { type: 'mic' } })).status).toBe(501);
  });

  it('requires the admin token for create/stop/fixtures when configured, but not for viewing', async () => {
    const { base } = await start({ adminAuth: makeAdminAuth('s3cret') });
    expect((await post(base, '/api/sessions', replay)).status).toBe(401);
    expect((await fetch(`${base}/api/fixtures`)).status).toBe(401);
    const ok = await post(base, '/api/sessions', replay, { authorization: 'Bearer s3cret' });
    expect(ok.status).toBe(201);
    const { id } = await ok.json();
    expect((await fetch(`${base}/api/sessions/${id}`)).status).toBe(200);
    expect((await post(base, `/api/sessions/${id}/stop`)).status).toBe(401);
  });

  it('lists fixtures', async () => {
    const { base } = await start();
    const { files } = await (await fetch(`${base}/api/fixtures`)).json();
    expect(files).toEqual(expect.arrayContaining(['transcripts/mobile-banking.json', 'transcripts/corrections-kafka.json']));
  });

  it('sets a CSP with the configured frame-ancestors and no X-Frame-Options', async () => {
    const { base } = await start();
    const res = await fetch(`${base}/healthz`);
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'self'");
    expect(res.headers.get('x-frame-options')).toBeNull();
  });

  it('enforces the concurrent session cap', async () => {
    const { base } = await start({}, { server: { maxConcurrentSessions: 1 } });
    // Real-time replay keeps the first session alive.
    const slow = { source: { type: 'replay', file: 'transcripts/mobile-banking.json', speed: 1 } };
    expect((await post(base, '/api/sessions', slow)).status).toBe(201);
    expect((await post(base, '/api/sessions', slow)).status).toBe(429);
  });
});

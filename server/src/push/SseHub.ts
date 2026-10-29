import type { ServerResponse } from 'node:http';

interface Client { res: ServerResponse; heartbeat: NodeJS.Timeout }

export class SseHub {
  private readonly clients = new Map<string, Set<Client>>();
  private nextId = 1;

  constructor(private readonly heartbeatMs = 15_000) {}

  /** Takes over the raw response. Caller sends the initial snapshot after subscribing. */
  subscribe(sessionId: string, res: ServerResponse): () => void {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    const client: Client = { res, heartbeat: setInterval(() => res.write(': ping\n\n'), this.heartbeatMs) };
    client.heartbeat.unref?.();
    const set = this.clients.get(sessionId) ?? new Set();
    set.add(client);
    this.clients.set(sessionId, set);
    const cleanup = () => {
      clearInterval(client.heartbeat);
      set.delete(client);
      if (set.size === 0) this.clients.delete(sessionId);
    };
    res.on('close', cleanup);
    return cleanup;
  }

  /** Send to a single client (used for the initial snapshot). */
  static send(res: ServerResponse, event: string, data: unknown, id?: number) {
    res.write(`${id !== undefined ? `id: ${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  publish(sessionId: string, event: string, data: unknown) {
    const set = this.clients.get(sessionId);
    if (!set) return;
    const id = this.nextId++;
    for (const c of set) SseHub.send(c.res, event, data, id);
  }

  closeSession(sessionId: string) {
    const set = this.clients.get(sessionId);
    if (!set) return;
    for (const c of [...set]) { clearInterval(c.heartbeat); c.res.end(); }
    this.clients.delete(sessionId);
  }

  count(sessionId: string) { return this.clients.get(sessionId)?.size ?? 0; }
}

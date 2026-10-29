import type { DiagramVersion, SessionStatus, Snapshot } from './types';

export interface SessionHandlers {
  onSnapshot(s: Snapshot): void;
  onDiagram(v: DiagramVersion): void;
  onStatus(s: SessionStatus): void;
  onTranscript(lines: string[]): void;
  onEnded(): void;
  onConnection(connected: boolean): void;
}

/** Subscribes to a session's event stream. EventSource reconnects on its own; every reconnect starts with a fresh snapshot. */
export function connectSession(id: string, h: SessionHandlers): () => void {
  const es = new EventSource(`/api/sessions/${id}/events`);
  const parse = <T,>(e: MessageEvent): T => JSON.parse(e.data) as T;
  es.onopen = () => h.onConnection(true);
  es.onerror = () => h.onConnection(false);
  es.addEventListener('snapshot', (e) => h.onSnapshot(parse<Snapshot>(e as MessageEvent)));
  es.addEventListener('diagram', (e) => h.onDiagram(parse<DiagramVersion>(e as MessageEvent)));
  es.addEventListener('status', (e) => h.onStatus(parse<SessionStatus>(e as MessageEvent)));
  es.addEventListener('transcript', (e) => h.onTranscript(parse<{ lines: string[] }>(e as MessageEvent).lines));
  es.addEventListener('ended', () => { h.onEnded(); es.close(); });
  return () => es.close();
}

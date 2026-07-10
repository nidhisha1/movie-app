import { isAgentEvent, type AgentEvent } from './protocol';

/**
 * Pump an async iterable of protocol events into the console.
 * Works with in-process agents, WebSocket wrappers, or test scripts.
 * Returns when the iterable ends.
 */
export async function consumeAgentEvents(
  events: AsyncIterable<AgentEvent>,
  dispatchEvent: (event: AgentEvent) => void,
): Promise<void> {
  for await (const event of events) {
    dispatchEvent(event);
  }
}

/**
 * Subscribe the console to a server-sent-events endpoint that emits one
 * JSON-encoded protocol event per message. Returns an unsubscribe function.
 */
export function connectEventSource(
  url: string,
  dispatchEvent: (event: AgentEvent) => void,
): () => void {
  const source = new EventSource(url);
  source.onmessage = (message) => {
    try {
      const parsed: unknown = JSON.parse(message.data);
      if (isAgentEvent(parsed)) dispatchEvent(parsed);
    } catch {
      // Ignore malformed frames; the console must never crash on bad input.
    }
  };
  return () => source.close();
}

/** Posts messages into the meeting chat (consent notice + viewer link). Real adapters arrive in Phase 3. */
export interface ChatNotifier {
  notifySessionStarted(info: { sessionId: string; viewerUrl: string }): Promise<void>;
}

export class NoopChatNotifier implements ChatNotifier {
  async notifySessionStarted(): Promise<void> {}
}

export const CONSENT_MESSAGE = (viewerUrl: string) =>
  `Diagram Assistant is transcribing this meeting to generate a live architecture diagram. No audio is stored. View it here: ${viewerUrl}`;

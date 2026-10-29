export interface TranscriptSegment {
  speaker?: string;
  text: string;
  /** ms from session start */
  startTime: number;
  endTime: number;
  isFinal: boolean;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
}

export const emptyUsage = (): TokenUsage => ({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 });
export const addUsage = (a: TokenUsage, b: TokenUsage): TokenUsage => ({
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
  cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
  cacheCreationTokens: a.cacheCreationTokens + b.cacheCreationTokens,
});

export interface DiagramVersion {
  version: number;
  mermaid: string;
  changeNote: string;
  createdAt: string;
  tokenUsage?: TokenUsage;
}

export type SessionState = 'starting' | 'live' | 'updating' | 'degraded' | 'ended';

export interface SessionStatus {
  state: SessionState;
  message?: string;
  lastUpdatedAt?: string;
  sourceType: string;
}

export type SourceSpec =
  | { type: 'replay'; file: string; speed?: number }
  | { type: 'mic' }
  | { type: 'recall'; meetingUrl: string };

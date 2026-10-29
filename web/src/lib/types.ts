export interface TokenUsage { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheCreationTokens: number }
export interface DiagramVersion { version: number; mermaid: string; changeNote: string; createdAt: string; tokenUsage?: TokenUsage }
export type SessionState = 'starting' | 'live' | 'updating' | 'degraded' | 'ended';
export interface SessionStatus { state: SessionState; message?: string; lastUpdatedAt?: string; sourceType: string }
export interface Snapshot { status: SessionStatus; version: DiagramVersion | null; versionCount: number; transcript: string[]; tokenUsage: TokenUsage }

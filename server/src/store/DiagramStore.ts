import type { DiagramVersion, TokenUsage } from '../types.js';

export interface DiagramStore {
  append(sessionId: string, v: { mermaid: string; changeNote: string; tokenUsage?: TokenUsage }): DiagramVersion;
  current(sessionId: string): DiagramVersion | undefined;
  list(sessionId: string): DiagramVersion[];
  get(sessionId: string, version: number): DiagramVersion | undefined;
  delete(sessionId: string): void;
}

export class InMemoryDiagramStore implements DiagramStore {
  private readonly data = new Map<string, DiagramVersion[]>();

  append(sessionId: string, v: { mermaid: string; changeNote: string; tokenUsage?: TokenUsage }): DiagramVersion {
    const list = this.data.get(sessionId) ?? [];
    const version: DiagramVersion = {
      version: list.length + 1,
      mermaid: v.mermaid,
      changeNote: v.changeNote,
      createdAt: new Date().toISOString(),
      ...(v.tokenUsage ? { tokenUsage: v.tokenUsage } : {}),
    };
    list.push(version);
    this.data.set(sessionId, list);
    return version;
  }
  current(sessionId: string) { const l = this.data.get(sessionId); return l?.[l.length - 1]; }
  list(sessionId: string) { return [...(this.data.get(sessionId) ?? [])]; }
  get(sessionId: string, version: number) { return this.data.get(sessionId)?.[version - 1]; }
  delete(sessionId: string) { this.data.delete(sessionId); }
}

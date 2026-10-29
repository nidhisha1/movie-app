import { JSDOM } from 'jsdom';

export type ValidationResult = { ok: true } | { ok: false; error: string };
export interface GraphNode { id: string; label: string }
export interface GraphEdge { from: string; to: string; label?: string }
export interface ExtractedGraph { nodes: GraphNode[]; edges: GraphEdge[] }

const MAX_BYTES = 50 * 1024;
const ALLOWED_START = /^\s*(?:%%\{[\s\S]*?\}%%\s*)?(flowchart|graph|C4Context|C4Container|C4Component|C4Dynamic|C4Deployment)\b/;

type MermaidApi = typeof import('mermaid').default;
let mermaidPromise: Promise<MermaidApi> | null = null;

async function loadMermaid(): Promise<MermaidApi> {
  if (!mermaidPromise) {
    mermaidPromise = (async () => {
      const dom = new JSDOM('<!doctype html><html><body></body></html>');
      const g = globalThis as Record<string, unknown>;
      g.window = dom.window;
      g.document = dom.window.document;
      g.DOMParser = dom.window.DOMParser;
      // `navigator` is a read-only getter on recent Node; define it explicitly.
      Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
      const mod = await import('mermaid');
      const mermaid = mod.default;
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' });
      return mermaid;
    })();
  }
  return mermaidPromise;
}

/** Cheap structural guard run before the real parse. */
export function structuralCheck(src: string): string | null {
  if (!src || !src.trim()) return 'Diagram is empty';
  if (Buffer.byteLength(src, 'utf8') > MAX_BYTES) return 'Diagram exceeds 50 KB';
  if (!ALLOWED_START.test(src)) return 'Diagram must start with flowchart, graph or a C4 diagram type';
  if (/(^|\s)click\s/i.test(src)) return 'click directives are not allowed';
  if (/<script/i.test(src)) return '<script> is not allowed';
  return null;
}

export async function validateMermaid(src: string): Promise<ValidationResult> {
  const guard = structuralCheck(src);
  if (guard) return { ok: false, error: guard };
  try {
    const mermaid = await loadMermaid();
    await mermaid.parse(src);
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: msg };
  }
}

const stripQuotes = (s: string) => s.trim().replace(/^"(.*)"$/, '$1');

/**
 * Lightweight flowchart extractor used by tests and ID-stability checks.
 * Handles the syntax the prompt allows: `id["Label"]`, `id[Label]`, `id(Label)`,
 * `id{Label}`, `id([Label])`, `id[(Label)]`, edges `-->`, `---`, `-.->`, `==>`, with optional `|label|` or `-- label -->`.
 */
export function extractGraph(src: string): ExtractedGraph {
  const nodes = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];
  const nodeRe = /([A-Za-z_][\w-]*)\s*(?:\[\[|\[\(|\(\[|\(\(|\[|\(|\{|>)\s*("[^"]*"|[^\]\)\}]*?)\s*(?:\]\]|\)\]|\]\)|\)\)|\]|\)|\})/g;
  const lines = src.split(/\r?\n/).filter((l) => !/^\s*(flowchart|graph|subgraph|end\b|%%|classDef|class |style |linkStyle|direction)/i.test(l));

  const touch = (id: string, label?: string) => {
    const existing = nodes.get(id);
    if (!existing) nodes.set(id, { id, label: label ?? id });
    else if (label && existing.label === existing.id) existing.label = label;
  };

  for (const line of lines) {
    for (const m of line.matchAll(nodeRe)) touch(m[1]!, stripQuotes(m[2]!));
    // Reduce node definitions to bare ids, then split on arrows.
    const bare = line.replace(nodeRe, '$1');
    const arrowRe = /(-->|---|-\.->|-\.-|==>|===|--[xo>])(?:\|([^|]*)\|)?|--\s+([^-][^>]*?)\s+-->/g;
    const parts: { id: string; label?: string }[] = [];
    let last = 0;
    let pendingLabel: string | undefined;
    const idsIn = (chunk: string) => (chunk.match(/[A-Za-z_][\w-]*/g) ?? []).filter((t) => !/^(flowchart|graph)$/i.test(t));
    for (const m of bare.matchAll(arrowRe)) {
      const left = idsIn(bare.slice(last, m.index));
      for (const id of left) parts.push({ id, label: pendingLabel });
      pendingLabel = (m[2] ?? m[3])?.trim().replace(/^"|"$/g, '');
      parts.push({ id: '\u0000ARROW', label: pendingLabel });
      last = (m.index ?? 0) + m[0].length;
    }
    for (const id of idsIn(bare.slice(last))) parts.push({ id, label: pendingLabel });
    // Walk the parts: ids separated by ARROW markers form edges (supports `a & b --> c` and chains).
    let group: string[] = [];
    let prev: string[] | null = null;
    let label: string | undefined;
    for (const p of parts) {
      if (p.id === '\u0000ARROW') {
        if (group.length) prev = group;
        group = [];
        label = p.label;
      } else {
        group.push(p.id);
        if (prev) {
          for (const from of prev) edges.push({ from, to: p.id, ...(label ? { label } : {}) });
        }
      }
    }
    // Chains like a --> b --> c: the second arrow's `prev` must be the node just before it.
    for (const p of parts) if (p.id !== '\u0000ARROW') touch(p.id);
  }
  // Deduplicate edges.
  const seen = new Set<string>();
  const uniq = edges.filter((e) => {
    const k = `${e.from}>${e.to}>${e.label ?? ''}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { nodes: [...nodes.values()], edges: uniq };
}

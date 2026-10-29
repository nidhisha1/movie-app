import { extractGraph, type ExtractedGraph } from '../src/diagram/mermaidValidator.js';

export interface Expected {
  mustContainLabels: string[];
  mustContainEdges: [string, string][];
  mustNotContainEdges: [string, string][];
  mustNotContainLabels: string[];
}

/**
 * A term matches a node when the (lower-cased) label contains it. A term may list alternatives
 * separated by "|" (e.g. "cdn|waf"); any one matching is enough. Labels that mention "kafka"
 * (e.g. "Kafka: payments.events") are only matched by kafka terms, so a topic name
 * can't make Kafka look like it *is* the payments or fraud service.
 */
export function nodesMatching(g: ExtractedGraph, term: string) {
  const alts = term.toLowerCase().split('|');
  return g.nodes.filter((n) => {
    const l = n.label.toLowerCase();
    return alts.some((t) => l.includes(t) && (t.includes('kafka') || !l.includes('kafka')));
  });
}

/** Edge direction is ignored: pub/sub can be drawn either way. */
export function connected(g: ExtractedGraph, a: string, b: string): boolean {
  const as = new Set(nodesMatching(g, a).map((n) => n.id));
  const bs = new Set(nodesMatching(g, b).map((n) => n.id));
  return g.edges.some((e) => (as.has(e.from) && bs.has(e.to)) || (bs.has(e.from) && as.has(e.to)));
}

export function checkExpected(mermaid: string, exp: Expected): string[] {
  const g = extractGraph(mermaid);
  const problems: string[] = [];
  for (const l of exp.mustContainLabels) if (nodesMatching(g, l).length === 0) problems.push(`missing component "${l}"`);
  for (const l of exp.mustNotContainLabels) if (g.nodes.some((n) => l.toLowerCase().split('|').some((t) => n.label.toLowerCase().includes(t)))) problems.push(`should not contain "${l}"`);
  for (const [a, b] of exp.mustContainEdges) if (!connected(g, a, b)) problems.push(`missing connection ${a} — ${b}`);
  for (const [a, b] of exp.mustNotContainEdges) if (connected(g, a, b)) problems.push(`unexpected direct connection ${a} — ${b}`);
  return problems;
}

/** Fraction of node IDs from `prev` that still exist in `next`. */
export function idStability(prev: string, next: string): number {
  const p = extractGraph(prev).nodes.map((n) => n.id);
  if (p.length === 0) return 1;
  const n = new Set(extractGraph(next).nodes.map((x) => x.id));
  return p.filter((id) => n.has(id)).length / p.length;
}

import { describe, it, expect } from 'vitest';
import { validateMermaid, extractGraph } from '../src/diagram/mermaidValidator.js';

const valid = `flowchart LR
  mobile["Mobile App"] -->|HTTPS| gw["API Gateway"]
  gw --> auth["Auth Service"]
  subgraph core["Core Services"]
    accounts["Accounts"]
    payments["Payments"]
  end
  gw --> accounts
  gw --> payments
  payments -->|Kafka| kafka[("Kafka")]
`;

describe('validateMermaid', () => {
  it('accepts a valid flowchart with subgraph and quoted labels', async () => {
    expect(await validateMermaid(valid)).toEqual({ ok: true });
  });
  it('rejects unclosed bracket', async () => {
    const r = await validateMermaid('flowchart LR\n a["Unclosed --> b');
    expect(r.ok).toBe(false);
  });
  it('rejects unknown diagram type / empty / click / oversize', async () => {
    expect((await validateMermaid('')).ok).toBe(false);
    expect((await validateMermaid('notadiagram\n a-->b')).ok).toBe(false);
    expect((await validateMermaid('flowchart LR\n a-->b\n click a callback')).ok).toBe(false);
    expect((await validateMermaid('flowchart LR\n' + 'a-->b\n'.repeat(20000))).ok).toBe(false);
  });
});

describe('extractGraph', () => {
  it('extracts nodes and edges', () => {
    const g = extractGraph(valid);
    const ids = g.nodes.map((n) => n.id);
    expect(ids).toEqual(expect.arrayContaining(['mobile', 'gw', 'auth', 'accounts', 'payments', 'kafka']));
    expect(g.nodes.find((n) => n.id === 'gw')?.label).toBe('API Gateway');
    expect(g.edges).toEqual(expect.arrayContaining([
      { from: 'mobile', to: 'gw', label: 'HTTPS' },
      { from: 'gw', to: 'auth' },
      { from: 'payments', to: 'kafka', label: 'Kafka' },
    ]));
  });
  it('handles chains and & groups', () => {
    const g = extractGraph('flowchart LR\n a --> b --> c\n a & d --> e');
    const pairs = g.edges.map((e) => `${e.from}>${e.to}`);
    expect(pairs).toEqual(expect.arrayContaining(['a>b', 'b>c', 'a>e', 'd>e']));
  });
});

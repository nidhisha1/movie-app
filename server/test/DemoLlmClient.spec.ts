import { describe, it, expect } from 'vitest';
import { DemoLlmClient } from '../src/llm/FakeLlmClient.js';
import { validateMermaid } from '../src/diagram/mermaidValidator.js';

describe('DemoLlmClient', () => {
  it('is stateless and grows the diagram by one edge per call, always valid', async () => {
    const llm = new DemoLlmClient();
    let diagram = '';
    const sizes: number[] = [];
    for (let i = 0; i < 9; i++) {
      const r = await llm.generate({ system: 's', user: `<current_diagram>\n${diagram || 'none yet'}\n</current_diagram>` });
      diagram = r.output!.mermaid;
      expect((await validateMermaid(diagram)).ok).toBe(true);
      sizes.push((diagram.match(/-->/g) ?? []).length);
    }
    expect(sizes).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    // A second session starting from scratch is unaffected by the first.
    const fresh = await llm.generate({ system: 's', user: '<current_diagram>\nnone yet\n</current_diagram>' });
    expect((fresh.output!.mermaid.match(/-->/g) ?? []).length).toBe(1);
  });
});

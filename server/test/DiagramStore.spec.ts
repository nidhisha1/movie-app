import { describe, it, expect } from 'vitest';
import { InMemoryDiagramStore } from '../src/store/DiagramStore.js';

describe('InMemoryDiagramStore', () => {
  it('assigns monotonic versions per session and supports get/list/current/delete', () => {
    const s = new InMemoryDiagramStore();
    const a1 = s.append('a', { mermaid: 'm1', changeNote: 'n1' });
    const a2 = s.append('a', { mermaid: 'm2', changeNote: 'n2' });
    const b1 = s.append('b', { mermaid: 'x', changeNote: 'y' });
    expect([a1.version, a2.version, b1.version]).toEqual([1, 2, 1]);
    expect(s.current('a')).toEqual(a2);
    expect(s.get('a', 1)).toEqual(a1);
    expect(s.get('a', 3)).toBeUndefined();
    expect(s.list('a')).toHaveLength(2);
    s.delete('a');
    expect(s.list('a')).toEqual([]);
    expect(s.current('b')).toEqual(b1);
  });
});

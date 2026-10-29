import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildUserPrompt, loadSystemPrompt } from '../src/diagram/promptBuilder.js';
import { ROOT } from './helpers.js';

describe('promptBuilder', () => {
  it('includes diagram, summary and transcript; "none yet" when empty', () => {
    const p = buildUserPrompt({ currentMermaid: null, summary: '', newLines: ['A: hi', 'B: yo'] });
    expect(p).toContain('<current_diagram>\nnone yet\n</current_diagram>');
    expect(p).toContain('<discussion_summary>\nnone yet\n</discussion_summary>');
    expect(p).toContain('A: hi\nB: yo');
    expect(p).not.toContain('previous_attempt_error');
  });
  it('adds the retry error block only when given', () => {
    const p = buildUserPrompt({ currentMermaid: 'flowchart LR\n a-->b', summary: 's', newLines: ['x'], previousError: 'Parse error on line 2' });
    expect(p).toContain('flowchart LR');
    expect(p).toContain('<previous_attempt_error>');
    expect(p).toContain('Parse error on line 2');
  });
  it('loads the system prompt, substitutes the diagram type and appends conventions', () => {
    const promptFile = path.join(ROOT, 'prompts/diagram-system.md');
    const base = loadSystemPrompt({ promptFile, conventionsFile: null }, 'flowchart TB');
    expect(base).toContain('flowchart TB');
    expect(base).not.toContain('{{DEFAULT_DIAGRAM_TYPE}}');
    expect(base).not.toContain('Team conventions');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'conv-'));
    const conv = path.join(dir, 'c.md');
    fs.writeFileSync(conv, '- Name services with a Service suffix');
    const withConv = loadSystemPrompt({ promptFile, conventionsFile: conv }, 'flowchart LR');
    expect(withConv).toContain('## Team conventions');
    expect(withConv).toContain('Service suffix');
  });
});

import fs from 'node:fs';

export interface PromptSources { promptFile: string; conventionsFile: string | null }

/** Loads the (editable) system prompt and appends optional team conventions. */
export function loadSystemPrompt(src: PromptSources, defaultType: string): string {
  let prompt = fs.readFileSync(src.promptFile, 'utf8').replaceAll('{{DEFAULT_DIAGRAM_TYPE}}', defaultType);
  if (src.conventionsFile) {
    const conv = fs.readFileSync(src.conventionsFile, 'utf8').trim();
    if (conv) prompt = `${prompt.trimEnd()}\n\n## Team conventions\n\n${conv}\n`;
  }
  return prompt;
}

export interface UserPromptInput {
  currentMermaid: string | null;
  summary: string;
  newLines: string[];
  previousError?: string;
}

export function buildUserPrompt(i: UserPromptInput): string {
  const parts = [
    `<current_diagram>\n${i.currentMermaid?.trim() || 'none yet'}\n</current_diagram>`,
    `<discussion_summary>\n${i.summary.trim() || 'none yet'}\n</discussion_summary>`,
    `<new_transcript>\n${i.newLines.join('\n')}\n</new_transcript>`,
  ];
  if (i.previousError) {
    parts.push(
      `<previous_attempt_error>\nYour previous diagram failed Mermaid validation with this error. Return a corrected diagram:\n${i.previousError}\n</previous_attempt_error>`,
    );
  }
  return parts.join('\n\n');
}

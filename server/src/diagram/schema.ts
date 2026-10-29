import { z } from 'zod';

export const DiagramOutputSchema = z.object({
  mermaid: z.string().describe('The complete updated Mermaid diagram source (not a diff).'),
  changeNote: z.string().describe('1-2 line description of what changed, max 200 characters.'),
  summary: z.string().describe('Updated rolling summary of the architecture discussion so far, max ~150 words.'),
  changed: z.boolean().describe('False when nothing architecture-relevant was said and the diagram is unchanged.'),
});
export type DiagramModelOutput = z.infer<typeof DiagramOutputSchema>;

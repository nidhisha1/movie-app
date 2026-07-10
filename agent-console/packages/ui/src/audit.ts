import type { AuditEntry } from './state';

export function auditToJson(entries: AuditEntry[]): string {
  return JSON.stringify(entries, null, 2);
}

function csvCell(value: unknown): string {
  const text = value === undefined || value === null ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function auditToCsv(entries: AuditEntry[]): string {
  const header = ['id', 'at', 'runId', 'kind', 'actor', 'risk', 'summary'];
  const rows = entries.map((entry) =>
    [entry.id, entry.at, entry.runId, entry.kind, entry.actor, entry.risk ?? '', entry.summary]
      .map(csvCell)
      .join(','),
  );
  return [header.join(','), ...rows].join('\n');
}

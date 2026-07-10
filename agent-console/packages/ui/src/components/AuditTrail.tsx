import { useMemo, useState } from 'react';
import { useAuditTrail } from '../context';
import { auditToCsv, auditToJson } from '../audit';
import type { RiskTier } from '../protocol';
import { RiskBadge } from './RiskBadge';

type ActorFilter = 'all' | 'human' | 'agent';
type RiskFilter = 'all' | RiskTier;

function download(filename: string, contents: string, mime: string) {
  const blob = new Blob([contents], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function AuditTrail() {
  const entries = useAuditTrail();
  const [actorFilter, setActorFilter] = useState<ActorFilter>('all');
  const [riskFilter, setRiskFilter] = useState<RiskFilter>('all');

  const visible = useMemo(
    () =>
      entries.filter((entry) => {
        if (actorFilter !== 'all' && !entry.actor.startsWith(`${actorFilter}:`)) return false;
        if (riskFilter !== 'all' && entry.risk !== riskFilter) return false;
        return true;
      }),
    [entries, actorFilter, riskFilter],
  );

  return (
    <section className="acx acx-panel" aria-label="Audit trail">
      <h2>Audit trail</h2>
      <div className="acx-audit-toolbar">
        <select
          aria-label="Filter by actor"
          value={actorFilter}
          onChange={(event) => setActorFilter(event.target.value as ActorFilter)}
        >
          <option value="all">All actors</option>
          <option value="human">Human decisions</option>
          <option value="agent">Agent actions</option>
        </select>
        <select
          aria-label="Filter by risk"
          value={riskFilter}
          onChange={(event) => setRiskFilter(event.target.value as RiskFilter)}
        >
          <option value="all">All risk tiers</option>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
        </select>
        <span className="acx-spacer" />
        <button
          type="button"
          className="acx-btn"
          onClick={() => download('audit-trail.json', auditToJson(visible), 'application/json')}
        >
          Export JSON
        </button>
        <button
          type="button"
          className="acx-btn"
          onClick={() => download('audit-trail.csv', auditToCsv(visible), 'text/csv')}
        >
          Export CSV
        </button>
      </div>
      {visible.length === 0 ? (
        <p className="acx-empty">No audit entries yet.</p>
      ) : (
        <div className="acx-table-wrap">
          <table className="acx-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Actor</th>
                <th>Risk</th>
                <th>Event</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((entry) => (
                <tr key={entry.id}>
                  <td className="acx-audit-time">{new Date(entry.at).toLocaleTimeString()}</td>
                  <td className={entry.actor.startsWith('human:') ? 'acx-actor-human' : undefined}>
                    {entry.actor}
                  </td>
                  <td>{entry.risk ? <RiskBadge risk={entry.risk} /> : null}</td>
                  <td>{entry.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

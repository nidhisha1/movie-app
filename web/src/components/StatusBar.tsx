import { useEffect, useState } from 'react';
import type { SessionStatus } from '../lib/types';

export type Connection = 'connected' | 'reconnecting' | 'ended';

function ago(iso: string | undefined, now: number): string {
  if (!iso) return 'no updates yet';
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s} s ago`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`;
}

const LABEL: Record<SessionStatus['state'], string> = {
  starting: 'Starting…',
  live: 'Live',
  updating: 'Updating…',
  degraded: 'Degraded',
  ended: 'Ended',
};

export default function StatusBar({ connection, status, updatedAt }: { connection: Connection; status: SessionStatus | null; updatedAt: string | undefined }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const state = status?.state ?? 'starting';
  const connText = connection === 'connected' ? 'Connected' : connection === 'reconnecting' ? 'Reconnecting…' : 'Session ended';
  return (
    <header className="status-bar" role="status">
      <span className={`dot dot-${connection}`} aria-hidden="true" />
      <span data-testid="connection" className="conn">{connText}</span>
      <span data-testid="state" className={`pill pill-${state}`}>{LABEL[state]}</span>
      <span data-testid="updated" className="updated">Updated {ago(updatedAt, now)}</span>
      {status?.state === 'degraded' && status.message && (
        <div data-testid="degraded-message" className="degraded-msg">{status.message}. Showing the last good diagram.</div>
      )}
    </header>
  );
}

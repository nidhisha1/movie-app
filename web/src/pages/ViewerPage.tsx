import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { getAdminToken, getVersion, stopSession } from '../lib/api';
import { connectSession } from '../lib/sse';
import type { DiagramVersion, SessionStatus } from '../lib/types';
import ChangeNote from '../components/ChangeNote';
import DiagramCanvas, { type DiagramCanvasHandle } from '../components/DiagramCanvas';
import ExportMenu from '../components/ExportMenu';
import StatusBar, { type Connection } from '../components/StatusBar';
import TranscriptPanel from '../components/TranscriptPanel';
import VersionSlider from '../components/VersionSlider';

const MAX_TRANSCRIPT = 50;

export default function ViewerPage() {
  const { id = '' } = useParams();
  const canvas = useRef<DiagramCanvasHandle>(null);
  const cache = useRef(new Map<number, DiagramVersion>());
  const [latest, setLatest] = useState<DiagramVersion | null>(null);
  const [viewing, setViewing] = useState<number | null>(null); // null = follow live
  const [newAvailable, setNewAvailable] = useState(false);
  const [status, setStatus] = useState<SessionStatus | null>(null);
  const [connection, setConnection] = useState<Connection>('reconnecting');
  const [transcript, setTranscript] = useState<string[]>([]);
  const [showTranscript, setShowTranscript] = useState(false);
  const [tick, bump] = useState(0);
  const viewingRef = useRef(viewing);
  viewingRef.current = viewing;

  useEffect(() => {
    cache.current.clear();
    return connectSession(id, {
      onSnapshot: (s) => {
        setStatus(s.status);
        setTranscript(s.transcript);
        if (s.version) { cache.current.set(s.version.version, s.version); setLatest(s.version); }
      },
      onDiagram: (v) => {
        cache.current.set(v.version, v);
        setLatest(v);
        if (viewingRef.current !== null) setNewAvailable(true);
      },
      onStatus: setStatus,
      onTranscript: (lines) => setTranscript((t) => [...t, ...lines].slice(-MAX_TRANSCRIPT)),
      onEnded: () => setConnection('ended'),
      onConnection: (ok) => setConnection((c) => (c === 'ended' ? c : ok ? 'connected' : 'reconnecting')),
    });
  }, [id]);

  const count = latest?.version ?? 0;
  const shownVersion = viewing ?? count;
  const shown: DiagramVersion | undefined = useMemo(
    () => (viewing === null ? latest ?? undefined : cache.current.get(viewing)),
    // `tick` forces a recompute once a fetched version lands in the cache.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [viewing, latest, tick],
  );

  const goTo = useCallback(async (n: number) => {
    if (n >= count) { setViewing(null); setNewAvailable(false); return; }
    setViewing(n);
    if (!cache.current.has(n)) {
      try { cache.current.set(n, await getVersion(id, n)); bump((x) => x + 1); } catch { /* keep showing the previous version */ }
    }
  }, [count, id]);

  const stop = async () => { try { await stopSession(id); } catch { /* not authorised or already stopped */ } };
  const canStop = status && status.state !== 'ended';

  return (
    <div className="viewer">
      <StatusBar connection={connection} status={status} updatedAt={status?.lastUpdatedAt ?? latest?.createdAt} />
      <ChangeNote note={shown?.changeNote} version={shown?.version} />
      <DiagramCanvas ref={canvas} mermaid={shown?.mermaid} renderKey={shown?.version} />
      <footer className="controls">
        <VersionSlider
          count={count}
          value={shownVersion}
          live={viewing === null}
          newAvailable={newAvailable}
          onChange={goTo}
          onLive={() => { setViewing(null); setNewAvailable(false); }}
        />
        <div className="buttons">
          <ExportMenu sessionId={id} version={shown?.version} mermaid={shown?.mermaid} getSvg={() => canvas.current?.getSvg() ?? null} />
          {canStop && <button className="btn" data-testid="stop" onClick={stop} title={getAdminToken() ? 'Stop this session' : undefined}>Stop session</button>}
        </div>
        <TranscriptPanel lines={transcript} open={showTranscript} onToggle={() => setShowTranscript((o) => !o)} />
      </footer>
    </div>
  );
}

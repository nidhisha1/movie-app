import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, getAdminToken, listFixtures, setAdminToken, startReplay } from '../lib/api';

const SPEEDS = [1, 2, 4, 10, 20];

export default function StartPage() {
  const nav = useNavigate();
  const [files, setFiles] = useState<string[]>([]);
  const [file, setFile] = useState('');
  const [speed, setSpeed] = useState(4);
  const [source, setSource] = useState<'replay' | 'mic' | 'webex'>('replay');
  const [token, setToken] = useState(getAdminToken());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    listFixtures()
      .then(({ files }) => { setFiles(files); setFile((f) => f || files[0] || ''); setError(null); })
      .catch((e: Error) => setError(e instanceof ApiError && e.status === 401 ? 'Admin token required.' : e.message));
  }, [token]);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const { id } = await startReplay(file, speed);
      nav(`/s/${id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <main className="start">
      <h1>Live architecture diagram</h1>
      <p className="muted">Start a session, then share the viewer link. The diagram updates as the discussion unfolds.</p>

      <label>
        Source
        <select value={source} onChange={(e) => setSource(e.target.value as typeof source)} data-testid="source">
          <option value="replay">Replay a recorded transcript</option>
          <option value="mic" disabled>Local microphone (coming in Phase 2)</option>
          <option value="webex" disabled>Webex meeting link (coming in Phase 3)</option>
        </select>
      </label>

      <label>
        Transcript
        <select value={file} onChange={(e) => setFile(e.target.value)} data-testid="fixture">
          {files.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
      </label>

      <label>
        Speed
        <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} data-testid="speed">
          {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
        </select>
      </label>

      <label>
        Admin token <span className="muted">(only if the server requires one)</span>
        <input type="password" value={token} autoComplete="off" onChange={(e) => { setToken(e.target.value); setAdminToken(e.target.value); }} />
      </label>

      {error && <p className="error" role="alert" data-testid="start-error">{error}</p>}
      <button className="btn btn-primary" data-testid="start" disabled={busy || !file} onClick={start}>
        {busy ? 'Starting…' : 'Start session'}
      </button>
    </main>
  );
}

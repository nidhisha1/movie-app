export default function ChangeNote({ note, version }: { note: string | undefined; version: number | undefined }) {
  return (
    <div className="change-note" data-testid="change-note" key={version}>
      {note ? <><strong>v{version}:</strong> {note}</> : <span className="muted">Waiting for the first architecture discussion…</span>}
    </div>
  );
}

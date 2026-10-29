import { useEffect, useRef } from 'react';

export default function TranscriptPanel({ lines, open, onToggle }: { lines: string[]; open: boolean; onToggle(): void }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) end.current?.scrollIntoView({ block: 'end' }); }, [lines, open]);
  return (
    <section className="transcript">
      <button className="btn" data-testid="transcript-toggle" aria-expanded={open} onClick={onToggle}>
        {open ? 'Hide transcript' : 'Show transcript'}
      </button>
      {open && (
        <div className="transcript-body" data-testid="transcript-body">
          {lines.length === 0 ? <p className="muted">No transcript yet.</p> : lines.map((l, i) => <p key={i}>{l}</p>)}
          <div ref={end} />
        </div>
      )}
    </section>
  );
}

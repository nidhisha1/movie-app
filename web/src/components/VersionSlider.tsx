interface Props {
  count: number;
  value: number;
  live: boolean;
  newAvailable: boolean;
  onChange(n: number): void;
  onLive(): void;
}

export default function VersionSlider({ count, value, live, newAvailable, onChange, onLive }: Props) {
  if (count === 0) return null;
  return (
    <div className="version-slider">
      <input
        type="range"
        aria-label="Diagram version"
        data-testid="version-slider"
        min={1}
        max={count}
        step={1}
        value={value}
        disabled={count < 2}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <div className="version-meta">
        {live ? (
          <span data-testid="version-label">Live · v{value} of {count}</span>
        ) : (
          <>
            <span data-testid="version-label">Viewing v{value} of {count}</span>
            <button className="btn btn-small" data-testid="back-to-live" onClick={onLive}>Back to live</button>
            {newAvailable && <span className="new-available" data-testid="new-available">New version available</span>}
          </>
        )}
      </div>
    </div>
  );
}

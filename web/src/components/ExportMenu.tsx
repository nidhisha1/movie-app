import { useState } from 'react';
import { downloadPng, downloadSvg, downloadText, exportName } from '../lib/export';

interface Props {
  sessionId: string;
  version: number | undefined;
  mermaid: string | undefined;
  getSvg(): string | null;
}

export default function ExportMenu({ sessionId, version, mermaid, getSvg }: Props) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const disabled = !version || !mermaid;
  const run = async (fn: () => void | Promise<void>) => {
    setError(null);
    try { await fn(); } catch (e) { setError((e as Error).message); }
    setOpen(false);
  };
  const bg = () => (matchMedia('(prefers-color-scheme: dark)').matches ? '#14161a' : '#ffffff');
  return (
    <div className="export">
      <button className="btn" data-testid="export-toggle" aria-expanded={open} disabled={disabled} onClick={() => setOpen((o) => !o)}>Export</button>
      {open && !disabled && (
        <div className="menu" role="menu">
          <button role="menuitem" data-testid="export-svg" onClick={() => run(() => { const s = getSvg(); if (!s) throw new Error('Diagram not rendered yet'); downloadSvg(exportName(sessionId, version!, 'svg'), s); })}>SVG</button>
          <button role="menuitem" data-testid="export-png" onClick={() => run(async () => { const s = getSvg(); if (!s) throw new Error('Diagram not rendered yet'); await downloadPng(exportName(sessionId, version!, 'png'), s, bg()); })}>PNG</button>
          <button role="menuitem" data-testid="export-mmd" onClick={() => run(() => downloadText(exportName(sessionId, version!, 'mmd'), mermaid!))}>Mermaid source</button>
        </div>
      )}
      {error && <span className="export-error" role="alert">{error}</span>}
    </div>
  );
}

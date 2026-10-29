import { useCallback, useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import Panzoom, { type PanzoomObject } from '@panzoom/panzoom';

export interface DiagramCanvasHandle {
  fit(): void;
  getSvg(): string | null;
}

interface Props { mermaid: string | undefined; renderKey: number | undefined }

let mermaidPromise: Promise<typeof import('mermaid').default> | null = null;
const loadMermaid = () => (mermaidPromise ??= import('mermaid').then((m) => m.default));
let counter = 0;

const isDark = () => matchMedia('(prefers-color-scheme: dark)').matches;

const DiagramCanvas = forwardRef<DiagramCanvasHandle, Props>(function DiagramCanvas({ mermaid, renderKey }, ref) {
  const viewport = useRef<HTMLDivElement>(null);
  const target = useRef<HTMLDivElement>(null);
  const pz = useRef<PanzoomObject | null>(null);
  const userMoved = useRef(false);
  const svgMarkup = useRef<string | null>(null);
  const seq = useRef(0);
  const [warning, setWarning] = useState<string | null>(null);

  const fit = useCallback(() => {
    const vp = viewport.current;
    const el = target.current;
    const svg = el?.querySelector('svg');
    const p = pz.current;
    if (!vp || !el || !svg || !p) return;
    const w = parseFloat(svg.getAttribute('width') ?? '0');
    const h = parseFloat(svg.getAttribute('height') ?? '0');
    if (!w || !h) return;
    const scale = Math.min(vp.clientWidth / w, vp.clientHeight / h, 1.5) * 0.95;
    p.zoom(scale, { animate: false, force: true } as never);
    p.pan((vp.clientWidth / scale - w) / 2, (vp.clientHeight / scale - h) / 2, { animate: false, force: true } as never);
    userMoved.current = false;
  }, []);

  useImperativeHandle(ref, () => ({ fit, getSvg: () => svgMarkup.current }), [fit]);

  // One panzoom instance for the lifetime of the viewport.
  useEffect(() => {
    const vp = viewport.current!;
    const el = target.current!;
    const p = Panzoom(el, { maxScale: 12, minScale: 0.05, origin: '0 0', cursor: 'grab', canvas: true });
    pz.current = p;
    // Panzoom fires its events asynchronously, including for our own fit() and its constructor.
    // Only events carrying an originalEvent come from the user (drag, wheel, pinch).
    const mark = (e: Event) => { if ((e as CustomEvent).detail?.originalEvent) userMoved.current = true; };
    el.addEventListener('panzoompan', mark);
    el.addEventListener('panzoomzoom', mark);
    const wheel = (e: WheelEvent) => { e.preventDefault(); p.zoomWithWheel(e); };
    vp.addEventListener('wheel', wheel, { passive: false });
    const onResize = () => { if (!userMoved.current) fit(); };
    window.addEventListener('resize', onResize);
    return () => {
      vp.removeEventListener('wheel', wheel);
      window.removeEventListener('resize', onResize);
      p.destroy();
      pz.current = null;
    };
  }, [fit]);

  // Re-render whenever the displayed diagram changes. A failed render keeps the previous SVG.
  useEffect(() => {
    if (!mermaid) return;
    const mine = ++seq.current;
    (async () => {
      try {
        const m = await loadMermaid();
        m.initialize({ startOnLoad: false, securityLevel: 'strict', theme: isDark() ? 'dark' : 'default', htmlLabels: false, flowchart: { htmlLabels: false } } as never);
        const { svg } = await m.render(`mmd-${++counter}`, mermaid);
        if (mine !== seq.current || !target.current) return;
        target.current.innerHTML = svg;
        const el = target.current.querySelector('svg');
        if (el) {
          // Fixed pixel size from the viewBox so pan/zoom math is predictable.
          const vb = el.getAttribute('viewBox')?.split(/\s+/).map(Number);
          if (vb && vb.length === 4) {
            el.setAttribute('width', String(vb[2]));
            el.setAttribute('height', String(vb[3]));
          }
          el.style.maxWidth = 'none';
        }
        svgMarkup.current = svg;
        setWarning(null);
        if (!userMoved.current) fit();
      } catch (err) {
        if (mine === seq.current) setWarning(`Could not render this version: ${(err as Error).message}`);
      }
    })();
  }, [mermaid, renderKey, fit]);

  return (
    <div className="canvas" data-testid="canvas">
      <div className="viewport" ref={viewport}>
        <div className="panzoom-target" ref={target} data-testid="diagram" />
        {!mermaid && <div className="empty">The diagram will appear here once the discussion turns to architecture.</div>}
      </div>
      {warning && <div className="warning" role="alert">{warning}</div>}
      <button className="btn fit" data-testid="fit" onClick={fit}>Fit</button>
    </div>
  );
});

export default DiagramCanvas;

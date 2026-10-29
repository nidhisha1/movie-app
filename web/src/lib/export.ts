function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const exportName = (sessionId: string, version: number, ext: string) => `diagram-${sessionId.slice(0, 6)}-v${version}.${ext}`;

export function downloadText(filename: string, text: string, mime = 'text/plain') {
  download(new Blob([text], { type: `${mime};charset=utf-8` }), filename);
}

/** Serialises an SVG with explicit size + namespace so it opens standalone. */
export function serializeSvg(svg: string): { markup: string; width: number; height: number } {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const el = doc.documentElement;
  const vb = el.getAttribute('viewBox')?.split(/[\s,]+/).map(Number);
  const width = vb?.[2] ?? parseFloat(el.getAttribute('width') ?? '800');
  const height = vb?.[3] ?? parseFloat(el.getAttribute('height') ?? '600');
  el.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  el.setAttribute('width', String(width));
  el.setAttribute('height', String(height));
  el.removeAttribute('style');
  return { markup: new XMLSerializer().serializeToString(el), width, height };
}

export function downloadSvg(filename: string, svg: string) {
  download(new Blob([serializeSvg(svg).markup], { type: 'image/svg+xml;charset=utf-8' }), filename);
}

export async function downloadPng(filename: string, svg: string, background: string, scale = 2) {
  const { markup, width, height } = serializeSvg(svg);
  const img = new Image();
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Could not rasterise the diagram'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png'));
    download(blob, filename);
  } finally {
    URL.revokeObjectURL(url);
  }
}

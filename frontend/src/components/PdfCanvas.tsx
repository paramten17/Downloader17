import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, RenderTask } from '../lib/pdf';

export function PdfCanvas({ pdf, page, width, thumbnail = false }: {
  pdf: PDFDocumentProxy; page: number; width: number; thumbnail?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(!thumbnail);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [text, setText] = useState('');

  useEffect(() => {
    if (!thumbnail || !wrapper.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: '100px' });
    observer.observe(wrapper.current);
    return () => observer.disconnect();
  }, [thumbnail]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let rendering: RenderTask | undefined;
    setStatus('loading');
    async function render() {
      try {
        const pdfPage = await pdf.getPage(page);
        if (cancelled || !canvas.current) return;
        const base = pdfPage.getViewport({ scale: 1 });
        const viewport = pdfPage.getViewport({ scale: width / base.width });
        const outputScale = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(12_000_000 / (viewport.width * viewport.height)));
        const node = canvas.current;
        node.width = Math.max(1, Math.floor(viewport.width * outputScale));
        node.height = Math.max(1, Math.floor(viewport.height * outputScale));
        node.style.width = `${viewport.width}px`;
        node.style.height = `${viewport.height}px`;
        const context = node.getContext('2d');
        if (!context) throw new Error('Canvas rendering is unavailable.');
        rendering = pdfPage.render({
          canvas: node,
          canvasContext: context,
          viewport,
          transform: outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0],
        });
        await rendering.promise;
        if (cancelled) return;
        setStatus('ready');
        if (!thumbnail) {
          try {
            const content = await pdfPage.getTextContent();
            if (!cancelled) setText(content.items.map(item => 'str' in item ? item.str : '').join(' '));
          } catch {
            // A text-extraction failure must not obscure a successfully rendered page.
          }
        }
      } catch {
        if (!cancelled) setStatus('error');
      }
    }
    void render();
    return () => { cancelled = true; rendering?.cancel(); };
  }, [pdf, page, width, thumbnail, visible]);

  return <div ref={wrapper} className={`pdf-canvas ${thumbnail ? 'is-thumbnail' : ''}`} data-render-state={status} aria-busy={status === 'loading'}>
    <canvas ref={canvas} role={thumbnail ? 'presentation' : 'img'} aria-label={thumbnail ? undefined : `PDF page ${page}${text ? `: ${text}` : ''}`} />
    {status === 'loading' && <span className="canvas-message" aria-hidden="true">{thumbnail ? '…' : 'Rendering page…'}</span>}
    {status === 'error' && <span className="canvas-message error" role={thumbnail ? undefined : 'alert'}>Could not preview {thumbnail ? 'page' : 'this page. Try another page or download the original PDF.'}</span>}
  </div>;
}

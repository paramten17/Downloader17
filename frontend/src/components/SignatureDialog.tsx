import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';

export function SignatureDialog({ onUse, onClose }: { onUse: (image: string, aspect: number) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<{ pointer: number; x: number; y: number } | null>(null);
  const [hasInk, setHasInk] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; dialog.current?.showModal(); return () => { alive.current = false; }; }, []);

  async function upload(file: File | undefined) {
    if (!file) return;
    setError('');
    if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 2 * 1024 * 1024) { setError('Choose a PNG or JPEG image up to 2 MB.'); return; }
    setLoading(true);
    try {
      const image = await createImageBitmap(file);
      if (image.width * image.height > 16_000_000) { image.close(); throw new Error('This image is too large. Use an image below 16 megapixels.'); }
      const output = window.document.createElement('canvas');
      const scale = Math.min(1, 1200 / image.width, 600 / image.height);
      output.width = Math.max(1, Math.round(image.width * scale)); output.height = Math.max(1, Math.round(image.height * scale));
      const context = output.getContext('2d');
      if (!context) throw new Error('Image processing is unavailable. Try drawing your signature instead.');
      context.drawImage(image, 0, 0, output.width, output.height); image.close();
      const data = output.toDataURL('image/png');
      if (data.length > 4_000_000) throw new Error('This image is too detailed. Use a smaller signature image.');
      if (alive.current) onUse(data, output.width / output.height);
    } catch (cause) { if (alive.current) setError(cause instanceof Error && cause.message.startsWith('This image') ? cause.message : 'This image could not be opened. Try another PNG or JPEG.'); }
    finally { if (alive.current) setLoading(false); }
  }

  return <dialog ref={dialog} className="privacy-dialog signature-dialog" aria-labelledby="signature-title" onCancel={onClose}>
    <div className="dialog-heading"><h2 id="signature-title">Add your signature</h2><button className="icon-button" aria-label="Close signature dialog" onClick={onClose}><Icon name="close" /></button></div>
    <p>Draw below, or choose a PNG or JPEG from your device. This adds a visual signature.</p>
    <canvas ref={canvas} width={600} height={200} className="signature-pad" aria-label="Draw your signature here, or use the image upload below" onPointerDown={event => {
      if (drawing.current || event.button !== 0) return;
      const rect = event.currentTarget.getBoundingClientRect();
      drawing.current = { pointer: event.pointerId, x: (event.clientX - rect.left) * 600 / rect.width, y: (event.clientY - rect.top) * 200 / rect.height };
      event.currentTarget.setPointerCapture(event.pointerId);
    }} onPointerMove={event => {
      const previous = drawing.current;
      if (!previous || previous.pointer !== event.pointerId) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const x = (event.clientX - rect.left) * 600 / rect.width, y = (event.clientY - rect.top) * 200 / rect.height;
      const context = event.currentTarget.getContext('2d');
      if (!context) return;
      context.beginPath(); context.moveTo(previous.x, previous.y); context.lineTo(x, y); context.lineWidth = 2.5; context.lineCap = 'round'; context.strokeStyle = '#243632'; context.stroke();
      drawing.current = { ...previous, x, y }; setHasInk(true);
    }} onPointerUp={() => { drawing.current = null; }} onPointerCancel={() => { drawing.current = null; }} />
    <div className="signature-actions"><button className="button secondary" onClick={() => { canvas.current?.getContext('2d')?.clearRect(0, 0, 600, 200); setHasInk(false); }}>Clear drawing</button><button className="button primary" disabled={!hasInk || loading} onClick={() => { if (canvas.current) onUse(canvas.current.toDataURL('image/png'), 3); }}>Use drawing</button></div>
    <label className="signature-upload">Or choose a signature image<input type="file" accept="image/png,image/jpeg" disabled={loading} onChange={event => { void upload(event.target.files?.[0]); event.target.value = ''; }} /></label>
    <p className="dialog-note">After adding it, choose where to place it on the PDF. You can move and resize it before export.</p>
    {error && <p role="alert" className="editor-error">{error}</p>}
  </dialog>;
}

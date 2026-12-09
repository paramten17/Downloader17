import { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from '../lib/pdf';
import { validatePdf } from '../lib/files';

export type OpenDocument = { file: File; pdf: PDFDocumentProxy; id: number };

export function usePdfDocument() {
  const [document, setDocument] = useState<OpenDocument | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const pending = useRef<PDFDocumentLoadingTask | null>(null);
  const current = useRef<OpenDocument | null>(null);

  const cancel = useCallback(() => {
    generation.current += 1;
    const task = pending.current;
    pending.current = null;
    if (task) void task.destroy().catch(() => {});
    setLoading(false);
  }, []);

  const close = useCallback(() => {
    cancel();
    const previous = current.current;
    current.current = null;
    setDocument(null);
    setError(null);
    if (previous) void previous.pdf.destroy().catch(() => {});
  }, [cancel]);

  const open = useCallback(async (file: File) => {
    cancel();
    const request = generation.current;
    setError(null);
    setLoading(true);
    let task: PDFDocumentLoadingTask | null = null;
    try {
      await validatePdf(file);
      if (generation.current !== request) return;
      const { loadPdf } = await import('../lib/pdf');
      if (generation.current !== request) return;
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (generation.current !== request) return;
      task = loadPdf(bytes);
      pending.current = task;
      const pdf = await task.promise;
      if (generation.current !== request) { await pdf.destroy(); return; }
      if (pdf.numPages < 1) throw new Error('This PDF has no pages to preview.');
      const previous = current.current;
      const next = { file, pdf, id: request };
      current.current = next;
      pending.current = null;
      setDocument(next);
      if (previous) void previous.pdf.destroy().catch(() => {});
    } catch (cause) {
      if (generation.current !== request) return;
      const name = cause instanceof Error ? cause.name : '';
      let message = 'We could not open this PDF. It may be damaged or unsupported. Try another file.';
      if (name === 'PasswordException') message = 'This PDF is password-protected. Unlock a copy before opening it here.';
      else if (cause instanceof Error && name === 'Error') message = cause.message;
      setError(message);
      pending.current = null;
      if (task) void task.destroy().catch(() => {});
    } finally {
      if (generation.current === request) setLoading(false);
    }
  }, [cancel]);

  useEffect(() => () => {
    generation.current += 1;
    if (pending.current) void pending.current.destroy().catch(() => {});
    if (current.current) void current.current.pdf.destroy().catch(() => {});
  }, []);

  return { document, loading, error, open, close, cancel, setError };
}

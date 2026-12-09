import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { editorReducer, emptyHistory, fitAnnotation } from '../lib/editor-model.ts';
import type { Annotation, EditorSnapshot, FormField, FormValue } from '../lib/editor-model.ts';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from '../lib/pdf';
import type { DocumentModel } from '../lib/page-session.ts';
import { remapPageSnapshot, retainedSources, samePages } from '../lib/page-model.ts';
import type { PageReference } from '../lib/page-model.ts';
import { validatePdf } from '../lib/files';

type Pending = { resolve: (value: unknown) => void; reject: (reason: Error) => void };

export function usePdfEditor(file: File, initialPdf: PDFDocumentProxy) {
  const [history, dispatch] = useReducer(editorReducer, undefined, emptyHistory);
  const [base, setBase] = useState<DocumentModel | null>(null);
  const [published, setPublished] = useState<DocumentModel & { pdf: PDFDocumentProxy; size: number }>({ pdf: initialPdf, size: file.size, pages: [], fields: [], warnings: [] });
  const publishedRef = useRef(published); publishedRef.current = published;
  const ownedPreview = useRef<PDFDocumentProxy | null>(null);
  const previewTask = useRef<PDFDocumentLoadingTask | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [pageBusy, setPageBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState<EditorSnapshot | null>(null);
  const worker = useRef<Worker | null>(null);
  const pending = useRef(new Map<number, Pending>());
  const sequence = useRef(0);

  const request = useCallback((type: 'init' | 'export' | 'preview' | 'import' | 'prune' | 'pages-download', payload: object, transfer: Transferable[] = []) => new Promise<unknown>((resolve, reject) => {
    if (!worker.current) { reject(new Error('The editor is not available. Reopen this document.')); return; }
    const id = ++sequence.current;
    pending.current.set(id, { resolve, reject });
    try { worker.current.postMessage({ id, type, ...payload }, transfer); }
    catch { pending.current.delete(id); reject(new Error('The local editing request could not be started. Reopen this PDF and try again.')); }
  }), []);

  useEffect(() => {
    let disposed = false;
    let instance: Worker;
    try { instance = new Worker(new URL('../lib/editor.worker.ts', import.meta.url), { type: 'module' }); }
    catch { setError('This browser could not start local editing. Try a current browser or download the original PDF.'); return; }
    worker.current = instance;
    instance.onmessage = event => {
      const waiter = pending.current.get(event.data.id);
      pending.current.delete(event.data.id);
      if (event.data.error) waiter?.reject(new Error(event.data.error));
      else waiter?.resolve(event.data.result);
    };
    instance.onerror = () => {
      setReady(false);
      setError('The local editing worker stopped. Download your original or reopen this PDF.');
      for (const waiter of pending.current.values()) waiter.reject(new Error('The editing worker stopped.'));
      pending.current.clear();
    };
    void (async () => {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (disposed) return;
        const result = await request('init', { bytes, name: file.name }, [bytes.buffer]) as DocumentModel;
        if (!disposed) { setBase(result); setPublished({ ...result, pdf: initialPdf, size: file.size }); setReady(true); }
      } catch {
        if (!disposed) setError('This PDF can be previewed, but its structure is not supported for editing. Try another PDF or download the original.');
      }
    })();
    return () => {
      disposed = true;
      instance.onmessage = null; instance.onerror = null;
      instance.terminate();
      if (previewTask.current) void previewTask.current.destroy().catch(() => {});
      if (ownedPreview.current) void ownedPreview.current.destroy().catch(() => {});
      if (worker.current === instance) worker.current = null;
      for (const waiter of pending.current.values()) waiter.reject(new Error('Document closed.'));
      pending.current.clear();
    };
  }, [file, request, initialPdf]);

  const pages = history.present.pages ?? base?.pages ?? published.pages;
  useEffect(() => {
    if (!ready || !base || samePages(pages, publishedRef.current.pages)) return;
    let disposed = false;
    let task: PDFDocumentLoadingTask | null = null;
    if (samePages(pages, base.pages)) {
      const previous = ownedPreview.current; ownedPreview.current = null;
      setPublished({ ...base, pdf: initialPdf, size: file.size }); setPreviewing(false);
      if (previous) void previous.destroy().catch(() => {});
      return;
    }
    setPreviewing(true); setError(null);
    void (async () => {
      try {
        const result = await request('preview', { pages }) as DocumentModel & { bytes: Uint8Array };
        if (disposed) return;
        const { loadPdf } = await import('../lib/pdf');
        if (disposed) return;
        const size = result.bytes.length;
        task = loadPdf(result.bytes); previewTask.current = task;
        const pdf = await task.promise;
        if (disposed) { await pdf.destroy(); return; }
        const previous = ownedPreview.current; ownedPreview.current = pdf; previewTask.current = null; task = null;
        setPublished({ pdf, size, pages: result.pages, fields: result.fields, warnings: result.warnings });
        if (previous) void previous.destroy().catch(() => {});
      } catch (cause) {
        if (!disposed) {
          setError(cause instanceof Error ? `Page changes were not applied: ${cause.message}` : 'Page changes could not be prepared. The previous document is retained.');
          dispatch({ type: 'rollback', pages });
        }
      } finally { if (!disposed) setPreviewing(false); }
    })();
    return () => { disposed = true; if (task) { void task.destroy().catch(() => {}); if (previewTask.current === task) previewTask.current = null; } };
  }, [pages, ready, base, request, file, initialPdf]);

  const retainedKey = useMemo(() => JSON.stringify(retainedSources([...history.past, history.present, ...history.future], base?.pages ?? [])), [history, base]);
  const retainedKeyRef = useRef(retainedKey); retainedKeyRef.current = retainedKey;
  const pruneImports = useCallback(() => { void request('prune', { keep: JSON.parse(retainedKeyRef.current) }).catch(() => {}); }, [request]);
  useEffect(() => { if (ready) pruneImports(); }, [ready, retainedKey, pruneImports]);

  const commit = useCallback((update: (state: EditorSnapshot) => EditorSnapshot) => dispatch({ type: 'commit', update }), []);
  const updateAnnotation = useCallback((id: string, patch: Partial<Annotation>) => commit(state => ({ ...state, annotations: state.annotations.map(item => item.id === id ? fitAnnotation(item, patch) : item) })), [commit]);
  const removeAnnotation = useCallback((id: string) => commit(state => ({ ...state, annotations: state.annotations.filter(item => item.id !== id) })), [commit]);
  const setField = useCallback((field: FormField, value: FormValue) => {
    if (field.readOnly || field.kind === 'unsupported') return;
    commit(state => {
      const values = { ...state.values, [field.name]: value };
      if (value === field.value) delete values[field.name];
      return { ...state, values };
    });
  }, [commit]);

  const changePages = (next: PageReference[]) => {
    if (!base || !next.length || samePages(pages, next)) return;
    commit(state => remapPageSnapshot(state, state.pages ?? base.pages, next));
    // Keep both undo history and the incoming plan, and release imports that
    // were added then discarded inside the organizer without ever being applied.
    void request('prune', { keep: [...new Set([...JSON.parse(retainedKeyRef.current) as string[], ...next.map(page => page.sourceId)])] }).catch(() => {});
  };
  async function importFiles(files: File[]): Promise<PageReference[]> {
    setPageBusy(true);
    try {
      const payload: { id: string; name: string; bytes: Uint8Array }[] = [];
      for (const file of files) { await validatePdf(file); payload.push({ id: `source-${crypto.randomUUID()}`, name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }); }
      return await request('import', { files: payload }, payload.map(file => file.bytes.buffer)) as PageReference[];
    } finally { setPageBusy(false); }
  }
  async function downloadPages(next: PageReference[], mode: 'extract' | 'split', size = 1) {
    setPageBusy(true);
    try {
      const snapshot = remapPageSnapshot(history.present, pages, next);
      return await request('pages-download', { snapshot, mode, size }) as { bytes: Uint8Array; extension: 'pdf' | 'zip'; count: number };
    } finally { setPageBusy(false); }
  }

  async function exportPdf() {
    setExporting(true); setError(null);
    try {
      const snapshot = history.present;
      const bytes = await request('export', { snapshot }) as Uint8Array;
      setSavedSnapshot(snapshot);
      return bytes;
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Export failed. Your edits remain in the workspace.'); return null; }
    finally { setExporting(false); }
  }

  const hasChanges = history.present.annotations.length > 0 || Object.keys(history.present.values).length > 0 || Boolean(base && !samePages(pages, base.pages));
  return { history, fields: published.fields, warnings: published.warnings, pdf: published.pdf, displayPages: published.pages, size: published.size, pages, ready, exporting, previewing: previewing || !samePages(pages, published.pages), pageBusy, error, setError, commit, updateAnnotation, removeAnnotation, setField, exportPdf,
    changePages, importFiles, downloadPages, pruneImports, cancelPages: () => worker.current?.postMessage({ type: 'cancel-pages' }),
    undo: () => dispatch({ type: 'undo' }), redo: () => dispatch({ type: 'redo' }),
    hasChanges,
    dirty: hasChanges && history.present !== savedSnapshot,
  };
}

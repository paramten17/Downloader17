import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from '../lib/pdf';
import { MAX_PAGE_COUNT, movePages, parsePageRange, samePages } from '../lib/page-model.ts';
import type { PageReference } from '../lib/page-model.ts';
import { Icon } from './Icon';
import { PdfCanvas } from './PdfCanvas';

type Download = { bytes: Uint8Array; extension: 'pdf' | 'zip'; count: number };
export function PageOrganizer({ pages, displayPages, pdf, fileName, busy, onImport, onDownload, onApply, onClose, onPrune, onCancelTask, onSave }: {
  pages: PageReference[]; displayPages: PageReference[]; pdf: PDFDocumentProxy; fileName: string; busy: boolean;
  onImport: (files: File[]) => Promise<PageReference[]>; onDownload: (pages: PageReference[], mode: 'extract' | 'split', size?: number) => Promise<Download>;
  onApply: (pages: PageReference[]) => void; onClose: () => void; onPrune: () => void; onCancelTask: () => void; onSave: (blob: Blob, name: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null), input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(pages);
  const [selection, setSelection] = useState(new Set<string>());
  const [range, setRange] = useState('');
  const [insertAfter, setInsertAfter] = useState(String(pages.length));
  const [splitSize, setSplitSize] = useState('1');
  const [group, setGroup] = useState(0);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [operation, setOperation] = useState('');
  const insertMode = useRef(false), dragged = useRef<string | null>(null);
  const alive = useRef(true), applied = useRef(false);
  const working = busy || Boolean(operation);
  const perGroup = 12, first = group * perGroup, last = Math.min(first + perGroup, draft.length);
  const originalPositions = new Map(displayPages.map((page, index) => [page.id, index]));
  useEffect(() => {
    alive.current = true; dialog.current?.showModal();
    return () => { alive.current = false; if (!applied.current) onPrune(); };
  }, [onPrune]);
  useEffect(() => { if (first >= draft.length) setGroup(Math.max(0, Math.ceil(draft.length / perGroup) - 1)); }, [draft.length, first]);
  useEffect(() => {
    if (samePages(draft, pages)) return;
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [draft, pages]);

  function update(next: PageReference[], message = '') {
    setDraft(next); setError(''); setNotice(message);
    setSelection(current => new Set([...current].filter(id => next.some(page => page.id === id))));
  }
  function close() { if (working) onCancelTask(); onClose(); }
  async function importFiles(files: File[], insert: boolean) {
    if (!files.length || working) return;
    const at = insert ? Number(insertAfter) : draft.length;
    if (insert && !insertAfter.trim() || !Number.isInteger(at) || at < 0 || at > draft.length) { setError(`Insert after a page from 0 to ${draft.length}. Use 0 for the beginning.`); return; }
    setOperation('Opening PDFs locally…'); setError('');
    try {
      const imported = await onImport(files);
      if (!alive.current) { onPrune(); return; }
      update([...draft.slice(0, at), ...imported, ...draft.slice(at)], `${imported.length} pages added to the draft.`);
      setSelection(new Set(imported.map(page => page.id))); setGroup(Math.floor(at / perGroup));
    } catch (cause) { if (alive.current) setError(cause instanceof Error ? cause.message : 'These PDFs could not be imported.'); }
    finally { if (alive.current) setOperation(''); }
  }
  async function download(mode: 'extract' | 'split') {
    const output = mode === 'extract' ? draft.filter(page => selection.has(page.id)) : draft;
    if (!output.length) { setError('Select at least one page to extract.'); return; }
    setOperation(mode === 'split' ? 'Preparing split PDFs locally…' : 'Preparing selected pages locally…'); setError('');
    try {
      const result = await onDownload(output, mode, Number(splitSize));
      if (!alive.current) return;
      onSave(new Blob([result.bytes.slice().buffer as ArrayBuffer], { type: result.extension === 'zip' ? 'application/zip' : 'application/pdf' }), `${fileName.replace(/\.pdf$/i, '')}-${mode === 'split' ? 'split' : 'selected'}.${result.extension}`);
      setNotice(mode === 'split' ? `Download started: ZIP containing ${result.count} PDFs.` : `Download started: ${output.length} selected pages.`);
    } catch (cause) { if (alive.current) setError(cause instanceof Error ? cause.message : 'Page download failed. Your workspace is unchanged.'); }
    finally { if (alive.current) setOperation(''); }
  }

  return <dialog ref={dialog} className="page-organizer" aria-labelledby="organizer-heading" onCancel={close} onDrop={event => {
    if (event.dataTransfer.files.length) { event.preventDefault(); void importFiles(Array.from(event.dataTransfer.files), false); }
  }} onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }}>
    <header className="organizer-header"><div><p className="eyebrow">PDF PAGE TOOLS</p><h2 id="organizer-heading">Organize your pages</h2><p>Changes take effect when you apply them. Your form entries and added items are kept.</p></div><button className="icon-button" aria-label="Close page organizer" onClick={close}><Icon name="close" /></button></header>
    <input className="sr-only" ref={input} type="file" accept=".pdf,application/pdf" multiple aria-label="Choose PDFs to merge or insert" onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ''; void importFiles(files, insertMode.current); }} />
    <div className="organizer-imports"><button className="button secondary" disabled={working} onClick={() => { insertMode.current = false; input.current?.click(); }}><Icon name="pages" size={17} />Merge PDFs at end</button><div><label htmlFor="insert-after">Insert after page</label><input id="insert-after" type="number" min="0" max={draft.length} value={insertAfter} disabled={working} onChange={event => setInsertAfter(event.target.value)} /><button className="button secondary" disabled={working} onClick={() => { insertMode.current = true; input.current?.click(); }}>Insert PDFs</button></div></div>
    <div className="organizer-actions"><label className="select-all"><input type="checkbox" disabled={working} checked={selection.size === draft.length} onChange={event => setSelection(event.target.checked ? new Set(draft.map(page => page.id)) : new Set())} />Select all</label><span>{selection.size} selected</span><button disabled={working || !selection.size} onClick={() => update(movePages(draft, selection, -1), 'Selected pages moved earlier.')}>Move earlier</button><button disabled={working || !selection.size} onClick={() => update(movePages(draft, selection, 1), 'Selected pages moved later.')}>Move later</button><button disabled={working || !selection.size} onClick={() => update(draft.map(page => selection.has(page.id) ? { ...page, rotation: (page.rotation + 270) % 360 } : page), 'Selected pages rotated left.')}>Rotate left</button><button disabled={working || !selection.size} onClick={() => update(draft.map(page => selection.has(page.id) ? { ...page, rotation: (page.rotation + 90) % 360 } : page), 'Selected pages rotated right.')}>Rotate right</button><button className="delete-pages" disabled={working || !selection.size} onClick={() => {
      if (selection.size === draft.length) { setError('Keep at least one page. You can extract the selected pages into a separate PDF.'); return; }
      update(draft.filter(page => !selection.has(page.id)), 'Selected pages removed from the draft.');
    }}>Delete</button></div>
    <form className="organizer-range" onSubmit={event => { event.preventDefault(); try { setSelection(new Set(parsePageRange(range, draft.length).map(index => draft[index].id))); setError(''); } catch (cause) { setError((cause as Error).message); } }}><label htmlFor="page-range">Select pages</label><input id="page-range" placeholder="1, 3-5" value={range} disabled={working} onChange={event => setRange(event.target.value)} /><button className="button secondary" disabled={working}>Select range</button><span>Drag pages to reorder, or use Move earlier/later.</span></form>
    {error && <div className="organizer-error" role="alert">{error}</div>}
    <div className="organizer-grid" aria-label="Pages in draft order" aria-busy={working}>{draft.slice(first, last).map((page, index) => {
      const position = first + index, original = originalPositions.get(page.id), current = original === undefined ? undefined : displayPages[original];
      const rotation = current ? ((page.rotation - current.rotation) % 360 + 360) % 360 : 0;
      return <article key={page.id} className={`page-card ${selection.has(page.id) ? 'page-card-selected' : ''}`} draggable={!working} onDragStart={event => { dragged.current = page.id; event.dataTransfer.setData('application/x-paperdesk-page', page.id); event.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => { dragged.current = null; }} onDragOver={event => { if (dragged.current && !working) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; } }} onDrop={event => {
        if (!dragged.current || working || event.dataTransfer.files.length) return;
        event.preventDefault(); event.stopPropagation();
        const from = draft.findIndex(item => item.id === dragged.current);
        if (from < 0 || from === position) return;
        const next = [...draft], [moved] = next.splice(from, 1); next.splice(position, 0, moved);
        update(next, 'Page order updated.'); setSelection(new Set([moved.id])); dragged.current = null;
      }}>
        <label className="page-card-label"><input type="checkbox" aria-label={`Select page ${position + 1}`} checked={selection.has(page.id)} disabled={working} onChange={event => setSelection(previous => { const next = new Set(previous); if (event.target.checked) next.add(page.id); else next.delete(page.id); return next; })} /><strong>Page {position + 1}</strong><span>{page.rotation}°</span></label>
        <div className="page-card-preview">{original !== undefined ? <div style={{ transform: `rotate(${rotation}deg) scale(${rotation === 90 || rotation === 270 ? .75 : 1})` }}><PdfCanvas pdf={pdf} page={original + 1} width={85} thumbnail /></div> : <div className="imported-page-placeholder"><Icon name="file" size={32} /><span>Imported page</span></div>}</div>
        <p className="page-card-source" title={page.sourceName}>{page.sourceName}</p><p className="page-card-origin">Source page {page.index + 1}</p>
      </article>;
    })}</div>
    <div className="organizer-pagination"><span>Pages {first + 1}–{last} of {draft.length}</span><div><button className="icon-button" aria-label="Previous organizer pages" disabled={group === 0 || working} onClick={() => setGroup(value => value - 1)}><Icon name="left" /></button><button className="icon-button" aria-label="Next organizer pages" disabled={last === draft.length || working} onClick={() => setGroup(value => value + 1)}><Icon name="right" /></button></div></div>
    <div className="organizer-downloads"><button className="button secondary" disabled={working || !selection.size} onClick={() => void download('extract')}>Extract selected PDF</button><div><label htmlFor="split-size">Pages per split file</label><input id="split-size" type="number" min="1" max={draft.length} value={splitSize} disabled={working} onChange={event => setSplitSize(event.target.value)} /><button className="button secondary" disabled={working} onClick={() => void download('split')}>Download split ZIP</button></div></div>
    <div className="organizer-note"><p>Downloads include edits on retained pages. Imported pages get a full preview after applying. Up to 100 MB of source PDFs per session and {MAX_PAGE_COUNT} pages per output PDF.</p><details><summary>Preserved content and limitations</summary><p>Form fields remain interactive; imported names are grouped to keep values independent. Bookmarks, internal links, calculation scripts, and document-level metadata are not carried over. Page changes invalidate existing digital signatures. Deleting pages is not secure redaction.</p></details></div>
    <footer className="organizer-footer"><span role="status">{operation || notice || 'All work happens on your device.'}</span><div><button className="button secondary" disabled={working || samePages(draft, pages)} onClick={() => { update(pages, 'Draft reset.'); setSelection(new Set()); setGroup(0); onPrune(); }}>Reset draft</button><button className="button secondary" onClick={close}>{working ? 'Cancel operation' : 'Cancel'}</button><button className="button primary" disabled={working || samePages(draft, pages)} onClick={() => {
      if (draft.length > MAX_PAGE_COUNT) { setError(`Keep at most ${MAX_PAGE_COUNT} pages per output PDF.`); return; }
      applied.current = true; onApply(draft);
    }}>Apply page changes</button></div></footer>
  </dialog>;
}

import { useEffect, useRef, useState } from 'react';
import type { OpenDocument } from '../hooks/usePdfDocument';
import { Icon } from './Icon';
import { PdfCanvas } from './PdfCanvas';
import { usePdfEditor } from '../hooks/usePdfEditor';
import { AnnotationLayer, type Widget } from './AnnotationLayer';
import { EditorPanel } from './EditorPanel';
import { SignatureDialog } from './SignatureDialog';
import type { AnnotationKind, PageGeometry } from '../lib/editor-model.ts';
import { PageOrganizer } from './PageOrganizer';
import type { PageReference } from '../lib/page-model.ts';

export function formatSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function Workspace({ document, onOpen, onClose, onDirtyChange, busy = false, startWithPages = false }: {
  document: OpenDocument; onOpen: () => void; onClose: () => void; onDirtyChange: (dirty: boolean) => void; busy?: boolean; startWithPages?: boolean;
}) {
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [zoom, setZoom] = useState('fit');
  const [containerWidth, setContainerWidth] = useState(800);
  const [naturalWidth, setNaturalWidth] = useState(612);
  const [thumbnailGroup, setThumbnailGroup] = useState(0);
  const [notice, setNotice] = useState('');
  const [tool, setTool] = useState<AnnotationKind | 'select' | 'forms'>('select');
  const [selected, setSelected] = useState<string | null>(null);
  const [signatureOpen, setSignatureOpen] = useState(false);
  const [signatureImage, setSignatureImage] = useState<string>();
  const [signatureAspect, setSignatureAspect] = useState(3);
  const [optionsOpen, setOptionsOpen] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1150px)').matches);
  const [pageView, setPageView] = useState<{ pdf: OpenDocument['pdf']; page: number; geometry: PageGeometry; widgets: Widget[] } | null>(null);
  const [pagesOpen, setPagesOpen] = useState(false);
  const editor = usePdfEditor(document.file, document.pdf);
  const startupPages = useRef(startWithPages);
  const followedPage = useRef<string | null>(null);
  const active = useRef(true);
  const area = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { file } = document;
  const pdf = editor.pdf;
  const disabled = !editor.ready || editor.exporting || editor.previewing || editor.pageBusy || busy;
  const geometry = pageView?.page === page && pageView.pdf === pdf ? pageView.geometry : undefined;
  const annotations = editor.history.present.annotations.filter(item => item.page === page);
  const selectedItem = annotations.find(item => item.id === selected);
  const pagesPerGroup = 20;
  const firstThumbnail = thumbnailGroup * pagesPerGroup + 1;
  const lastThumbnail = Math.min(firstThumbnail + pagesPerGroup - 1, pdf.numPages);
  const width = zoom === 'fit' ? Math.max(140, Math.min(960, containerWidth - 48)) : naturalWidth * Number(zoom);

  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => { if (editor.ready && startupPages.current) { startupPages.current = false; setPagesOpen(true); } }, [editor.ready]);
  useEffect(() => {
    const position = followedPage.current ? editor.displayPages.findIndex(item => item.id === followedPage.current) : -1;
    const next = position >= 0 ? position + 1 : Math.min(page, pdf.numPages);
    setPage(next); setPageInput(String(next)); setThumbnailGroup(Math.floor((next - 1) / pagesPerGroup)); setSelected(null);
    followedPage.current = editor.displayPages[next - 1]?.id ?? null;
  // Follow a stable page when the organizer applies, undoes, or redoes a change.
  }, [pdf, editor.displayPages]);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => { onDirtyChange(editor.dirty); return () => onDirtyChange(false); }, [editor.dirty, onDirtyChange]);
  useEffect(() => {
    if (!editor.dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [editor.dirty]);
  useEffect(() => {
    if (!area.current) return;
    const observer = new ResizeObserver(([entry]) => setContainerWidth(entry.contentRect.width));
    observer.observe(area.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const p = await pdf.getPage(page);
      const view = p.getViewport({ scale: 1 });
      const data = await p.getAnnotations({ intent: 'display' });
      const widgets: Widget[] = data.filter(annotation => annotation.subtype === 'Widget' && annotation.fieldName && annotation.rect && !annotation.hidden && !(annotation.annotationFlags & 34)).map(annotation => {
        const rect = view.convertToViewportRectangle(annotation.rect);
        return { name: annotation.fieldName, x: Math.min(rect[0], rect[2]) / view.width, y: Math.min(rect[1], rect[3]) / view.height, width: Math.abs(rect[2] - rect[0]) / view.width, height: Math.abs(rect[3] - rect[1]) / view.height, option: annotation.buttonValue, fontSize: annotation.defaultAppearanceData?.fontSize };
      });
      if (!cancelled) { setNaturalWidth(view.width); setPageView({ pdf, page, geometry: { width: view.width, height: view.height, transform: [...view.transform] }, widgets }); }
    })().catch(() => { if (!cancelled) setNotice('Editing is unavailable on this page. You can still download the original PDF.'); });
    return () => { cancelled = true; };
  }, [pdf, page]);
  useEffect(() => { if (area.current) area.current.scrollTop = 0; }, [page]);

  function goToPage(next: number) {
    if (!Number.isInteger(next) || next < 1 || next > pdf.numPages) {
      setPageInput(String(page));
      setNotice(`Enter a page number from 1 to ${pdf.numPages}.`);
      return;
    }
    setPage(next);
    followedPage.current = editor.displayPages[next - 1]?.id ?? null;
    setSelected(null);
    setPageInput(String(next));
    setThumbnailGroup(Math.floor((next - 1) / pagesPerGroup));
    setNotice('');
  }
  function applyPages(next: PageReference[]) {
    followedPage.current = editor.displayPages[page - 1]?.id ?? null;
    editor.changePages(next); setPagesOpen(false); setSelected(null);
  }

  function saveDownload(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const anchor = window.document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    window.document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    // Allow the browser to begin reading the Blob before releasing the URL.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function downloadOriginal() { saveDownload(file, file.name); setNotice('Original PDF download started.'); }
  async function downloadEdited() {
    const bytes = await editor.exportPdf();
    if (!bytes || !active.current) return;
    saveDownload(new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' }), `${file.name.replace(/\.pdf$/i, '')}-edited.pdf`);
    setNotice('Edited PDF download started. Your form values remain editable in the PDF.');
  }

  return <section className="workspace" aria-label="PDF workspace">
    <div className="document-heading">
      <div className="document-title"><span className="document-icon"><Icon name="file" size={23} /></span><div><h1 ref={heading} tabIndex={-1}>{file.name}</h1><p>{pdf.numPages} {pdf.numPages === 1 ? 'page' : 'pages'}<span>·</span>{formatSize(editor.size)}<span>·</span>Local workspace</p></div></div>
      <div className="document-actions"><button className="button secondary" disabled={editor.exporting || busy} onClick={onOpen}><Icon name="upload" />Open another</button><button className="button secondary" onClick={downloadOriginal}>Original</button><button className="button primary" disabled={disabled || !editor.hasChanges} onClick={() => void downloadEdited()}><Icon name="download" />{editor.exporting ? 'Preparing PDF…' : 'Download edited'}</button></div>
    </div>
    {editor.error && <div className="editor-alert" role="alert"><span>{editor.error}</span><button className="icon-button" aria-label="Dismiss editing error" onClick={() => editor.setError(null)}><Icon name="close" size={16} /></button></div>}
    {editor.warnings.map(warning => <p key={warning} className="editor-warning">{warning}</p>)}
    <div className="editing-toolbar" role="toolbar" aria-label="PDF editing tools">
      {([['select', 'Select'], ['forms', 'Form fields'], ['text', 'Text'], ['check', 'Checkmark'], ['date', 'Date'], ['signature', 'Signature'], ['highlight', 'Highlight'], ['draw', 'Draw'], ['note', 'Note']] as const).map(([name, label]) => <button key={name} aria-pressed={tool === name} disabled={disabled || !geometry} onClick={() => {
        setSelected(null);
        if (name === 'signature') { setSignatureOpen(true); return; }
        setTool(name); if (name === 'forms') setOptionsOpen(true);
      }}>{label}</button>)}
      <span className="editing-toolbar-divider" />
      <button disabled={disabled || !editor.history.past.length} onClick={editor.undo}>Undo</button><button disabled={disabled || !editor.history.future.length} onClick={editor.redo}>Redo</button>
      <button className="organize-pages-button" disabled={disabled} onClick={() => setPagesOpen(true)}><Icon name="pages" size={16} />Organize pages</button>
      <button className="options-toggle" aria-expanded={optionsOpen} onClick={() => setOptionsOpen(value => !value)}>Options</button>
    </div>
    <div className="editor-instructions" role="status">{editor.previewing ? 'Applying page changes locally…' : !editor.ready && !editor.error ? 'Preparing local editing tools…' : tool === 'select' ? 'Select an added item to edit it. Use a tool to place something new.' : tool === 'forms' ? 'Fill fields on the page or use the form controls in Options.' : tool === 'draw' ? 'Draw on the page. Each stroke can be moved, resized, or removed.' : `Click the page to add ${tool === 'signature' ? 'your signature' : tool === 'check' ? 'a checkmark' : `a ${tool}`}, or focus the editing surface and press Enter.`}</div>
    <div className="viewer">
      <div className="viewer-toolbar">
        <div className="toolbar-group"><span className="preview-badge">{editor.dirty ? 'Unsaved edits' : editor.hasChanges ? 'Export prepared' : 'Workspace'}</span><span className="toolbar-hint">{editor.history.present.annotations.length} added items</span></div>
        <div className="toolbar-controls">
          <div className="page-control">
            <button className="icon-button" aria-label="Previous page" disabled={page === 1} onClick={() => goToPage(page - 1)}><Icon name="left" size={18} /></button>
            <form onSubmit={event => { event.preventDefault(); goToPage(Number(pageInput)); }}>
              <label className="sr-only" htmlFor="page-number">Page number</label><input id="page-number" type="number" min="1" max={pdf.numPages} value={pageInput} onChange={event => setPageInput(event.target.value)} onBlur={() => goToPage(Number(pageInput))} /><span>of {pdf.numPages}</span>
            </form>
            <button className="icon-button" aria-label="Next page" disabled={page === pdf.numPages} onClick={() => goToPage(page + 1)}><Icon name="right" size={18} /></button>
          </div>
          <span className="toolbar-divider" />
          <label className="sr-only" htmlFor="zoom">Zoom</label><select id="zoom" value={zoom} onChange={event => setZoom(event.target.value)}><option value="fit">Fit width</option>{[0.5, 0.75, 1, 1.25, 1.5, 2].map(value => <option key={value} value={value}>{value * 100}%</option>)}</select>
          <button className="icon-button close-document" aria-label="Close document" onClick={onClose}><Icon name="close" size={18} /></button>
        </div>
      </div>
      <div className="viewer-body">
        <aside className="thumbnails" aria-label="Page thumbnails">
          <div className="thumbnail-heading"><span>Pages</span><span>{pdf.numPages}</span></div>
          <div className="thumbnail-list">{Array.from({ length: lastThumbnail - firstThumbnail + 1 }, (_, index) => firstThumbnail + index).map(number => <button key={number} className={`thumbnail-button ${page === number ? 'selected' : ''}`} aria-label={`Go to page ${number}`} aria-current={page === number ? 'page' : undefined} onClick={() => goToPage(number)}><PdfCanvas pdf={pdf} page={number} width={100} thumbnail /><span>{number}</span></button>)}</div>
          {pdf.numPages > pagesPerGroup && <div className="thumbnail-pagination"><span>{firstThumbnail}–{lastThumbnail}</span><div><button className="icon-button" aria-label="Previous thumbnails" disabled={thumbnailGroup === 0} onClick={() => setThumbnailGroup(value => value - 1)}><Icon name="left" size={16} /></button><button className="icon-button" aria-label="Next thumbnails" disabled={lastThumbnail === pdf.numPages} onClick={() => setThumbnailGroup(value => value + 1)}><Icon name="right" size={16} /></button></div></div>}
        </aside>
        <div className="canvas-scroll" ref={area} tabIndex={0} role="region" aria-label="Document preview"><div className="page-stage" style={{ minWidth: width + 48 }}><div className="editable-page" style={{ width }}><PdfCanvas key={page} pdf={pdf} page={page} width={width} />{geometry && <AnnotationLayer geometry={geometry} width={width} page={page} annotations={annotations} tool={tool} image={signatureImage} imageAspect={signatureAspect} selected={selected} fields={editor.fields} values={editor.history.present.values} widgets={pageView!.widgets} disabled={disabled} onAdd={item => { editor.commit(state => ({ ...state, annotations: [...state.annotations, item] })); if (item.kind !== 'draw') setTool('select'); setOptionsOpen(true); }} onSelect={id => { setSelected(id); if (id) setOptionsOpen(true); }} onUpdate={editor.updateAnnotation} onRemove={editor.removeAnnotation} onField={editor.setField} />}</div></div></div>
        {optionsOpen && <EditorPanel fields={editor.fields} values={editor.history.present.values} selected={selectedItem} onField={editor.setField} onUpdate={editor.updateAnnotation} onRemove={editor.removeAnnotation} disabled={disabled} />}
      </div>
      <div className="viewer-footer"><span><Icon name="shield" size={14} />Only on your device</span><span role="status" aria-live="polite">{notice || `Page ${page} of ${pdf.numPages}`}</span></div>
    </div>
    {signatureOpen && <SignatureDialog onClose={() => setSignatureOpen(false)} onUse={(image, aspect) => { setSignatureImage(image); setSignatureAspect(aspect); setSignatureOpen(false); setTool('signature'); }} />}
    {pagesOpen && <PageOrganizer pages={editor.pages} displayPages={editor.displayPages} pdf={pdf} fileName={file.name} busy={editor.pageBusy} onImport={editor.importFiles} onDownload={editor.downloadPages} onApply={applyPages} onClose={() => setPagesOpen(false)} onPrune={editor.pruneImports} onCancelTask={editor.cancelPages} onSave={saveDownload} />}
  </section>;
}

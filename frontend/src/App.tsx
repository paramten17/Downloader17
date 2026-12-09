import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from './components/Icon';
import { Workspace } from './components/Workspace';
import { usePdfDocument } from './hooks/usePdfDocument';

const tools: { name: string; description: string; icon: IconName; category: string }[] = [
  { name: 'PDF workspace', description: 'Open a PDF, explore its pages, and find what you need.', icon: 'file', category: 'Available now' },
  { name: 'Fill & sign', description: 'Complete forms, add notes, and put your signature on it.', icon: 'pen', category: 'Available now' },
  { name: 'Organize pages', description: 'Bring PDFs together. Split, reorder, and rotate pages.', icon: 'pages', category: 'Available now' },
  { name: 'Convert files', description: 'Turn images into PDFs and PDF pages into images.', icon: 'convert', category: 'Planned' },
  { name: 'Extract text', description: 'Get copyable text from scanned documents with local OCR.', icon: 'scan', category: 'Planned' },
  { name: 'Compress PDFs', description: 'Make room with smaller files and adjustable quality.', icon: 'compress', category: 'Planned' },
];

export function App() {
  const { document, loading, error, open, close, cancel, setError } = usePdfDocument();
  const input = useRef<HTMLInputElement>(null);
  const privacy = useRef<HTMLDialogElement>(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const [sampleLoading, setSampleLoading] = useState(false);
  const sampleRequest = useRef<AbortController | null>(null);
  const dirty = useRef(false);
  const requestedOrganizer = useRef(false);
  const onDirtyChange = useCallback((value: boolean) => { dirty.current = value; }, []);
  const canDiscard = () => !dirty.current || window.confirm('You have edits that have not been downloaded. Discard them and continue?');

  useEffect(() => () => sampleRequest.current?.abort(), []);
  function stopSample() { sampleRequest.current?.abort(); sampleRequest.current = null; setSampleLoading(false); }
  function closeDocument() { if (!canDiscard()) return; stopSample(); close(); }
  function chooseFile() { stopSample(); requestedOrganizer.current = false; input.current?.click(); }
  function choosePageFiles() { chooseFile(); requestedOrganizer.current = true; }
  function acceptFiles(files: FileList | null) {
    if (!files?.length) return;
    stopSample();
    if (files.length !== 1) { setError('Open one PDF first, then use Organize pages to merge or insert additional PDFs.'); return; }
    if (!canDiscard()) return;
    void open(files[0]);
  }
  async function sample() {
    stopSample();
    const request = new AbortController();
    sampleRequest.current = request;
    setSampleLoading(true);
    setError(null);
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}sample.pdf`, { signal: request.signal });
      if (!response.ok) throw new Error();
      const blob = await response.blob();
      if (request.signal.aborted) return;
      await open(new File([blob], 'PaperDesk-welcome.pdf', { type: 'application/pdf' }));
    } catch { if (!request.signal.aborted) setError('The sample could not be loaded. You can still choose a PDF from your device.'); }
    finally { if (sampleRequest.current === request) { sampleRequest.current = null; setSampleLoading(false); } }
  }

  return <div className={`app ${document ? 'has-document' : ''}`}
    onDragEnter={event => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); dragDepth.current += 1; setDragging(true); } }}
    onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }}
    onDragLeave={event => { event.preventDefault(); dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragging(false); }}
    onDrop={event => { const handled = event.defaultPrevented; event.preventDefault(); dragDepth.current = 0; setDragging(false); if (!handled) acceptFiles(event.dataTransfer.files); }}>
    <a href="#main" className="skip-link">Skip to workspace</a>
    <input ref={input} className="sr-only" type="file" accept=".pdf,application/pdf" tabIndex={-1} aria-label="Choose a PDF file" onChange={event => { acceptFiles(event.target.files); event.target.value = ''; }} />
    <aside className="sidebar" aria-label="Main navigation">
      <button className="brand" onClick={closeDocument} aria-label="PaperDesk home"><span className="brand-mark"><Icon name="file" size={24} /></span><span>PaperDesk<span className="brand-dot">.</span></span></button>
      <div className="sidebar-section"><p className="eyebrow">YOUR WORKSPACE</p><nav><button className={`nav-item ${!document ? 'active' : ''}`} onClick={closeDocument} aria-current={!document ? 'page' : undefined}><Icon name="grid" />All tools</button><button className={`nav-item ${document ? 'active' : ''}`} onClick={document ? () => window.document.getElementById('main')?.focus() : chooseFile} aria-current={document ? 'page' : undefined}><Icon name="file" />PDF workspace</button></nav></div>
      <div className="sidebar-section coming-section"><p className="eyebrow">ON THE WAY</p>{tools.slice(3).map(tool => <div className="planned-nav" key={tool.name}><Icon name={tool.icon} size={18} /><span>{tool.name}</span></div>)}<p className="sidebar-caption">A few useful tools.<br />One step at a time.</p></div>
      <button className="privacy-card" onClick={() => privacy.current?.showModal()}><Icon name="shield" size={22} /><strong>Local by design</strong><span>Your files stay on your device.</span><span className="privacy-link">How it works<Icon name="arrow" size={15} /></span></button>
      <div className="sidebar-footer"><span className="status-dot" />Browser-only workspace<span className="version">v0.3</span></div>
    </aside>
    <div className="main-shell">
      <header className="topbar"><div className="breadcrumb"><span>Workspace</span><span>/</span><strong>{document ? 'PDF workspace' : 'All tools'}</strong></div><button className="local-badge" onClick={() => privacy.current?.showModal()}><Icon name="shield" size={15} />Files stay on your device</button></header>
      <main id="main" tabIndex={-1}>
        {error && <div className="error-banner" role="alert"><Icon name="info" /><span>{error}</span><button className="icon-button" aria-label="Dismiss error" onClick={() => setError(null)}><Icon name="close" size={18} /></button></div>}
        {loading && <div className="loading-banner" role="status"><span className="spinner" />Opening your PDF locally…<button onClick={cancel} className="text-button">Cancel</button></div>}
        {document ? <Workspace key={document.id} document={document} onOpen={chooseFile} onClose={closeDocument} onDirtyChange={onDirtyChange} busy={loading} startWithPages={requestedOrganizer.current} /> : <div className="home">
          <section className="welcome"><div><p className="eyebrow welcome-label"><span />A LITTLE LESS PAPERWORK</p><h1>Your documents.<br /><span>Your workspace.</span></h1><p className="welcome-description">A clear space for everyday document tasks.<br className="desktop-break" /> Open a PDF to get started. Your files stay with you.</p></div><div className="paper-illustration" aria-hidden="true"><div className="paper-back" /><div className="paper-front"><span className="paper-fold" /><Icon name="file" size={26} /><span className="paper-line long" /><span className="paper-line" /><span className="paper-line short" /><span className="paper-stamp"><Icon name="check" size={20} /></span><span className="paper-corner">PDF</span></div><span className="illustration-plus">+</span><span className="illustration-dot" /></div></section>
          <section className={`dropzone ${dragging ? 'dragging' : ''}`} aria-label="Open a PDF"><span className="dropzone-icon"><Icon name="upload" size={23} /></span><h2>Drop a PDF. Make yourself at home.</h2><p>Drag a file here, or choose one from your device.</p><button className="button primary" onClick={chooseFile} disabled={loading}><Icon name="file" size={18} />Open a PDF<Icon name="arrow" size={17} /></button><div className="dropzone-meta">PDF files up to 50 MB<span>·</span>No account needed</div></section>
          <div className="sample-row"><span>Just looking around?</span><button className="text-button" disabled={sampleLoading || loading} onClick={() => void sample()}>{sampleLoading ? 'Opening sample…' : 'Try a sample PDF'}<Icon name="arrow" size={15} /></button></div>
          <section className="tools-section" aria-labelledby="tools-heading"><div className="section-heading"><h2 id="tools-heading">A tool for the task</h2><span>Growing one useful tool at a time</span></div><div className="tools-grid">{tools.map((tool, index) => {
            const content = <><div className="tool-card-top"><span className={`tool-icon tool-icon-${tool.icon}`}><Icon name={tool.icon} size={21} /></span><span className={`tool-status ${index < 3 ? 'available' : ''}`}>{index < 3 && <span />}{tool.category}</span></div><h3>{tool.name}{index < 3 && <Icon name="arrow" size={18} />}</h3><p>{tool.description}</p></>;
            return index < 3 ? <button className="tool-card available-card" key={tool.name} onClick={index === 2 ? choosePageFiles : chooseFile}>{content}</button> : <article className="tool-card planned-card" key={tool.name}>{content}</article>;
          })}</div></section>
          <footer className="home-footer"><span>Made for the work in front of you.</span><span><Icon name="shield" size={14} />Processed in your browser</span></footer>
        </div>}
      </main>
    </div>
    {dragging && <div className="drag-overlay" aria-hidden="true"><div><Icon name="upload" size={40} /><strong>Drop your PDF here</strong><span>It stays on your device.</span></div></div>}
    <dialog ref={privacy} className="privacy-dialog"><div className="dialog-heading"><span className="dialog-icon"><Icon name="shield" size={28} /></span><button className="icon-button" aria-label="Close privacy information" onClick={() => privacy.current?.close()}><Icon name="close" /></button></div><h2>Your files stay with you.</h2><p>PaperDesk reads the PDF you choose directly in your browser. Document contents are not uploaded to a processing service.</p><p>The current workspace keeps files in memory, without accounts, analytics, or automatic saving. Close the document or this tab to clear the workspace. Download a copy when you need it.</p><p className="dialog-note">The website loads its own application and PDF-rendering assets. Offline support is planned for a later release.</p><button className="button primary" onClick={() => privacy.current?.close()}>Got it<Icon name="check" size={18} /></button></dialog>
  </div>;
}

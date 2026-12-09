import { buildPagePdf, inspectPageSource } from './page-writer.ts';
import type { PageSource } from './page-writer.ts';
import { exportEditedPdf, inspectForm } from './pdf-writer.ts';
import { MAX_PAGE_COUNT, MAX_SOURCE_BYTES, remapPageSnapshot, samePages, splitPages } from './page-model.ts';
import type { PageReference } from './page-model.ts';
import type { EditorSnapshot } from './editor-model.ts';
import { makeZip } from './zip.ts';

export type DocumentModel = Awaited<ReturnType<typeof inspectForm>> & { pages: PageReference[] };
export class PageSession {
  private sources = new Map<string, PageSource>();
  private original?: PageSource;
  private importNumber = 0;
  private reservedRoots = new Set<string>();
  cancelPages = false;

  async initialize(bytes: Uint8Array, fileName: string): Promise<DocumentModel> {
    const source = await inspectPageSource('original', fileName, bytes, '', false);
    const model = await inspectForm(bytes);
    this.sources.clear(); this.sources.set(source.id, source); this.original = source; this.importNumber = 0;
    this.reservedRoots = new Set(model.fields.map(field => field.name.split('.')[0]));
    return { ...model, pages: source.pages };
  }

  async importFiles(files: { id: string; name: string; bytes: Uint8Array }[]): Promise<PageReference[]> {
    if (!this.original) throw new Error('Open a PDF before importing pages.');
    if (!files.length || new Set(files.map(file => file.id)).size !== files.length) throw new Error('Choose one or more different PDF files.');
    const total = [...this.sources.values()].reduce((sum, source) => sum + source.bytes.length, 0) + files.reduce((sum, file) => sum + file.bytes.length, 0);
    if (total > MAX_SOURCE_BYTES) throw new Error('The source PDFs exceed the current 100 MB session limit, including undo history.');
    const pending: PageSource[] = [], reserved = new Set([...this.reservedRoots, ...[...this.sources.values()].map(source => source.prefix)]);
    for (const file of files) {
      if (!/^[a-zA-Z0-9:-]+$/.test(file.id) || this.sources.has(file.id)) throw new Error('An import identifier is invalid. Choose the file again.');
      let prefix = `Imported ${++this.importNumber}`;
      while (reserved.has(prefix)) prefix = `Imported ${++this.importNumber}`;
      reserved.add(prefix);
      const source = await inspectPageSource(file.id, file.name, file.bytes, prefix);
      if (source.pages.length > MAX_PAGE_COUNT) throw new Error(`Each imported PDF must have at most ${MAX_PAGE_COUNT} pages.`);
      pending.push(source);
    }
    for (const source of pending) this.sources.set(source.id, source);
    return pending.flatMap(source => source.pages);
  }

  prune(keep: string[]) {
    const ids = new Set(['original', ...keep]);
    for (const id of this.sources.keys()) if (!ids.has(id)) this.sources.delete(id);
  }

  private async build(pages?: PageReference[]): Promise<Uint8Array> {
    if (!this.original) throw new Error('The editor is not initialized.');
    return !pages || samePages(pages, this.original.pages) ? this.original.bytes.slice() : buildPagePdf(this.sources, pages);
  }

  async preview(pages: PageReference[]): Promise<DocumentModel & { bytes: Uint8Array }> {
    const bytes = await this.build(pages), model = await inspectForm(bytes);
    if (this.original && !samePages(pages, this.original.pages)) model.warnings.push('Page tools preserve page content and form fields. Bookmarks, internal navigation, calculation scripts, and document-level metadata are not carried over.');
    if (pages.some(page => page.sourceId !== 'original')) model.warnings.push('Imported form names are grouped under Imported 1, Imported 2, and so on to keep their values independent.');
    return { ...model, bytes, pages };
  }

  async exportSnapshot(snapshot: EditorSnapshot): Promise<Uint8Array> {
    const bytes = await this.build(snapshot.pages);
    if (!snapshot.annotations.length && !Object.keys(snapshot.values).length) return bytes;
    const { fields } = await inspectForm(bytes), values: EditorSnapshot['values'] = {};
    for (const field of fields) if (Object.hasOwn(snapshot.values, field.name)) {
      let value = snapshot.values[field.name];
      if (field.kind === 'radio' && typeof value === 'string' && value && !field.options.includes(value)) value = '';
      Object.defineProperty(values, field.name, { value, enumerable: true, writable: true, configurable: true });
    }
    return exportEditedPdf(bytes, { ...snapshot, values });
  }

  async download(snapshot: EditorSnapshot, mode: 'extract' | 'split', size = 1): Promise<{ bytes: Uint8Array; extension: 'pdf' | 'zip'; count: number }> {
    if (!this.original) throw new Error('Open a PDF first.');
    const pages = snapshot.pages ?? this.original.pages;
    const groups = mode === 'split' ? splitPages(pages, size) : [pages];
    const files: { name: string; bytes: Uint8Array }[] = [];
    let total = 0;
    for (const [index, group] of groups.entries()) {
      await new Promise(resolve => setTimeout(resolve, 0));
      if (this.cancelPages) throw new Error('Page operation cancelled.');
      const bytes = await this.exportSnapshot(remapPageSnapshot(snapshot, pages, group));
      total += bytes.length;
      if (total > MAX_SOURCE_BYTES) throw new Error('The split output exceeds 100 MB. Try larger groups or a smaller source PDF.');
      files.push({ name: `part-${String(index + 1).padStart(3, '0')}.pdf`, bytes });
    }
    if (this.cancelPages) throw new Error('Page operation cancelled.');
    return { bytes: mode === 'split' ? makeZip(files) : files[0].bytes, extension: mode === 'split' ? 'zip' : 'pdf', count: files.length };
  }
}

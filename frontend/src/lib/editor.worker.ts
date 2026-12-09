/// <reference lib="webworker" />
import { PageSession } from './page-session.ts';
import type { EditorSnapshot } from './editor-model.ts';
import type { PageReference } from './page-model.ts';

const session = new PageSession();
type Request = { id: number; type: 'init' | 'export' | 'preview' | 'import' | 'prune' | 'pages-download' | 'cancel-pages'; bytes?: Uint8Array; name?: string; snapshot?: EditorSnapshot; pages?: PageReference[]; files?: { id: string; name: string; bytes: Uint8Array }[]; keep?: string[]; mode?: 'extract' | 'split'; size?: number };
async function handle({ id, type, bytes, snapshot, ...request }: Request) {
  try {
    if (type === 'init' && bytes) {
      self.postMessage({ id, result: await session.initialize(bytes, request.name ?? 'document.pdf') });
    } else if (type === 'export' && snapshot) {
      const output = await session.exportSnapshot(snapshot);
      self.postMessage({ id, result: output }, { transfer: [output.buffer] });
    } else if (type === 'preview' && request.pages) {
      const result = await session.preview(request.pages);
      self.postMessage({ id, result }, { transfer: [result.bytes.buffer] });
    } else if (type === 'import' && request.files) {
      self.postMessage({ id, result: await session.importFiles(request.files) });
    } else if (type === 'prune') {
      session.prune(request.keep ?? []); self.postMessage({ id, result: true });
    } else if (type === 'pages-download' && snapshot && request.mode) {
      const result = await session.download(snapshot, request.mode, request.size);
      self.postMessage({ id, result }, { transfer: [result.bytes.buffer] });
    } else throw new Error('The PDF editor is not ready. Reopen the document and try again.');
  } catch (cause) {
    self.postMessage({ id, error: cause instanceof Error ? cause.message : 'This PDF could not be processed.' });
  }
}
// Serialize source mutations and exports. Cancellation can interrupt a split
// between parts without waiting behind the operation in this queue.
let queue = Promise.resolve();
self.onmessage = (event: MessageEvent<Request>) => {
  if (event.data.type === 'cancel-pages') { session.cancelPages = true; return; }
  if (event.data.type === 'pages-download') session.cancelPages = false;
  queue = queue.then(() => handle(event.data));
};

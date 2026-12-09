import { getDocument, GlobalWorkerOptions } from '../../vendor/pdfjs/build/pdf.mjs';
import workerUrl from '../../vendor/pdfjs/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

export function loadPdf(data: Uint8Array) {
  const assets = `${import.meta.env.BASE_URL}pdfjs/`;
  // Canvas rendering only. Do not mount PDF.js's scripting manager or interactive
  // annotation layer. No PDF JavaScript, actions, attachments, or links execute.
  return getDocument({
    data,
    isEvalSupported: false,
    enableXfa: false,
    cMapUrl: `${assets}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${assets}standard_fonts/`,
    wasmUrl: `${assets}wasm/`,
  });
}

export type { PDFDocumentProxy, PDFDocumentLoadingTask, RenderTask } from '../../vendor/pdfjs/types/src/pdf';

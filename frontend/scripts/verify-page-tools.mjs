import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { pageFixture } from '../tests/fixtures/page-fixture.mjs';
import { PageSession } from '../src/lib/page-session.ts';
import { remapPageSnapshot } from '../src/lib/page-model.ts';

const require = createRequire(import.meta.url);
const { createCanvas, DOMMatrix, ImageData, Path2D } = require(process.env.PAPERDESK_CANVAS_MODULE || '@napi-rs/canvas');
Object.assign(globalThis, { DOMMatrix, ImageData, Path2D });
const { getDocument, GlobalWorkerOptions } = await import('../vendor/pdfjs/build/pdf.mjs');
GlobalWorkerOptions.workerSrc = fileURLToPath(new URL('../vendor/pdfjs/build/pdf.worker.min.mjs', import.meta.url));
class CanvasFactory {
  create(width, height) { const canvas = createCanvas(width, height); return { canvas, context: canvas.getContext('2d') }; }
  reset(entry, width, height) { entry.canvas.width = width; entry.canvas.height = height; }
  destroy(entry) { entry.canvas.width = entry.canvas.height = 0; }
}
const assets = fileURLToPath(new URL('../public/pdfjs/', import.meta.url));
const settings = { isEvalSupported: false, enableXfa: false, CanvasFactory, standardFontDataUrl: `${assets}standard_fonts/`, cMapUrl: `${assets}cmaps/`, cMapPacked: true, wasmUrl: `${assets}wasm/` };
const output = fileURLToPath(new URL('../.local/page-verification/', import.meta.url));
await mkdir(output, { recursive: true });
const session = new PageSession(), first = await pageFixture(), second = await pageFixture('Second');
const original = await session.initialize(first.bytes, 'original.pdf');
const imported = await session.importFiles([{ id: 'second', name: 'second.pdf', bytes: second.bytes }]);
const order = [{ ...original.pages[1], rotation: 180 }, { ...imported[0], rotation: 270 }, { ...original.pages[0], rotation: 90 }, original.pages[2]];
const snapshot = { annotations: [{ id: 'retained', page: 1, geometry: { width: 600, height: 800, transform: [1, 0, 0, -1, 0, 800] }, kind: 'highlight', x: .5, y: .3, width: .2, height: .05, text: '', color: '#ff0000', fontSize: 14 }], values: { 'person.name': 'Updated', 'Imported 1.person.name': 'Imported edit' } };
const edited = remapPageSnapshot(snapshot, original.pages, order);
const bytes = await session.exportSnapshot(edited);
await writeFile(`${output}organized.pdf`, bytes);
const pdf = await getDocument({ ...settings, data: bytes.slice() }).promise;
assert.equal(pdf.numPages, 4);
const expectedText = ['Original page 2', 'Second page 1', 'Original page 1', 'Original page 3'];
for (let number = 1; number <= pdf.numPages; number++) {
  const page = await pdf.getPage(number), viewport = page.getViewport({ scale: 1 });
  const text = (await page.getTextContent()).items.map(item => item.str ?? '').join(' ');
  assert.ok(text.includes(expectedText[number - 1]), `Correct page content/order at page ${number}`);
  const widgets = await page.getAnnotations();
  if (number === 2) assert.equal(widgets.find(widget => widget.fieldName === 'Imported 1.person.name')?.fieldValue, 'Imported edit');
  if (number === 3) assert.equal(widgets.find(widget => widget.fieldName === 'person.name')?.fieldValue, 'Updated');
  const canvas = createCanvas(viewport.width, viewport.height), context = canvas.getContext('2d');
  await page.render({ canvas, canvasContext: context, viewport }).promise;
  if (number === 3) {
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let left = Infinity, top = Infinity, right = -1, bottom = -1;
    for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
      const at = (y * canvas.width + x) * 4;
      if (pixels[at] > 240 && pixels[at + 1] > 160 && pixels[at + 1] < 200 && pixels[at + 2] > 160 && pixels[at + 2] < 200) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
    }
    for (const [actual, expected] of [[left, 520], [top, 300], [right, 560], [bottom, 420]]) assert.ok(Math.abs(actual - expected) < 3, `Retained annotation position: ${actual} vs ${expected}`);
  }
  await writeFile(`${output}page-${number}.png`, canvas.toBuffer('image/png'));
}
await pdf.destroy();
const split = await session.download(edited, 'split', 1);
assert.equal(split.count, 4); await writeFile(`${output}split.zip`, split.bytes);
const extractedPages = [order[2]], extraction = await session.download(remapPageSnapshot(edited, order, extractedPages), 'extract');
await writeFile(`${output}extracted.pdf`, extraction.bytes);
console.log('Page-tool rendering verified: merge/insert order, rotated/cropped pages, independent imported forms, retained editable-annotation coordinates, extraction, and four-part split ZIP.');

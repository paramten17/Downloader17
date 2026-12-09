import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { PDFDocument } from '../vendor/pdf-lib/pdf-lib.mjs';
import { pageFixture } from './fixtures/page-fixture.mjs';

test('actual worker transfers do not detach cached source PDFs across preview, merge, and repeated exports', { timeout: 15000 }, async () => {
  const worker = new Worker(new URL('./fixtures/worker-adapter.mjs', import.meta.url));
  try {
    const [ready] = await once(worker, 'message'); assert.equal(ready.ready, true);
    let id = 0;
    const request = (type, payload = {}, transfer = []) => new Promise((resolve, reject) => {
      const requestId = ++id;
      const handler = response => { if (response.id !== requestId) return; worker.off('message', handler); response.error ? reject(new Error(response.error)) : resolve(response.result); };
      worker.on('message', handler); worker.postMessage({ id: requestId, type, ...payload }, transfer);
    });
    const source = await pageFixture(), bytes = source.bytes.slice();
    const model = await request('init', { name: 'original.pdf', bytes }, [bytes.buffer]);
    assert.equal(bytes.byteLength, 0);
    for (let count = 0; count < 2; count++) {
      const output = await request('export', { snapshot: { annotations: [], values: {} } });
      assert.equal((await PDFDocument.load(output)).getPageCount(), 3);
    }
    const imported = source.bytes.slice();
    const pages = await request('import', { files: [{ id: 'second', name: 'second.pdf', bytes: imported }] }, [imported.buffer]);
    const combined = [...model.pages, ...pages];
    const preview = await request('preview', { pages: combined });
    assert.equal((await PDFDocument.load(preview.bytes)).getPageCount(), 6);
    const merged = await request('export', { snapshot: { pages: combined, annotations: [], values: { 'person.name': 'Worker value' } } });
    const pdf = await PDFDocument.load(merged);
    assert.equal(pdf.getForm().getTextField('person.name').getText(), 'Worker value');
    assert.equal(pdf.getPageCount(), 6);
    const again = await request('export', { snapshot: { annotations: [], values: {} } });
    assert.equal((await PDFDocument.load(again)).getPageCount(), 3);
  } finally { await worker.terminate(); }
});

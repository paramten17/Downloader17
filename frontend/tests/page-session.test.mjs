import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFDict } from '../vendor/pdf-lib/pdf-lib.mjs';
import { PageSession } from '../src/lib/page-session.ts';
import { betweenPageViews, editorReducer, emptyHistory } from '../src/lib/editor-model.ts';
import { remapPageSnapshot, retainedSources } from '../src/lib/page-model.ts';
import { pageFixture } from './fixtures/page-fixture.mjs';

test('session exports retained form edits, removes deleted-field edits, and clears removed radio choices', async () => {
  const source = await pageFixture(), session = new PageSession();
  const model = await session.initialize(source.bytes, 'original.pdf');
  const snapshot = { annotations: [], values: { 'person.name': 'Edited value', approved: false, contact: 'Post' }, pages: model.pages.slice(0, 1) };
  const pdf = await PDFDocument.load(await session.exportSnapshot(snapshot));
  assert.equal(pdf.getPageCount(), 1);
  assert.equal(pdf.getForm().getTextField('person.name').getText(), 'Edited value');
  assert.equal(pdf.getForm().getRadioGroup('contact').getSelected(), undefined);
  assert.throws(() => pdf.getForm().getCheckBox('approved'));
});

test('split output is a ZIP of real PDFs with each part retaining applicable current edits', async () => {
  const source = await pageFixture(), session = new PageSession(), model = await session.initialize(source.bytes, 'original.pdf');
  const output = await session.download({ annotations: [], values: { 'person.name': 'Split value' }, pages: model.pages }, 'split', 1);
  assert.equal(output.extension, 'zip'); assert.equal(output.count, 3);
  const view = new DataView(output.bytes.buffer), decoder = new TextDecoder();
  let position = 0, index = 0;
  while (view.getUint32(position, true) === 0x04034b50) {
    const length = view.getUint32(position + 18, true), nameLength = view.getUint16(position + 26, true), extra = view.getUint16(position + 28, true);
    assert.equal(decoder.decode(output.bytes.slice(position + 30, position + 30 + nameLength)), `part-00${index + 1}.pdf`);
    const start = position + 30 + nameLength + extra, pdf = await PDFDocument.load(output.bytes.slice(start, start + length));
    assert.equal(pdf.getPageCount(), 1);
    if (index !== 1) assert.equal(pdf.getForm().getTextField('person.name').getText(), 'Split value');
    position = start + length; index++;
  }
  assert.equal(index, 3);
});

test('a failed multi-file import is atomic and discarded sources can be pruned', async () => {
  const original = await pageFixture(), imported = await pageFixture('Second'), session = new PageSession();
  const model = await session.initialize(original.bytes, 'original.pdf');
  await assert.rejects(session.importFiles([{ id: 'good', name: 'good.pdf', bytes: imported.bytes }, { id: 'bad', name: 'bad.pdf', bytes: new Uint8Array([1, 2, 3]) }]));
  await assert.rejects(session.preview([{ ...model.pages[0], id: 'good:0', sourceId: 'good' }]), /no longer available/);
  const pages = await session.importFiles([{ id: 'valid', name: 'second.pdf', bytes: imported.bytes }]);
  assert.equal(pages.length, 3);
  const preview = await session.preview([...model.pages, ...pages]);
  assert.equal(preview.pages.length, 6);
  session.prune(['original']);
  await assert.rejects(session.preview(pages), /no longer available/);
  assert.equal((await PDFDocument.load(await session.exportSnapshot({ annotations: [], values: {} }))).getPageCount(), 3);
});

test('page undo/redo restores editable additions and removed pages without baking them into the preview', async () => {
  const source = await pageFixture(), session = new PageSession(), model = await session.initialize(source.bytes, 'original.pdf');
  const geometry = { width: 600, height: 800, transform: [1, 0, 0, -1, 0, 800] };
  const added = { id: 'text', page: 1, geometry, kind: 'text', x: .1, y: .2, width: .3, height: .1, fontSize: 14, color: '#243632', text: 'Editable' };
  let state = editorReducer(emptyHistory(), { type: 'commit', update: () => ({ annotations: [added], values: { 'person.name': 'Current' } }) });
  const before = state.present, next = [{ ...model.pages[1], rotation: 90 }, model.pages[0]];
  state = editorReducer(state, { type: 'commit', update: snapshot => remapPageSnapshot(snapshot, model.pages, next) });
  assert.equal(state.present.annotations[0].page, 2);
  assert.equal(state.present.annotations[0].geometry, geometry);
  const preview = await PDFDocument.load((await session.preview(next)).bytes);
  assert.equal(preview.getPages().some(page => page.node.Annots()?.asArray().some(ref => preview.context.lookup(ref) instanceof PDFDict && preview.context.lookup(ref).get(PDFName.of('Subtype')) === PDFName.of('Stamp'))), false);
  state = editorReducer(state, { type: 'undo' }); assert.equal(state.present, before);
  state = editorReducer(state, { type: 'redo' }); assert.equal(state.present.annotations[0].text, 'Editable');
  assert.deepEqual(retainedSources([state.present], model.pages), ['original']);
});

test('view transforms keep existing additions anchored and arrow movement invertible after rotation', () => {
  const original = { width: 600, height: 800, transform: [1, 0, 0, -1, 0, 800] };
  const rotated = { width: 800, height: 600, transform: [0, 1, 1, 0, 0, 0] };
  const matrix = betweenPageViews(original, rotated), back = betweenPageViews(rotated, original);
  const apply = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  assert.deepEqual(apply(matrix, [60, 80]), [720, 60]);
  assert.deepEqual(apply(back, apply(matrix, [60, 80])), [60, 80]);
});

test('split cancellation leaves the original session available', async () => {
  const source = await pageFixture(), session = new PageSession(), model = await session.initialize(source.bytes, 'original.pdf');
  session.cancelPages = true;
  await assert.rejects(session.download({ annotations: [], values: {}, pages: model.pages }, 'split', 1), /cancelled/);
  const pdf = await PDFDocument.load(await session.exportSnapshot({ annotations: [], values: {} }));
  assert.equal(pdf.getPageCount(), 3);
});

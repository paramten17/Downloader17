import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFDict } from '../vendor/pdf-lib/pdf-lib.mjs';
import { buildPagePdf } from '../src/lib/page-writer.ts';
import { parsePageRange, movePages, remapPageSnapshot, samePages, splitPages } from '../src/lib/page-model.ts';
import { pageFixture } from './fixtures/page-fixture.mjs';
import { makeZip } from '../src/lib/zip.ts';


function assertWidgetTree(pdf) {
  const pageRefs = new Set(pdf.getPages().map(page => page.ref.toString()));
  const fields = pdf.getForm().getFields();
  for (const field of fields) for (const widget of field.acroField.getWidgets()) {
    assert.ok(pageRefs.has(widget.P()?.toString()), `Widget for ${field.getName()} must refer to a retained page`);
    assert.equal(widget.dict.get(PDFName.of('Parent')).toString(), field.ref.toString());
    assert.ok(widget.getAppearances()?.normal);
  }
  const pageObjects = pdf.context.enumerateIndirectObjects().filter(([, object]) => object instanceof PDFDict && object.get(PDFName.of('Type')) === PDFName.of('Page'));
  assert.equal(pageObjects.length, pdf.getPageCount(), 'No unselected sibling pages should be copied through widget/link back-references');
}

test('reorders pages while preserving nested fields, shared widgets, values, and appearance streams', async () => {
  const source = await pageFixture(), original = source.bytes.slice();
  const bytes = await buildPagePdf(new Map([[source.id, source]]), [source.pages[2], source.pages[0], source.pages[1]]);
  const pdf = await PDFDocument.load(bytes), form = pdf.getForm();
  assert.deepEqual(pdf.getPages().map(page => page.getWidth()), [700, 600, 500]);
  assert.equal(form.getTextField('person.name').getText(), 'Original');
  assert.equal(form.getTextField('person.name').acroField.getWidgets().length, 2);
  assert.equal(form.getCheckBox('approved').isChecked(), true);
  assert.equal(form.getRadioGroup('contact').getSelected(), 'Post');
  assert.deepEqual(form.getDropdown('region').getSelected(), ['South']);
  assert.equal(form.getDropdown('region').isReadOnly(), true);
  assertWidgetTree(pdf); assert.deepEqual(source.bytes, original);
});

test('extracts one page without orphan fields or sibling pages, retaining only its radio options', async () => {
  const source = await pageFixture();
  const pdf = await PDFDocument.load(await buildPagePdf(new Map([[source.id, source]]), [source.pages[2]]));
  const form = pdf.getForm();
  assert.equal(pdf.getPageCount(), 1);
  assert.deepEqual(form.getFields().map(field => field.getName()).sort(), ['contact', 'person.name', 'region']);
  assert.deepEqual(form.getRadioGroup('contact').getOptions(), ['Post']);
  assert.equal(form.getRadioGroup('contact').getSelected(), 'Post');
  assert.equal(form.getTextField('person.name').acroField.getWidgets().length, 1);
  assertWidgetTree(pdf);
});

test('deleting a radio option page clears a removed selection and preserves retained options', async () => {
  const source = await pageFixture();
  const pdf = await PDFDocument.load(await buildPagePdf(new Map([[source.id, source]]), source.pages.slice(0, 2)));
  assert.deepEqual(pdf.getForm().getRadioGroup('contact').getOptions(), ['Email']);
  assert.equal(pdf.getForm().getRadioGroup('contact').getSelected(), undefined);
  assert.equal(pdf.getForm().getCheckBox('approved').isChecked(), true);
  assertWidgetTree(pdf);
});

test('merges and inserts PDFs with colliding field names into independent namespaces', async () => {
  const first = await pageFixture('First'), second = await pageFixture('Second', 'import-1', 'Imported 1');
  const sources = new Map([[first.id, first], [second.id, second]]);
  const pages = [first.pages[0], ...second.pages, ...first.pages.slice(1)];
  const pdf = await PDFDocument.load(await buildPagePdf(sources, pages));
  assert.equal(pdf.getPageCount(), 6);
  assert.equal(pdf.getForm().getTextField('person.name').getText(), 'First');
  assert.equal(pdf.getForm().getTextField('Imported 1.person.name').getText(), 'Second');
  assert.equal(pdf.getForm().getFields().length, 8);
  assertWidgetTree(pdf);
});

test('rotates without changing crop/media boxes or the source file', async () => {
  const source = await pageFixture();
  const pages = source.pages.map((page, index) => ({ ...page, rotation: [90, 180, 270][index] }));
  const pdf = await PDFDocument.load(await buildPagePdf(new Map([[source.id, source]]), pages));
  assert.deepEqual(pdf.getPages().map(page => page.getRotation().angle), [90, 180, 270]);
  assert.deepEqual(pdf.getPage(1).getCropBox(), { x: 20, y: 30, width: 450, height: 620 });
  assertWidgetTree(pdf);
});

test('rejects empty outputs, duplicated pages, invalid rotation, and unavailable sources', async () => {
  const source = await pageFixture(), sources = new Map([[source.id, source]]);
  await assert.rejects(buildPagePdf(sources, []), /at least one/);
  await assert.rejects(buildPagePdf(sources, [source.pages[0], source.pages[0]]), /more than once/);
  await assert.rejects(buildPagePdf(sources, [{ ...source.pages[0], rotation: 45 }]), /invalid/);
  await assert.rejects(buildPagePdf(new Map(), [source.pages[0]]), /no longer available/);
});

test('range selection and block movement preserve explicit order and reject ambiguous selections', () => {
  assert.deepEqual(parsePageRange('3, 1-2', 5), [2, 0, 1]);
  for (const value of ['0', '1-7', '4-2', '1,1', '1,', 'abc']) assert.throws(() => parsePageRange(value, 5));
  const pages = ['a', 'b', 'c', 'd'].map(id => ({ id }));
  assert.deepEqual(movePages(pages, new Set(['b', 'd']), -1).map(page => page.id), ['b', 'a', 'd', 'c']);
  assert.deepEqual(movePages(pages, new Set(['a', 'b']), 1).map(page => page.id), ['c', 'a', 'b', 'd']);
  assert.deepEqual(pages.map(page => page.id), ['a', 'b', 'c', 'd']);
});

test('remaps editable additions by stable page identity and retains their original coordinate space', () => {
  const pages = [0, 1, 2].map(index => ({ id: `p${index}`, sourceId: 'original', sourceName: 'sample', index, rotation: 0 }));
  const geometry = { width: 600, height: 800, transform: [1, 0, 0, -1, 0, 800] };
  const snapshot = { annotations: [{ id: 'a', page: 1, geometry }, { id: 'b', page: 2, geometry }], values: { name: 'Edited' } };
  const result = remapPageSnapshot(snapshot, pages, [{ ...pages[2], rotation: 90 }, pages[0]]);
  assert.deepEqual(result.annotations.map(item => [item.id, item.page]), [['a', 2]]);
  assert.equal(result.annotations[0].geometry, geometry);
  assert.equal(snapshot.annotations.length, 2);
  assert.equal(result.values.name, 'Edited');
  assert.equal(samePages(pages, pages.map(page => ({ ...page }))), true);
});

test('splits every page exactly once and generates a standard UTF-8 ZIP with stored entries', () => {
  const pages = Array.from({ length: 5 }, (_, index) => ({ id: String(index) }));
  assert.deepEqual(splitPages(pages, 2).map(group => group.length), [2, 2, 1]);
  assert.throws(() => splitPages(pages, 0));
  const bytes = new TextEncoder().encode('hello');
  const zip = makeZip([{ name: 'part-01.pdf', bytes }, { name: 'part-02.pdf', bytes }]);
  const view = new DataView(zip.buffer);
  assert.equal(view.getUint32(0, true), 0x04034b50);
  assert.equal(view.getUint32(14, true), 0x3610a686);
  assert.equal(view.getUint32(zip.length - 22, true), 0x06054b50);
  assert.equal(view.getUint16(zip.length - 12, true), 2);
  assert.throws(() => makeZip([{ name: '../unsafe.pdf', bytes }]));
});

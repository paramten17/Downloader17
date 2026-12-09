import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PDFDocument, PDFName, degrees } from '../vendor/pdf-lib/pdf-lib.mjs';
import { inspectForm, exportEditedPdf } from '../src/lib/pdf-writer.ts';
import { editorReducer, emptyHistory, fitAnnotation, inverseTransform, radioWidgetValue } from '../src/lib/editor-model.ts';

async function fixture() {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([612, 792]);
  const form = pdf.getForm();
  const text = form.createTextField('fullName'); text.setText('Original'); text.addToPage(page, { x: 60, y: 650, width: 220, height: 30 });
  const checkbox = form.createCheckBox('accepted'); checkbox.addToPage(page, { x: 60, y: 600, width: 20, height: 20 });
  const radio = form.createRadioGroup('delivery'); radio.addOptionToPage('Email', page, { x: 60, y: 550, width: 20, height: 20 }); radio.addOptionToPage('Post', page, { x: 130, y: 550, width: 20, height: 20 });
  const dropdown = form.createDropdown('region'); dropdown.addOptions(['North', 'South']); dropdown.select('North'); dropdown.addToPage(page, { x: 60, y: 490, width: 200, height: 25 });
  const readonly = form.createTextField('recordId'); readonly.setText('Keep me'); readonly.addToPage(page, { x: 60, y: 440, width: 200, height: 25 }); readonly.enableReadOnly();
  const second = pdf.addPage([500, 700]); second.setCropBox(30, 40, 400, 600); second.setRotation(degrees(90));
  return pdf.save();
}

const geometry = { width: 612, height: 792, transform: [1, 0, 0, -1, 0, 792] };
const item = (kind, patch = {}) => ({ id: 'test', page: 1, kind, geometry, x: .1, y: .3, width: .3, height: .08, text: 'Added text', color: '#243632', fontSize: 14, ...patch });
const snapshot = (annotations = [], values = {}) => ({ annotations, values });

test('inspects supported fields and respects read-only flags', async () => {
  const { fields } = await inspectForm(await fixture());
  assert.deepEqual(fields.map(field => field.kind), ['text', 'checkbox', 'radio', 'dropdown', 'text']);
  assert.equal(fields.find(field => field.name === 'recordId').readOnly, true);
  assert.deepEqual(fields.find(field => field.name === 'delivery').options, ['Email', 'Post']);
  const radio = fields.find(field => field.name === 'delivery');
  assert.equal(radioWidgetValue(radio, '0'), 'Email');
  assert.equal(radioWidgetValue(radio, '1'), 'Post');
  assert.equal(radioWidgetValue(radio, 'unknown'), undefined);
});

test('exports canonical values and appearance streams without flattening forms or changing the original', async () => {
  const original = await fixture(), copy = original.slice();
  const bytes = await exportEditedPdf(original, snapshot([], { fullName: 'Alex Taylor', accepted: true, delivery: 'Post', region: 'South' }));
  assert.deepEqual(original, copy);
  const pdf = await PDFDocument.load(bytes), form = pdf.getForm();
  assert.equal(form.getTextField('fullName').getText(), 'Alex Taylor');
  assert.equal(form.getCheckBox('accepted').isChecked(), true);
  assert.equal(form.getRadioGroup('delivery').getSelected(), 'Post');
  assert.deepEqual(form.getDropdown('region').getSelected(), ['South']);
  assert.equal(form.getTextField('recordId').getText(), 'Keep me');
  assert.equal(form.getFields().length, 5);
  for (const field of form.getFields()) for (const widget of field.acroField.getWidgets()) assert.ok(widget.dict.get(PDFName.of('AP')), field.getName());
});

test('rejects changes to read-only fields', async () => {
  await assert.rejects(exportEditedPdf(await fixture(), snapshot([], { recordId: 'Overwrite' })), /read-only/);
});

test('rejects unrepresentable text and overflowing text instead of dropping content', async () => {
  const bytes = await fixture();
  await assert.rejects(exportEditedPdf(bytes, snapshot([item('text', { text: 'हिन्दी' })])), /Latin font/);
  await assert.rejects(exportEditedPdf(bytes, snapshot([item('text', { text: 'A long note '.repeat(50), height: .02 })])), /does not fit/);
});

test('exports text, dates, checkmarks, notes, highlights, and vector drawings in a printable overlay above widgets', async () => {
  const annotations = [item('text'), item('date', { id: 'date', text: '2026-12-08', y: .4 }), item('check', { id: 'check', y: .5 }), item('note', { id: 'note', text: 'Remember this', y: .6, height: .12, color: '#fff0b3' }), item('highlight', { id: 'highlight', y: .8, height: .03, color: '#ffce45' }), item('draw', { id: 'draw', y: .9, height: .05, points: [{ x: 0, y: 0 }, { x: .5, y: 1 }, { x: 1, y: 0 }] })];
  const pdf = await PDFDocument.load(await exportEditedPdf(await fixture(), snapshot(annotations)));
  assert.equal(pdf.getPageCount(), 2);
  const entries = pdf.getPage(0).node.Annots();
  const last = pdf.context.lookup(entries.get(entries.size() - 1));
  assert.equal(last.get(PDFName.of('Subtype')).toString(), '/Stamp');
  assert.equal(last.get(PDFName.of('F')).asNumber(), 4);
  assert.ok(last.get(PDFName.of('AP')));
  assert.equal(pdf.getForm().getFields().length, 5);
});

test('retains crop, rotation, page count, and the correct appearance rectangle on rotated pages', async () => {
  const rotatedGeometry = { width: 600, height: 400, transform: [0, 1, 1, 0, -40, -30] };
  const pdf = await PDFDocument.load(await exportEditedPdf(await fixture(), snapshot([item('text', { page: 2, geometry: rotatedGeometry, height: .15 })])));
  const page = pdf.getPage(1);
  assert.equal(pdf.getPageCount(), 2);
  assert.equal(page.getRotation().angle, 90);
  assert.deepEqual(page.getCropBox(), { x: 30, y: 40, width: 400, height: 600 });
  const reference = page.node.Annots().get(0), annotation = pdf.context.lookup(reference);
  assert.deepEqual(annotation.get(PDFName.of('Rect')).asArray().map(value => value.asNumber()), [30, 40, 430, 640]);
});

test('embeds a local PNG signature and rejects remote or invalid image sources', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
  const original = await fixture();
  const pdf = await PDFDocument.load(await exportEditedPdf(original, snapshot([item('signature', { image: png })])));
  assert.ok(pdf.getPage(0).node.Annots());
  await assert.rejects(exportEditedPdf(original, snapshot([item('signature', { image: 'https://example.com/signature.png' })])), /PNG or JPEG/);
});

test('rejects missing pages and invalid coordinate transforms', async () => {
  const bytes = await fixture();
  await assert.rejects(exportEditedPdf(bytes, snapshot([item('check', { page: 3 })])), /missing page/);
  await assert.rejects(exportEditedPdf(bytes, snapshot([item('text', { geometry: { ...geometry, transform: [0, 0, 0, 0, 0, 0] } })])), /coordinate transform/);
  assert.throws(() => inverseTransform([1, 2, NaN, 4, 5, 6]), /geometry/);
});

test('undo and redo restore both annotations and field changes; a new branch drops redo', () => {
  let state = emptyHistory();
  const initial = state.present;
  state = editorReducer(state, { type: 'commit', update: () => snapshot([item('text')], { fullName: 'Alex' }) });
  const changed = state.present;
  state = editorReducer(state, { type: 'undo' }); assert.equal(state.present, initial);
  state = editorReducer(state, { type: 'redo' }); assert.equal(state.present, changed);
  state = editorReducer(state, { type: 'undo' });
  state = editorReducer(state, { type: 'commit', update: () => snapshot([], { accepted: true }) });
  assert.equal(state.future.length, 0);
  assert.equal(editorReducer(state, { type: 'redo' }), state);
});

test('bounds edits without mutating the previous snapshot and caps history memory', () => {
  const original = item('text');
  const bounded = fitAnnotation(original, { x: 2, y: -1, width: .5 });
  assert.equal(bounded.x, .5); assert.equal(bounded.y, 0); assert.equal(original.x, .1);
  let state = emptyHistory();
  for (let index = 0; index < 80; index++) state = editorReducer(state, { type: 'commit', update: () => snapshot([], { count: String(index) }) });
  assert.equal(state.past.length, 50);
});
